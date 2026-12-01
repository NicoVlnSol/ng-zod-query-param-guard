import {DestroyRef, inject} from "@angular/core";
import {Location} from "@angular/common";
import {NavigationBehaviorOptions, Router} from '@angular/router';
import * as z from 'zod';
import {QueryParamShape, RawQueryParam} from './_internal/types';

type UpdaterDefaults = { debounceMs?: number };
type NavigationOptions = Pick<NavigationBehaviorOptions, 'replaceUrl'>;
type UpdateQueryParamOptions = UpdaterDefaults & NavigationOptions;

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

export function injectQueryParamUpdater<Shape extends QueryParamShape>(schema: z.ZodObject<Shape>, defaults: UpdaterDefaults = {}) {
  const router = inject(Router);
  const destroyRef = inject(DestroyRef);
  const keys = new Set(Object.keys(schema.shape));

  let pending: PendingUpdate | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let navigating = false;

  async function flush(): Promise<void> {
    if (navigating || timer !== undefined || !pending) {
      return;
    }

    const batch = pending;
    pending = undefined;
    navigating = true;

    try {
      const target = router.createUrlTree([], {
        queryParams: Object.fromEntries(batch.params),
        queryParamsHandling: 'merge',
        preserveFragment: true
      });

      const result = await router.navigateByUrl(
        router.serializeUrl(target),
        batch.options
      );

      batch.waiters.forEach(({resolve}) => resolve(result));
    } catch (error) {
      batch.waiters.forEach(({reject}) => reject(error));
    } finally {
      navigating = false;
      void flush();
    }
  }

  function cancelPending(): void {
    clearTimeout(timer);
    timer = undefined;

    const batch = pending;
    pending = undefined;
    batch?.waiters.forEach(({resolve}) => resolve(false));
  }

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
    const entries = Object.entries(patch).flatMap(([key, value]) =>
      keys.has(key) && value !== undefined ? [[key, value] as const] : []);

    if (destroyRef.destroyed || entries.length === 0) {
      return Promise.resolve(false);
    }

    const delay = debounceMs ?? defaults.debounceMs ?? 0;
    const batch: PendingUpdate = (pending ??= {
      params: new Map(),
      options: {},
      waiters: []
    });
    for (const [key, value] of entries) {
      batch.params.set(key, value);
    }
    batch.options = navigationOptions;

    return new Promise<boolean>((resolve, reject) => {
      batch.waiters.push({resolve, reject});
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
