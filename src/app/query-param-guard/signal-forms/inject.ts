import * as z from 'zod';
import {DestroyRef, effect, ErrorHandler, inject, signal, WritableSignal} from '@angular/core';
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
type Model = Record<string, unknown>;
type FormModel<Value, Empty> = Omit<Value, keyof Empty> & {
  [Key in keyof Empty & keyof Value]-?: Exclude<Value[Key], undefined | Empty[Key]>
}

type EmptyValues<Value, Empty> = {
  [Key in keyof Empty]-?: Key extends keyof Value
    ? undefined extends Value[Key] ? EmptyValue : never
    : never;
};

interface Options {
  /** Milliseconds to wait after the latest edit before writing the URL. Defaults to 300. */
  debounceMs?: number;
  /** Replaces the current history entry when true. Defaults to false. */
  replaceUrl?: boolean;
}

/**
 * Creates a writable Signal Forms model and keeps it in sync with the active route's query parameters.
 * Call this in an Angular injection context, such as a component field initializer.
 *
 * The helper writes changed schema fields after the debounce delay. It supports strings and
 * finite numbers, validates the merged query, and keeps invalid edits in the model.
 * Navigating elsewhere, including with Back or Forward, cancels queued writes.
 *
 * @param schema A synchronous Zod object that parses the URL and validates pending updates.
 * @returns The parsed query as a writable signal to pass to `form()`.
 * @throws {ZodError} If the initial query fails validation.
 * @throws If called outside an Angular injection context.
 */
export function injectQueryParamFormModel<Schema extends z.ZodType>(
  schema: Schema,
  options?: Options & { emptyValues: never }
): WritableSignal<z.output<Schema>>;
/**
 * Creates a URL-bound form model with empty values for optional fields.
 * Clearing a field to its configured empty value removes its query parameter.
 *
 * @param schema A synchronous Zod object that parses the URL and validates pending updates.
 * @param options Use `emptyValues` to fill missing parsed fields with `''` for text or
 * `null` for numbers. The `debounceMs` option defaults to 300. Set `replaceUrl` to `true`
 * to replace the current history entry when writing an edit.
 * @returns A writable signal initialized from the current URL and the configured empty values.
 * @throws {ZodError} If the initial query fails validation.
 * @throws If called outside an Angular injection context.
 *
 * @example
 * ```ts
 * private readonly filters = injectQueryParamFormModel(filterSchema, {
 *   emptyValues: { nameQuery: '', ageQuery: null },
 * });
 * protected readonly filterForm = form(this.filters);
 * ```
 */
export function injectQueryParamFormModel<Schema extends z.ZodType, const Empty extends Record<string, EmptyValue>>(
  schema: Schema,
  options: Options & { emptyValues: Empty & EmptyValues<z.output<Schema>, Empty> }
): WritableSignal<FormModel<z.output<Schema>, Empty>>;
/*
 * Impl
 */
export function injectQueryParamFormModel(
  schema: z.ZodObject,
  {emptyValues = {}, debounceMs = 0, replaceUrl = false}: Options & { emptyValues?: Record<string, EmptyValue> } = {}
): WritableSignal<Model> {
  const route = inject(ActivatedRoute);
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  const errors = inject(ErrorHandler);
  const keys = Object.keys(schema.shape);
  const navigationInfo = {};

  function toFormModel(parsed: Model): Model {
    // Signal Forms omits undefined fields from its field tree.
    const missing = Object.entries(emptyValues).filter(
      ([key]) => !Object.hasOwn(parsed, key) || parsed[key] === undefined,
    );
    return {...parsed, ...Object.fromEntries(missing)};
  }

  let baseline = toFormModel(parseQueryParams(schema, route.snapshot));
  const model = signal(baseline);
  // Track observed values separately so a URL read never queues a write back.
  let observed = baseline;
  let pending: Model | undefined;
  let writing: Model | undefined;
  let externalNavigation: number | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function cancelPending(): void {
    clearTimeout(timer);
    timer = undefined;
    pending = undefined;
  }

  async function flush(): Promise<void> {
    if (
      destroyRef.destroyed || timer !== undefined || writing ||
      externalNavigation !== undefined || !pending
    ) return;

    const draft = pending;
    pending = undefined;
    // A newer edit can reach the signal before the effect runs again.
    if (draft !== model()) return;

    // Keep the original URL representation of untouched fields.
    const patch: [string, string | null][] = [];
    for (const key of keys) {
      const value = draft[key];
      if (Object.is(value, baseline[key])) continue;

      if (value == null || value === emptyValues[key]) {
        // Angular removes a query key when its merged value is null.
        patch.push([key, null]);
      } else if (
        typeof value === 'string' ||
        (typeof value === 'number' && Number.isFinite(value))
      ) {
        patch.push([key, String(value)]);
      } else {
        return;
      }
    }

    if (patch.length === 0) return;

    writing = draft;
    try {
      const target = router.serializeUrl(router.createUrlTree([], {
        queryParams: Object.fromEntries(patch),
        queryParamsHandling: 'merge',
        preserveFragment: true,
      }));

      if (target === router.url) return;
      // Validate the decoded query the guard will see, including untouched fields.
      if (!schema.safeParse(router.parseUrl(target).queryParams).success) return;

      await router.navigateByUrl(target, {info: navigationInfo, replaceUrl});
    } catch (error) {
      errors.handleError(error);
    } finally {
      writing = undefined;
      // A newer draft may have finished debouncing during navigation.
      void flush();
    }
  }

  const navigations = router.events.subscribe(event => {
    const ownWrite = router.currentNavigation()?.extras.info === navigationInfo;

    if (event instanceof NavigationStart && !ownWrite) {
      // Back, Forward, and other external navigations take priority over queued edits.
      externalNavigation = event.id;
      cancelPending();
      observed = model();
    }

    if (event instanceof NavigationEnd) {
      const parsed = schema.safeParse(route.snapshot.queryParams);
      if (parsed.success) {
        // Compare future edits with the completed URL even if a newer draft stays in the form.
        baseline = toFormModel(parsed.data);
        if (!ownWrite || writing === model()) {
          cancelPending();
          observed = baseline;
          model.set(baseline);
        }
      }
    }

    if (
      (event instanceof NavigationEnd || event instanceof NavigationCancel ||
        event instanceof NavigationError) &&
      event.id === externalNavigation
    ) {
      externalNavigation = undefined;
      void flush();
    }
  });

  effect(() => {
    const draft = model();
    if (draft === observed) return;

    observed = draft;
    pending = draft;
    clearTimeout(timer);
    timer = setTimeout(() => {
      timer = undefined;
      void flush();
    }, debounceMs);
  });

  destroyRef.onDestroy(() => {
    cancelPending();
    navigations.unsubscribe();
  });

  return model;
}
