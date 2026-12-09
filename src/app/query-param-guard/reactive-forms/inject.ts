import {QueryParamShape} from '../_internal/types';
import {FormControl, FormGroup} from '@angular/forms';
import {z} from 'zod';
import {DestroyRef, ErrorHandler, inject} from '@angular/core';
import {
  ActivatedRoute,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  Router
} from '@angular/router';
import {parseQueryParams} from '../parser';

type EmptyValue = '' | null;
type Values = Record<string, unknown>;
type Options = { debounceMs?: number, replaceUrl?: boolean };
type Draft = { values: Values, revision: number };

type EmptyValues<Shape extends QueryParamShape, Empty> = {
  [Key in keyof Empty]-?: Key extends keyof Shape
    ? undefined extends z.output<Shape[Key]> ? EmptyValue : never
    : never
};

type Controls<Shape extends QueryParamShape, Empty> = {
  [Key in keyof Shape]-?: FormControl<
    Exclude<z.output<Shape[Key]>, undefined> |
    (Key extends keyof Empty
      ? Empty[Key]
      : undefined extends z.output<Shape[Key]> ? null : never)>;
};

/**
 * Creates a typed `FormGroup` from the active route's query parameters and keeps it in sync with the URL.
 * Call this in an Angular injection context, such as a component field initializer.
 *
 * Changed strings and finite numbers are written after the debounce delay. The schema checks the
 * merged query before navigation, so invalid edits stay in the form. Back, Forward, and other
 * external navigations cancel queued edits.
 *
 * @param schema A synchronous Zod object that parses the URL and validates pending updates.
 * @param options `debounceMs` defaults to 0. Set `replaceUrl` to `true` to replace the current history entry.
 * @returns A `FormGroup` with one control per schema field. Fields that parse to `undefined` start at `null`.
 * @throws {ZodError} If the initial query fails validation.
 * @throws If called outside an Angular injection context.
 */
export function injectQueryParamFormGroup<Shape extends QueryParamShape>(
  schema: z.ZodObject<Shape>,
  options?: Options & { emptyValues?: never }
): FormGroup<Controls<Shape, {}>>;

/**
 * Creates a URL-bound `FormGroup` with configured empty values for optional fields.
 * An empty value fills a missing parsed field. Changing the control to that value removes its query key.
 *
 * @param schema A synchronous Zod object that parses the URL and validates pending updates.
 * @param options Configure `emptyValues` for fields that can parse to `undefined`. Use `''` for text or
 * `null` for numbers. `debounceMs` defaults to 0 and `replaceUrl` defaults to `false`.
 * @returns A typed group to bind with `[formGroup]` and `formControlName`.
 * @throws {ZodError} If the initial query fails validation.
 * @throws If called outside an Angular injection context.
 *
 * @example
 * ```ts
 * protected readonly filters = injectQueryParamFormGroup(filterSchema, {
 *   emptyValues: { nameQuery: '', ageQuery: null },
 *   debounceMs: 300,
 * });
 * ```
 */
export function injectQueryParamFormGroup<Shape extends QueryParamShape, const Empty extends Record<string, EmptyValue>>(
  schema: z.ZodObject<Shape>,
  options: Options & { emptyValues: Empty & EmptyValues<Shape, Empty> }
): FormGroup<Controls<Shape, Empty>>;

