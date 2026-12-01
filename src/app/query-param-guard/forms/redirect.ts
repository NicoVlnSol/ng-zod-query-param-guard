import {DestroyRef, inject} from "@angular/core";
import {Location} from "@angular/common";
import {NavigationBehaviorOptions, Router} from '@angular/router';
import * as z from 'zod';
import {QueryParamShape, RawQueryParam} from '../_internal/types';

/**
 * Defaults for one updater instance.
 *
 * @property debounceMs Delay in milliseconds before a batch can navigate. The default is zero.
 */
type UpdaterDefaults = { debounceMs?: number };
type NavigationOptions = Pick<NavigationBehaviorOptions, 'replaceUrl'>;
/**
 * Options for one patch. When calls share a batch, the latest call supplies these options.
 *
 * @property debounceMs Overrides the factory delay. Use zero to skip the wait.
 * @property replaceUrl Replaces the current browser history entry when true.
 */
type UpdateQueryParamOptions = UpdaterDefaults & NavigationOptions;

/**
 * Changes to schema-owned keys in URL format. A value sets a key, `null` removes it,
 * and an omitted key or `undefined` leaves it alone.
 *
 * @typeParam Shape The route's Zod fields, whose input types define the accepted values.
 */
type QueryParamPatch<Shape extends QueryParamShape> = {
  [Key in keyof Shape & string]?:
  | (z.input<Shape[Key]> & RawQueryParam)
  | null
  | undefined
};

type PendingUpdate = {
  params: Map<string, RawQueryParam | null>;
  options: NavigationOptions;
  waiters: {
    resolve: (value: boolean) => void;
    reject: (error: unknown) => void;
  }[];
};

/**
 * Binds a query updater to the current Angular injection context. Call this from a page's
 * field initializer, then call the updater from handlers that change the page's filters.
 *
 * Each call supplies a patch in URL format. The updater ignores keys outside the schema
 * and merges the patch into the current query, keeping the path and fragment. The Router
 * runs the guards and resolvers configured for that navigation.
 *
 * Calls during the debounce window share one navigation. The latest value wins for each
 * key, and the latest call supplies the navigation options. An explicit zero skips the
 * debounce. If a navigation from this updater is already running, the next batch waits.
 * Back, Forward, or destruction of the current injection context cancels pending edits.
 *
 * @typeParam Shape The route fields that determine the patch keys and their input types.
 * @param schema The route's Zod object. Its field input types describe URL values.
 * @param defaults The debounce delay to use when a call does not supply one.
 * @returns A function that accepts a patch and optional call options. Its promise shares
 * the Router result with the rest of the batch, resolves to `false` for an empty patch
 * or a cancelled pending edit, and rejects if navigation raises an error.
 * @throws If the factory is called outside an Angular injection context.
 *
 * @example
 * ```ts
 * private readonly updateQueryParams = injectQueryParamUpdater(listQuerySchema, {
 *   debounceMs: 300,
 * });
 *
 * applySearch(search: string) {
 *   return this.updateQueryParams({ search: search || null }, { replaceUrl: true });
 * }
 * ```
 */
export function injectQueryParamModelUpdater<Shape extends QueryParamShape>(schema: z.ZodObject<Shape>, defaults: UpdaterDefaults = {}) {
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  const keys = new Set(Object.keys(schema.shape));

  let pending: PendingUpdate | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let navigating = false;

  async function flush(): Promise<void> {
    // Wait for the previous navigation so the next patch merges into the latest URL.
    if (navigating || timer !== undefined || !pending) {
      return;
    }

    // Detach this batch so edits made during navigation can queue separately.
    const batch = pending;
    pending = undefined;
    navigating = true;

    try {
      const target = router.createUrlTree([], {
        queryParams: Object.fromEntries(batch.params),
        queryParamsHandling: 'merge',
        preserveFragment: true
      });

      // Send the serialized URL so the guard sees the same query shape as on reload.
      const result = await router.navigateByUrl(
        router.serializeUrl(target),
        batch.options
      );

      batch.waiters.forEach(({resolve}) => resolve(result));
    } catch (error) {
      batch.waiters.forEach(({reject}) => reject(error));
    } finally {
      navigating = false;
      // A newer batch's timer may have expired during this navigation.
      void flush();
    }
  }

  function cancelPending(): void {
    // Clear the timer before settling callers whose edits will never navigate.
    clearTimeout(timer);
    timer = undefined;

    const batch = pending;
    pending = undefined;
    batch?.waiters.forEach(({resolve}) => resolve(false));
  }

  // Query-only history navigation can reuse the page, so teardown alone cannot cancel edits.
  const historyChanges = inject(Location).subscribe(event => {
    if (event.pop) {
      cancelPending();
    }
  })

  destroyRef.onDestroy(() => {
    historyChanges.unsubscribe();
    cancelPending();
  });

  return (patch: QueryParamPatch<Shape>, {
    debounceMs,
    ...navigationOptions
  }: UpdateQueryParamOptions = {}): Promise<boolean> => {
    // Keep null for removals and skip empty patches so they leave the timer alone.
    const entries = Object.entries(patch).flatMap(([key, value]) =>
      keys.has(key) && value !== undefined ? [[key, value] as const] : []);

    if (destroyRef.destroyed || entries.length === 0) {
      return Promise.resolve(false);
    }

    // Keep an explicit zero so callers can flush a pending batch immediately.
    const delay = debounceMs ?? defaults.debounceMs ?? 0;
    const batch: PendingUpdate = (pending ??= {
      params: new Map(),
      options: {},
      waiters: []
    });
    // Merge edits from different controls into the same pending navigation.
    for (const [key, value] of entries) {
      batch.params.set(key, value);
    }
    batch.options = navigationOptions;

    return new Promise<boolean>((resolve, reject) => {
      batch.waiters.push({resolve, reject});
      // Measure the debounce from the most recent change to this batch.
      clearTimeout(timer);
      timer = undefined;

      if (delay > 0) {
        timer = setTimeout(() => {
          timer = undefined;
          void flush();
        }, delay)
      } else {
        void flush();
      }
    })
  }
}
