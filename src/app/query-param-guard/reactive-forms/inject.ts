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

export function injectQueryParamFormGroup<Shape extends QueryParamShape>(
  schema: z.ZodObject<Shape>,
  options?: Options & { emptyValues?: never }
): FormGroup<Controls<Shape, {}>>;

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

  // Build every schema control, including fields missing from the URL
  let baseline = toFormValues(parseQueryParams(schema, route.snapshot));
  const form = new FormGroup(Object.fromEntries(keys.map(key => [
    key, new FormControl<unknown>(baseline[key], {nonNullable: true})
  ])));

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
    if (destroyRef.destroyed || timer !== undefined || writing || externalNavigation !== undefined || !pending) {
      return;
    }

    const draft = pending;
    pending = undefined;
    if (!sameValues(draft.values, form.getRawValue())) {
      return;
    }

    // Preserve the URL spelling of untouched fields, such as an age of "023"
    const patch: [string, string | null][] = [];
    for (const key of keys) {
      const value = draft.values[key];
      if (Object.is(value, baseline[key])) {
        continue;
      }

      if (value == null || value === empty.get(key)) {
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
      externalNavigation = event.id;
      cancelPending();
    }

    if (event instanceof NavigationEnd) {
      const parsed = schema.safeParse(route.snapshot.queryParams);
      if (parsed.success) {
        baseline = toFormValues(parsed.data);

        // A complete write must preserve edits that arrived while it was in flight
        if (!ownWrite || (writing?.revision === revision && sameValues(writing.values, form.getRawValue()))) {
          cancelPending();
          observed = baseline;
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
    const values = form.getRawValue();
    if (sameValues(values, observed)) {
      return;
    }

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
