import {inject, Injector, runInInjectionContext} from '@angular/core';
import {Router} from '@angular/router';
import {firstValueFrom, from, map, Observable} from 'rxjs';
import * as z from 'zod';
import {runQueryChecks} from './_internal/query-check-runner';
import {createQueryRepairRedirects} from './_internal/query-repair-redirect';
import {createQuerySchemaValidator} from './_internal/query-schema-validation';
import type {QueryParamShape, RawQueryParam, RepairPatch, RepairValue} from './_internal/types';
import type {QueryParamGuardOptions} from './guard';
import type {CanActivateFn} from '@angular/router';

type RawPatch = Partial<RepairPatch>;
type Repair<Value> = {kind: 'repair'; value: Value};

// Carry the actual patch keys so excess keys remain visible after the callback returns.
declare const repairKeys: unique symbol;
type KeysOf<Value> = Value extends unknown ? keyof Value : never;
type PatchRepair<Patch, Keys = KeysOf<Patch>> = Repair<Patch> & {readonly [repairKeys]: Keys};

/** Passes without a payload. A field check still records `undefined` under its key. */
export function pass(): { kind: 'pass'; value: undefined };
/**
 * Passes with a result for later serial checks. A field check publishes under its field name.
 * A multi-field check publishes the keys of the object it passes.
 * @param value The data to expose in `previous`, such as a record from a lookup.
 */
export function pass<Value>(value: Value): { kind: 'pass'; value: Value };
export function pass(value?: unknown) {
  return {kind: 'pass' as const, value};
}

/** Creates the outcome used to cancel navigation when a query check fails. */
export function reject() {
  return {kind: 'reject' as const};
}

/**
 * Requests a replacement for the query key owned by the check.
 * @param value The raw URL value before Zod parsing. Use `null` to remove the key.
 */
export function repair<const Value extends RepairValue>(value: Value): Repair<Value>;
/**
 * Requests one patch from a multi-field check.
 * @param patch Raw URL values for the declared keys. Use `null` to remove a key.
 * Omitted keys keep their current values.
 */
export function repair<const Patch extends RawPatch>(patch: Patch): PatchRepair<Patch>;
export function repair(value: RepairValue | RawPatch) {
  return {kind: 'repair' as const, value};
}

type Verdict<Value> =
  | { kind: 'pass'; value: Value }
  | { kind: 'reject' };
type Outcome<Value, Replacement extends RepairValue> = Verdict<Value> | Repair<Replacement>;
type MaybeAsync<Value> = Value | PromiseLike<Value> | Observable<Value>;

type FieldKey<Shape extends QueryParamShape> = keyof Shape & string;
type GroupKind = 'serial' | 'parallel';
type ParsedQuery<Shape extends QueryParamShape> = Readonly<z.output<z.ZodObject<Shape>>>;
// Checks read parsed values. Repairs use the field schema's raw input type.
type FieldRepair<Shape extends QueryParamShape, Key extends FieldKey<Shape>> =
  (Readonly<z.input<Shape[Key]>> & RawQueryParam) | null;
type FieldCallback<Shape extends QueryParamShape, Key extends FieldKey<Shape>, Previous, Value> = (
  value: z.output<Shape[Key]>,
  previous: Readonly<Previous>,
  query: ParsedQuery<Shape>,
) => MaybeAsync<Outcome<Value, FieldRepair<Shape, Key>>>;
type CheckPatch<Shape extends QueryParamShape, Key extends FieldKey<Shape>> = {
  readonly [Field in Key]?: FieldRepair<Shape, Field>;
};
type CheckOutcome<Shape extends QueryParamShape, Key extends FieldKey<Shape>> =
  MaybeAsync<Verdict<object | undefined> | PatchRepair<CheckPatch<Shape, Key>, Key>>;
type CheckCallback<Shape extends QueryParamShape, Key extends FieldKey<Shape>, Previous, Result> = (
  values: Pick<ParsedQuery<Shape>, Key & keyof ParsedQuery<Shape>>,
  previous: Readonly<Previous>,
  query: ParsedQuery<Shape>,
) => Result;

type Resolved<Result> = Result extends Observable<infer Value> ? Value : Awaited<Result>;
type Passed<Result> = Result extends {kind: 'pass'; value: infer Value} ? Value : never;
type NamedResults<Value> = [Value] extends [never] ? {} : Value extends object ? Value : {};
type Published<Result> = NamedResults<Passed<Resolved<Result>>>;

