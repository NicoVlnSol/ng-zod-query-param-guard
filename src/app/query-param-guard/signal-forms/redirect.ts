import * as z from 'zod';
import {DestroyRef, effect, ErrorHandler, inject, Injector, WritableSignal} from '@angular/core';
import {ActivatedRoute, NavigationEnd, NavigationStart, Router} from '@angular/router';

export function injectQueryParamFormBinding<Schema extends z.ZodObject>(
  schema: Schema,
  { debounceMs = 300, replaceUrl = false } = {}
) {
  type Value = z.output<Schema>;

  const router = inject(Router);
  const route = inject(ActivatedRoute);
  const injector = inject(Injector);
  const destroyRef = inject(DestroyRef);
  const errors = inject(ErrorHandler);
  const keys = Object.keys(schema.shape);

  return (model: WritableSignal<Value>): void => {
    let observed = model();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const writes = new WeakMap<object, Value>();

    function readUrl(): void {
      clearTimeout(timer);
      const parsed = schema.safeParse(route.snapshot.queryParams);
      if (parsed.success) {
        model.set(parsed.data);
        observed = model();
      }
    }

    function writeUrl(draft: Value): void {
      if (model() !== draft) {
        return;
      }

      try {
        const encoded = schema.safeEncode(draft);
        if (!encoded.success) {
          return;
        }

        const raw: Record<string, unknown> = encoded.data;
        const queryParams = Object.fromEntries(keys.map(key => {
          const value = raw[key];
          if (value !== undefined && typeof value !== 'string') {
            throw new TypeError(`The query field "${key}" must encode to a string or undefined`);
          }

          return [key, value ?? null];
        }));

        const target = router.serializeUrl(router.createUrlTree([], {
          queryParams,
          queryParamsHandling: 'merge',
          preserveFragment: true
        }));
        if (target !== router.url) {
          return;
        }

        const info = {};
        writes.set(info, draft);
        void router.navigateByUrl(target, { info, replaceUrl })
          .catch(error => errors.handleError(error));
      } catch (error) {
        errors.handleError(error);
      }
    }

    readUrl();

    const navigations = router.events.subscribe(event => {
      const info = router.currentNavigation()?.extras.info;
      const sent = typeof info === 'object' && info !== null ? writes.get(info) : undefined;

      if (event instanceof NavigationStart && sent === undefined) {
        clearTimeout(timer);
      }

      // An earlier navigation can finish while the user is editing a newer value.
      if (event instanceof NavigationEnd && (sent === undefined || sent === model())) {
        readUrl();
      }
    });

    effect(() => {
      const draft = model();
      if (draft === observed) {
        return;
      }

      observed = draft;
      clearTimeout(timer);
      timer = setTimeout(() => writeUrl(draft), debounceMs);
    }, { injector });

    destroyRef.onDestroy(() => {
      clearTimeout(timer);
      navigations.unsubscribe();
    })
  }
}