export function injectQueryParamFormGroup(
  schema: z.ZodObject,
  {emptyValues = {}, debounceMs = 0, replaceUrl = false}: Options & { emptyValues?: Record<string, EmptyValue> } = {}
): FormGroup<Record<string, FormControl<unknown>>> {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  const errors = inject(ErrorHandler);
  const keys = Object.keys(schema.shape);
  const empty = new Map(Object.entries(emptyValues));
  // Tag writes so Router events can tell them apart from external navigation.
  const navigationInfo = {};

  function toFormValues(parsed: Values): Values {
    return Object.fromEntries(keys.map(key => [
      key,
      Object.hasOwn(parsed, key) && parsed[key] !== undefined
        ? parsed[key]
        : empty.get(key) ?? null
    ]));
  }

  function sameValues(first: Values, second: Values): boolean {
    return keys.every(key => Object.is(first[key], second[key]));
  }

  let baseline = toFormValues(parseQueryParams(schema, route.snapshot));
  // Build controls for absent fields too. Each control resets to its opening value.
  const form = new FormGroup(Object.fromEntries(keys.map(key => [
    key, new FormControl<unknown>(baseline[key], {nonNullable: true})
  ])));

  // The latest form value can differ from the URL baseline while an edit is pending.
  let observed = baseline;
  let revision = 0;
  let pending: Draft | undefined;
  let writing: Draft | undefined;
  let externalNavigation: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelPending(): void {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  }

  async function flush(): Promise<void> {
    // Let navigation settle before merging the next patch into the current URL.
    if (destroyRef.destroyed || timer !== undefined || writing || externalNavigation !== undefined || !pending) {
      return;
    }

    const draft = pending;
    pending = undefined;
    // A caller can change the form with emitEvent: false while a draft waits.
    if (!sameValues(draft.values, form.getRawValue())) {
      return;
    }

    // Preserve the URL spelling of untouched fields, such as an age of "023".
    const patch: [string, string | null][] = [];
    for (const key of keys) {
      const value = draft.values[key];
      if (Object.is(value, baseline[key])) {
        continue;
      }

      if (value == null || value === empty.get(key)) {
        // Angular removes a query key when its merged value is null.
        patch.push([key, null]);
      } else if (typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value))) {
        patch.push([key, String(value)]);
      } else {
        return;
      }
    }

    if (patch.length === 0) {
      return;
    }

    writing = draft;
    try {
      const target = router.serializeUrl(router.createUrlTree([], {
        queryParams: Object.fromEntries(patch),
        queryParamsHandling: 'merge',
        preserveFragment: true
      }));

      if (target === router.url) {
        return;
      }
      // Check the whole decoded query so cross-field rules see the same values as the guard.
      if (!schema.safeParse(router.parseUrl(target).queryParams).success) {
        return;
      }

      await router.navigateByUrl(target, {info: navigationInfo, replaceUrl});
    } catch (error) {
      errors.handleError(error);
    } finally {
      writing = undefined;
      // The next edit may already be ready by the time this navigation settles.
      void flush();
    }
  }

  const navigations = router.events.subscribe(event => {
    const ownWrite = router.currentNavigation()?.extras.info === navigationInfo;

    if (event instanceof NavigationStart && !ownWrite) {
      // Back, Forward, and other external navigations take priority over queued edits.
      externalNavigation = event.id;
      cancelPending();
    }

    if (event instanceof NavigationEnd) {
      const parsed = schema.safeParse(route.snapshot.queryParams);
      if (parsed.success) {
        // Future edits compare against the completed URL even if a newer draft stays in the form.
        baseline = toFormValues(parsed.data);

        if (!ownWrite || (writing?.revision === revision && sameValues(writing.values, form.getRawValue()))) {
          cancelPending();
          observed = baseline;
          // A URL read updates the controls without queuing another write.
          form.setValue(baseline, {emitEvent: false});
        }
      }
    }

    if (
      (event instanceof NavigationEnd || event instanceof NavigationCancel || event instanceof NavigationError)
      && event.id === externalNavigation
    ) {
      externalNavigation = undefined;
      void flush();
    }
  });

  const edits = form.valueChanges.subscribe(() => {
    // Include disabled controls so editing one field leaves the others in the URL.
    const values = form.getRawValue();
    if (sameValues(values, observed)) {
      return;
    }

    // A revision distinguishes newer edits even if the form returns to the same values.
    observed = values;
    pending = {values, revision: ++revision};
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, debounceMs);
  });

  destroyRef.onDestroy(() => {
    cancelPending();
    edits.unsubscribe();
    navigations.unsubscribe();
  });

  return form;
}