type Callback = (...args: never[]) => unknown;
type FieldDefinition<Key extends string = string, Check extends Callback = Callback> = {
  readonly kind: 'field';
  readonly key: Key;
  readonly check: Check;
};
type CheckFieldsDefinition = {
  readonly kind: 'check';
  readonly keys: readonly string[];
  readonly check: Callback;
};
type GroupDefinition<Kind extends GroupKind = GroupKind> = {
  readonly kind: Kind;
  readonly checks: readonly CheckDefinition[];
};
/** A field check, multi-field check, or nested group in the check tree. */
export type CheckDefinition = FieldDefinition | CheckFieldsDefinition | GroupDefinition;

// Track dependencies and results in the types so the runtime tree only stores checks.
declare const checkTypes: unique symbol;
type CheckTypes<Shape, Needs = object, Results = object, Owners extends PropertyKey = PropertyKey> = {
  readonly [checkTypes]: { shape: Shape; needs: Needs; results: Results; owners: Owners };
};
type Plan<Shape> = CheckDefinition & CheckTypes<Shape>;
type Needs<Check extends CheckTypes<unknown>> = Check[typeof checkTypes]['needs'];
type Results<Check extends CheckTypes<unknown>> = Check[typeof checkTypes]['results'];
type OwnersOf<Check extends CheckTypes<unknown>> = Check[typeof checkTypes]['owners'];
// Sibling checks inside a parallel group cannot satisfy each other's dependencies.
type Available<Kind extends GroupKind, Values> = Kind extends 'serial' ? Values : {};

type RequiredKeys<Value> = {
  [Key in keyof Value]-?: {} extends Pick<Value, Key> ? never : Key;
}[keyof Value];

// A later serial result replaces only the keys it actually publishes.
type MergeResults<Earlier, Later> = Earlier extends unknown
  ? Later extends unknown
    ? {
      [Key in keyof Earlier as Key extends RequiredKeys<Later> ? never : Key]:
        Earlier[Key] | (Key extends keyof Later ? Later[Key] : never);
    } & Pick<Later, RequiredKeys<Later> | Exclude<keyof Later, keyof Earlier>>
    : never
  : never;

type ParallelKeys<Kind extends GroupKind, Values> = Kind extends 'parallel' ? KeysOf<Values> : never;
type Distinct<Existing, Added> = Extract<Existing, Added> extends never ? unknown : never;
type CheckResultConstraint<Keys, Kind extends GroupKind, Values, Result> =
  Exclude<KeysOf<Published<Result>>, Keys> extends never
    ? Distinct<ParallelKeys<Kind, Values>, KeysOf<Published<Result>>>
    : never;

// Keep dependencies that still need to come from an enclosing serial group.
type Unmet<Required, Previous> = {
  [Key in keyof Required as Key extends keyof Previous
    ? Previous[Key] extends Required[Key] ? never : Key
    : Key]: Required[Key];
};

type GroupScope<Kind extends GroupKind = GroupKind, Required = unknown, Values = unknown, Owners extends PropertyKey = PropertyKey> = {
  kind: Kind;
  required: Required;
  values: Values;
  owners: Owners;
};

// Every ancestor contributes the results that were visible when its child opened.
type Inherited<Parents extends readonly GroupScope[]> =
  Parents extends readonly [infer Parent extends GroupScope, ...infer Rest extends GroupScope[]]
    ? MergeResults<Inherited<Rest> & Parent['required'], Available<Parent['kind'], Parent['values']>>
    : {};
type OwnedKeys<Scope> = Scope extends GroupScope ? Scope['owners'] : never;
type Visible<Kind extends GroupKind, Values, Parents extends readonly GroupScope[], Required = {}> =
  MergeResults<Inherited<Parents> & Required, Available<Kind, Values>>;

type ParentParallelKeys<Parents extends readonly GroupScope[]> =
  Parents extends readonly [infer Parent extends GroupScope, ...GroupScope[]]
    ? ParallelKeys<Parent['kind'], Parent['values']>
    : never;

