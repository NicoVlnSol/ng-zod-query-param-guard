import {concatMap, defer, from, isObservable, last, map, mergeMap, of, take, takeWhile, throwIfEmpty, toArray} from 'rxjs';
import type {Observable} from 'rxjs';
import type {CheckDefinition} from '../guard2';
import type {RepairPatch, RepairValue} from './types';

type Values = Readonly<Record<string, unknown>>;
type Leaf = Extract<CheckDefinition, {kind: 'field' | 'check'}>;
type CallbackOutcome = {kind: 'pass' | 'repair'; value: unknown} | {kind: 'reject'};
type CheckCallback = (value: unknown, previous: Values, query: Values) =>
  CallbackOutcome | PromiseLike<CallbackOutcome> | Observable<CallbackOutcome>;
type Invoke = <Result>(callback: () => Result) => Result;

export type CheckPlanOutcome =
  | {kind: 'pass'; results: Values}
  | {kind: 'reject'}
  | {kind: 'repair'; patch: RepairPatch};

function isRepairValue(value: unknown): value is RepairValue {
  return value === null || typeof value === 'string'
    || (Array.isArray(value) && value.every(entry => typeof entry === 'string'));
}

function selectedEntries(check: Extract<Leaf, {kind: 'check'}>, value: unknown): [string, unknown][] {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new TypeError('A multi-field check must supply its results or repairs as an object.');
  }

  const entries = Object.entries(value);
  for (const [key] of entries) {
    if (!check.keys.includes(key)) {
      throw new TypeError(`The check did not declare the query key "${key}".`);
    }
  }
  return entries;
}

function checkResult(check: Leaf, outcome: CallbackOutcome): CheckPlanOutcome {
  switch (outcome.kind) {
    case 'reject':
      return outcome;
    case 'pass': {
      if (check.kind === 'field') {
        return {kind: 'pass', results: {[check.key]: outcome.value}};
      }

      const results = outcome.value === undefined ? {} : Object.fromEntries(selectedEntries(check, outcome.value));
      return {kind: 'pass', results};
    }
    case 'repair': {
      const entries: [string, unknown][] = check.kind === 'field'
        ? [[check.key, outcome.value]]
        : selectedEntries(check, outcome.value).filter(([, value]) => value !== undefined);
      const patch = new Map<string, RepairValue>();
      for (const [key, value] of entries) {
        if (!isRepairValue(value)) {
          throw new TypeError(`A repair for "${key}" must supply a raw URL value or null.`);
        }
        patch.set(key, value);
      }
      return {kind: 'repair', patch: Object.fromEntries(patch)};
    }
    default:
      throw new TypeError('A query check must return pass(), reject(), or repair(...).');
  }
}

function sameRepair(before: RepairValue | undefined, after: RepairValue): boolean {
  return before === after || (Array.isArray(before) && Array.isArray(after)
    && before.length === after.length && before.every((value, index) => value === after[index]));
}

function joinParallel(outcomes: readonly CheckPlanOutcome[]): CheckPlanOutcome {
  const results = new Map<string, unknown>();
  const patches = new Map<string, RepairValue>();
  let repaired = false;

  for (const outcome of outcomes) {
    if (outcome.kind === 'reject') {
      return outcome;
    }

    if (outcome.kind === 'pass') {
      for (const [key, value] of Object.entries(outcome.results)) {
        if (results.has(key)) {
          return {kind: 'reject'};
        }
        results.set(key, value);
      }
    } else {
      repaired = true;
      for (const [key, value] of Object.entries(outcome.patch)) {
        if (patches.has(key) && !sameRepair(patches.get(key), value)) {
          return {kind: 'reject'};
        }
        patches.set(key, value);
      }
    }
  }

  return repaired ? {kind: 'repair', patch: Object.fromEntries(patches)}
    : {kind: 'pass', results: Object.fromEntries(results)};
}

/**
 * Evaluates a check plan against parsed query values. Each subscription starts a fresh run.
 * Pass an invocation context to make services available at the start of each callback.
 */
export function runQueryChecks(plan: CheckDefinition, query: Values, invoke: Invoke = callback => callback()):
  Observable<CheckPlanOutcome> {
  function run(check: CheckDefinition, previous: Values): Observable<CheckPlanOutcome> {
    switch (check.kind) {
      case 'serial':
        return defer(() => {
          let results: Values = {};
          const empty: CheckPlanOutcome = {kind: 'pass', results};
          return from(check.checks).pipe(
            concatMap(child => run(child, {...previous, ...results})),
            takeWhile(outcome => outcome.kind === 'pass', true),
            map(outcome => {
              if (outcome.kind !== 'pass') return outcome;
              results = {...results, ...outcome.results};
              return {kind: 'pass' as const, results};
            }),
            last(undefined, empty),
          );
        });
      case 'parallel':
        return from(check.checks).pipe(
          mergeMap((child, index) => run(child, previous).pipe(map(outcome => ({index, outcome})))),
          takeWhile(({outcome}) => outcome.kind !== 'reject', true),
          toArray(),
          // Keep the plan's key order even when asynchronous branches finish out of order.
          map(branches => joinParallel(branches.sort((a, b) => a.index - b.index).map(branch => branch.outcome))),
        );
      default:
        return defer(() => {
          const read = (key: string) => Object.hasOwn(query, key) ? query[key] : undefined;
          const value = check.kind === 'field' ? read(check.key)
            : Object.fromEntries(check.keys.map(key => [key, read(key)]));
          const callback = check.check as CheckCallback;
          const result = invoke(() => callback(value, previous, query));
          if (isObservable(result) || 'then' in result) return from(result);
          return of(result);
        }).pipe(
          take(1),
          throwIfEmpty(() => new TypeError('A query check completed without an outcome.')),
          map(outcome => checkResult(check, outcome)),
        );
    }
  }

  return run(plan, {});
}
