import * as z from 'zod';
import {DestroyRef, effect, ErrorHandler, inject, Injector, WritableSignal} from '@angular/core';
import {ActivatedRoute, NavigationEnd, NavigationStart, Router} from '@angular/router';

/**
 * Creates a query binding in the component's injection context.
 *
 * @param schema A synchronous Zod object whose input fields are strings or undefined.
 * @param options The debounce delay in milliseconds and browser history behavior.
 * @returns A function that binds one writable model for the component's lifetime.
 */
export function injectQueryParamFormBinding<Schema extends z.ZodObject>(
  schema: Schema,
  {debounceMs = 300, replaceUrl = false} = {}
) {
  type Value = z.output<Schema>;

  const router = inject(Router);
  const route = inject(ActivatedRoute);
  // Capture the injector so the returned function can also be called from ngOnInit.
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

        // Use the hydrated model as the baseline so the effect doesn't write it back.
        observed = model();
      }
    }

    function writeUrl(draft: Value): void {
      // The form can change before the effect gets a chance to replace this timer.
      if (model() !== draft) {
        return;
      }

      try {
        // Invalid drafts stay in the form while the user corrects them.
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

          // Angular removes a query key when its merged value is null.
          return [key, value ?? null];
        }));

        // Navigate with the serialized URL so the guard sees the same values as on reload.
        const target = router.serializeUrl(router.createUrlTree([], {
          queryParams,
          queryParamsHandling: 'merge',
          preserveFragment: true
        }));
        if (target !== router.url) {
          return;
        }

        // Tag the navigation so its completion can be matched to the draft it wrote.
        const info = {};
        writes.set(info, draft);
        void router.navigateByUrl(target, {info, replaceUrl})
          .catch(error => errors.handleError(error));
      } catch (error) {
        errors.handleError(error);
      }
    }

    // Hydrate the deep link before the effect can observe the form's initial values.
    readUrl();

    const navigations = router.events.subscribe(event => {
      const info = router.currentNavigation()?.extras.info;
      const sent = typeof info === 'object' && info !== null ? writes.get(info) : undefined;

      // Back, Forward, and other external navigations take precedence over queued edits.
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
      // Debounce the latest draft. Encoding happens after the user pauses.
      timer = setTimeout(() => writeUrl(draft), debounceMs);
    }, {injector});

    // Angular cleans up the effect. Release the timer and Router subscription here.
    destroyRef.onDestroy(() => {
      clearTimeout(timer);
      navigations.unsubscribe();
    });
  }
}