type AfterChild<Shape extends QueryParamShape, Required, Values, Owners extends PropertyKey, Parents extends readonly GroupScope[]> =
  Parents extends readonly [infer Parent extends GroupScope, ...infer Rest extends GroupScope[]]
    ? GroupBuilder<
      Shape,
      Parent['kind'],
      Parent['required'] & Unmet<Required, Visible<Parent['kind'], Parent['values'], Rest>>,
      MergeResults<Parent['values'], Values>,
      Rest,
      Parent['owners'] | Owners
    >
    : never;

// Return a new group on each append so callers can reuse the same starting group.
class GroupBuilder<
  Shape extends QueryParamShape,
  Kind extends GroupKind,
  Required = {},
  Values = {},
  Parents extends readonly GroupScope[] = [],
  Owners extends PropertyKey = never,
> {
  // Only a closed group can serve as a plan or be attached as a reusable child.
  declare readonly [checkTypes]: Parents extends readonly []
    ? CheckTypes<Shape, Required, Values, Owners>[typeof checkTypes]
    : {open: true};
  readonly #parents: readonly GroupDefinition[];
  readonly kind: Kind;
  readonly checks: readonly CheckDefinition[];

  constructor(kind: Kind, checks: readonly CheckDefinition[], parents: readonly GroupDefinition[] = []) {
    this.kind = kind;
    this.checks = checks;
    this.#parents = parents;
  }

  /**
   * Appends a named check to the group. In a serial group, it can read earlier results.
   * @param key The schema field the check reads and may repair.
   * @param check Receives the parsed field value, `previous` results, and the full parsed query.
   */
  field<
    Key extends Exclude<FieldKey<Shape>, Owners | OwnedKeys<Parents[number]> | ParallelKeys<Kind, Values>>,
    Value,
    Input extends object = {},
  >(
    key: Key,
    check: FieldCallback<Shape, Key, Visible<Kind, Values, Parents, Required> & Input, Value>,
  ): GroupBuilder<
    Shape, Kind, Required & Unmet<Input, Visible<Kind, Values, Parents>>,
    MergeResults<Values, Record<Key, Value>>, Parents, Owners | Key
  > {
    return new GroupBuilder(this.kind, [...this.checks, {kind: 'field', key, check}], this.#parents);
  }

  /**
   * Checks several parsed fields together. A `pass({...})` publishes named results for later checks.
   * A later serial result replaces earlier values for the same keys.
   * @param keys The schema fields the callback can publish or repair.
   * @param check Receives the selected values, `previous` results, and the full parsed query.
   *
   * @example
   * ```ts
   * .check(['fromKilometer', 'toKilometer'], ({ fromKilometer, toKilometer }) => {
   *   if (fromKilometer === undefined || toKilometer === undefined || fromKilometer <= toKilometer) {
   *     return pass({ fromKilometer, toKilometer });
   *   }
   *   return repair({ toKilometer: null });
   * })
   * ```
   */
  check<
    const Keys extends readonly FieldKey<Shape>[],
    Result extends CheckOutcome<Shape, NoInfer<Keys[number]>>,
    Input extends object = {},
  >(
    keys: Keys,
    check: CheckCallback<Shape, NoInfer<Keys[number]>, Visible<Kind, Values, Parents, Required> & Input, Result>
      & CheckResultConstraint<Keys[number], Kind, Values, NoInfer<Result>>,
  ): GroupBuilder<
    Shape, Kind, Required & Unmet<Input, Visible<Kind, Values, Parents>>,
    MergeResults<Values, Published<Result>>, Parents, Owners
  > {
    return new GroupBuilder(this.kind, [...this.checks, {kind: 'check', keys: [...keys], check}], this.#parents);
  }

  /** Opens an inline child group with the currently visible results. Close it with `endGroup()`. */
  group<ChildKind extends GroupKind>(
    kind: ChildKind,
  ): GroupBuilder<Shape, ChildKind, {}, {}, readonly [GroupScope<Kind, Required, Values, Owners>, ...Parents]>;
  /** Appends a completed child group. Its results are available to subsequent serial checks. */
  group<Child extends GroupDefinition & CheckTypes<Shape>>(
    child: Child & Distinct<Owners | OwnedKeys<Parents[number]>, OwnersOf<Child>>
      & Distinct<ParallelKeys<Kind, Values>, KeysOf<Results<Child>>>,
  ): GroupBuilder<
    Shape, Kind, Required & Unmet<Needs<Child>, Visible<Kind, Values, Parents>>,
    MergeResults<Values, Results<Child>>, Parents, Owners | OwnersOf<Child>
  >;
  group(child: GroupKind | GroupDefinition): object {
    return typeof child === 'string'
      ? new GroupBuilder(child, [], [this, ...this.#parents])
      : new GroupBuilder(this.kind, [...this.checks, child], this.#parents);
  }

  /** Closes the current child group and returns its parent with the child appended. */
  endGroup(
    this: Parents extends readonly [] ? never
      : GroupBuilder<Shape, Kind, Required, Values, Parents, Owners>
        & Distinct<ParentParallelKeys<Parents>, KeysOf<Values>>,
  ): AfterChild<Shape, Required, Values, Owners, Parents>;
  endGroup(): object {
    const [parent, ...ancestors] = this.#parents;
    if (parent === undefined) {
      throw new Error('Only a child group can be closed.');
    }

    const child: GroupDefinition = {kind: this.kind, checks: this.checks};
    return new GroupBuilder(parent.kind, [...parent.checks, child], ancestors);
  }
}

// Track what a composed group needs from its parent and what it makes available afterward.
type ComposedGroup<
  Shape extends QueryParamShape,
  Kind extends GroupKind,
  Checks extends readonly Plan<Shape>[],
  Required = {},
  Values = {},
  Owners extends PropertyKey = never,
> = Checks extends readonly [infer First extends Plan<Shape>, ...infer Rest extends Plan<Shape>[]]
  ? ComposedGroup<
    Shape, Kind, Rest, Required & Unmet<Needs<First>, Available<Kind, Values>>,
    MergeResults<Values, Results<First>>, Owners | OwnersOf<First>
  >
  : GroupBuilder<Shape, Kind, Required, Values, [], Owners>;

// Field owners are unique throughout a plan. Published keys only compete across parallel branches.
type UniqueChecks<
  Kind extends GroupKind,
  Checks extends readonly CheckTypes<unknown>[],
  SeenOwners = never,
  SeenResults = never,
> = Checks extends readonly [infer First extends CheckTypes<unknown>, ...infer Rest extends CheckTypes<unknown>[]]
  ? Distinct<SeenOwners, OwnersOf<First>> & Distinct<SeenResults, ParallelKeys<Kind, Results<First>>>
    & UniqueChecks<Kind, Rest, SeenOwners | OwnersOf<First>, SeenResults | ParallelKeys<Kind, Results<First>>>
  : unknown;

type UniqueKeys<Keys extends readonly string[], Seen = never> =
  Keys extends readonly [infer First extends string, ...infer Rest extends string[]]
    ? First extends Seen ? never : UniqueKeys<Rest, Seen | First>
    : unknown;

type SerialKeys<Shape extends QueryParamShape> = readonly [FieldKey<Shape>, ...FieldKey<Shape>[]];
type RemainingKeys<Keys> = Keys extends readonly [string, ...infer Rest extends readonly string[]] ? Rest : never;

type NextSerialBuilder<
  Shape extends QueryParamShape,
  Keys extends readonly FieldKey<Shape>[],
  Previous,
  Required,
> = Keys extends SerialKeys<Shape>
  ? PositionalSerialBuilder<Shape, Keys, Previous, Required>
  : GroupBuilder<Shape, 'serial', Required, Previous, [], keyof Previous>;

class PositionalSerialBuilder<
  Shape extends QueryParamShape,
  Keys extends SerialKeys<Shape>,
  Previous = {},
  Required = {},
> {
  readonly #keys: Keys;
  readonly #checks: readonly CheckDefinition[];

  constructor(keys: Keys, checks: readonly CheckDefinition[] = []) {
    this.#keys = keys;
    this.#checks = checks;
  }

  /**
   * Registers a callback for the next key in the declared order.
   * Registering the last callback returns a completed group that can be nested in a plan.
   */
  field<Value, Input extends object = {}>(
    check: FieldCallback<Shape, Keys[0], Previous & Required & Input, Value>,
  ): NextSerialBuilder<Shape, RemainingKeys<Keys>, Previous & Record<Keys[0], Value>, Required & Unmet<Input, Previous>>;
  field(check: Callback): object {
    const [key, next, ...remaining] = this.#keys;
    const checks: readonly CheckDefinition[] = [...this.#checks, {kind: 'field', key, check}];

    return next === undefined
      ? new GroupBuilder('serial', checks)
      : new PositionalSerialBuilder([next, ...remaining], checks);
  }
}

/**
 * Creates builders typed to a query schema. Start with `group('serial')` or `group('parallel')`.
 * Open a child with `.group(kind)` and close it with `.endGroup()`.
 *
 * @param _schema Supplies the field names, parsed values, and raw repair types.
 * @returns Factories that assemble a check definition and store its callbacks for execution.
 *
 * @example
 * ```ts
 * const { group } = checksFor(highwayQuerySchema);
 * const config = queryParamGuard(highwayQuerySchema, {
 *   checks: group('parallel')
 *     .field('department', validateDepartment)
 *     .group('serial')
 *       .field('route', routeExists)
 *       .field('intersection', (value, { route }) => validateIntersection(value, route))
 *     .endGroup(),
 * });
 * ```
 */
export function checksFor<Shape extends QueryParamShape>(_schema: z.ZodObject<Shape>) {
  /** Creates a root group. Its children run in order or independently according to `kind`. */
  function group<Kind extends GroupKind>(kind: Kind): GroupBuilder<Shape, Kind> {
    return new GroupBuilder(kind, []);
  }

  /**
   * Defines a standalone check for use in a serial or parallel group.
   * @param key The schema field the check reads and may repair.
   * @param check Receives the parsed field value, `previous` results, and the full parsed query.
   * Annotate `previous` when the check requires a result from another field.
   */
  function field<Key extends FieldKey<Shape>, Value, Previous extends object = {}>(
    key: Key,
    check: FieldCallback<Shape, Key, Previous, Value>,
  ): FieldDefinition<Key, typeof check> & CheckTypes<Shape, Previous, Record<Key, Value>, Key> {
    return {kind: 'field', key, check} as FieldDefinition<Key, typeof check>
      & CheckTypes<Shape, Previous, Record<Key, Value>, Key>;
  }

  /**
   * Groups independent checks. All children inherit the results available before the group.
   * @param checks Fields or completed child groups. Omit them to start a fluent builder.
   */
  function parallel<const Checks extends readonly Plan<Shape>[]>(
    ...checks: Checks & UniqueChecks<'parallel', Checks>
  ): ComposedGroup<Shape, 'parallel', Checks>;
  function parallel(...checks: readonly CheckDefinition[]): object {
    return new GroupBuilder('parallel', checks);
  }

  /**
   * Starts a positional serial builder. Each `.field(callback)` takes the next key.
   * @param keys Schema keys in execution order. Register one callback for each key.
   */
  function serial<const Keys extends SerialKeys<Shape>>(
    ...keys: Keys & UniqueKeys<Keys>
  ): PositionalSerialBuilder<Shape, Keys>;
  /**
   * Groups checks in order so later checks can read earlier successful results.
   * @param checks Fields or completed child groups. Omit them to start a named builder.
   */
  function serial<const Checks extends readonly Plan<Shape>[]>(
    ...checks: Checks & UniqueChecks<'serial', Checks>
  ): ComposedGroup<Shape, 'serial', Checks>;
  function serial(...entries: SerialKeys<Shape> | readonly CheckDefinition[]): object {
    if (typeof entries[0] === 'string') {
      return new PositionalSerialBuilder<Shape, SerialKeys<Shape>>(entries as SerialKeys<Shape>);
    }

    return new GroupBuilder('serial', entries as readonly CheckDefinition[]);
  }

  return {field, group, parallel, serial};
}

/**
 * Creates an Angular guard that validates the query with Zod before running custom checks.
 * A repair must produce a different, schema-valid URL. Checks run again when Angular evaluates the guard for that URL.
 *
 * @param schema The Zod object that defines the query contract.
 * @param options Raw URL fallbacks and the completed custom check plan.
 * @returns A guard that allows valid queries, redirects to a repaired URL, or cancels navigation.
 */
export function queryParamGuard<Shape extends QueryParamShape, const Checks extends Plan<NoInfer<Shape>> = never>(
  schema: z.ZodObject<Shape>,
  options?: QueryParamGuardOptions<NoInfer<Shape>> & {
    checks?: Checks & ({} extends Needs<Checks> ? unknown : never);
  },
): CanActivateFn {
  const validate = createQuerySchemaValidator(schema, options?.fallbacks);
  const checks = options?.checks;
  const redirects = createQueryRepairRedirects(schema);

  return (route, state) => {
    const result = validate(route, state);
    if (!checks) return result.success ? true : result.decision;

    const router = inject(Router);
    if (!result.success) {
      return result.decision && redirects.follow(router, router.parseUrl(state.url), result.decision);
    }

    // Later checks can start after Angular's synchronous guard injection context has ended.
    const injector = inject(Injector);
    return runQueryChecks(checks, result.query, callback => runInInjectionContext(injector, callback)).pipe(
      map(outcome => {
        switch (outcome.kind) {
          case 'pass':
            return true;
          case 'reject':
            return false;
          case 'repair':
            return redirects.repair(router, router.parseUrl(state.url), outcome.patch);
        }
      }),
    );
  };
}


/* ==================== */
// demo usage
/* ==================== */
class MockBe {
  static getRoutes(): Observable<string[]> {
    const demoData = ['A01', 'A02', 'A03'];
    const promise = new Promise<string[]>(resolve => {
      setTimeout(() => {
        resolve(demoData);
      }, 300)
    });

    return from(promise);
  }

  static getIntersectionsForRoute(_route: string): Observable<string[]> {
    const demoData = ['Kn Linz', 'Kn Wels', 'Kn Wien'];
    const promise = new Promise<string[]>(resolve => {
      setTimeout(() => {
        resolve(demoData);
      }, 300)
    });

    return from(promise);
  }

  static getKmBoundsForIntersection(): Observable<{ begin: number, end: number }> {
    const demoData = {begin: 0, end: 10_000};
    const promise = new Promise<{ begin: number, end: number }>(resolve => {
      setTimeout(() => {
        resolve(demoData);
      }, 300)
    });

    return from(promise);
  }
}

const highwaySchema = z.object({
  route: z.string().optional(),
  fromIntersection: z.string().optional(),
  toIntersection: z.string().optional(),
  fromKilometer: z.string().refine(value => value.trim().length > 0).transform(Number).refine(Number.isSafeInteger).optional(),
  toKilometer: z.string().refine(value => value.trim().length > 0).transform(Number).refine(Number.isSafeInteger).optional()
});
const { group } = checksFor(highwaySchema);

const canActivateFn: CanActivateFn = queryParamGuard(highwaySchema, {
  checks: group('serial')
    .field('route', async (route) => {
      if (route === undefined) {
        return pass();
      }

      const availableRoutes = await firstValueFrom(MockBe.getRoutes());
      if(availableRoutes.includes(route)) {
        return pass(route);
      } else {
        return reject();
      }})
    .group('parallel')
      .group('serial')
        .field('fromIntersection', async (fromIntersection, { route }) => {
          if (fromIntersection === undefined) {
            return pass();
          }

          if (route === undefined && fromIntersection) {
            return repair(null);
          }

          const availableIntersections = await firstValueFrom(MockBe.getIntersectionsForRoute(route!));
          if (availableIntersections.includes(fromIntersection)) {
            return pass(fromIntersection);
          } else {
            return repair(null);
          }})
        .field('fromKilometer', async (fromKilometer, { fromIntersection }) => {
          if (fromKilometer === undefined) {
            return pass();
          }

          if (fromIntersection === undefined) {
            return repair(null);
          }

          const { begin, end } = await firstValueFrom(MockBe.getKmBoundsForIntersection());
          if (fromKilometer >= begin && fromKilometer <= end) {
            return pass(fromKilometer);
          } else {
            return repair(null);
          }
        })
      .endGroup()
      .group('serial')
        // ... same as fromIntersection/fromKilometer but for toIntersection/toKilometer
      .endGroup()
    .endGroup()
    .check(['fromKilometer', 'toKilometer'], ({ fromKilometer, toKilometer }) => {
      if (fromKilometer === undefined || toKilometer == undefined || fromKilometer <= toKilometer) {
        return pass({ fromKilometer, toKilometer});
      } else {
        return repair({ fromKilometer: null, toKilometer: null })
      }
    })
})
