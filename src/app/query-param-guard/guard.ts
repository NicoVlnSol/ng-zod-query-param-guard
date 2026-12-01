import {inject} from '@angular/core';
import {
  ActivatedRouteSnapshot,
  CanActivateFn,
  RedirectCommand,
  Router,
  RouterStateSnapshot,
  UrlTree
} from '@angular/router';
import * as z from 'zod';
import {QueryParamShape, RawQueryParam} from './_internal/types';

/**
 * Configures how the guard repairs query values that fail their field schema.
 *
 * @typeParam Shape The fields declared by the route's Zod object.
 */
export interface QueryParamGuardOptions<Shape extends QueryParamShape> {
  /**
   * Replacement URL values for missing or invalid fields. Supply the value before any Zod
   * transform, such as `'1'` for a field that parses to the number `1`. Each replacement must
   * produce a query that passes the complete schema.
   */
  fallbacks?: Partial<Record<keyof Shape & string, RawQueryParam>>;
}

/**
 * Creates a route guard that checks query parameters against a synchronous Zod object.
 *
 * A valid query proceeds with its original URL values. If it fails, the guard tries configured
 * fallbacks and drops invalid fields whose schemas accept `undefined`. A successful repair
 * redirects to the same route with the repaired query. The guard keeps the path, fragment,
 * and query keys outside the schema when constructing that redirect.
 *
 * Use `runGuardsAndResolvers: 'paramsOrQueryParamsChange'` on routes that should validate
 * changes to the query while the page is already open.
 *
 * @typeParam Shape The fields the guard can repair.
 * @param schema The schema for the full query. Share it with the page's resolver to keep
 * validation and parsing in sync.
 * @param options Route-specific replacements to try when a field fails validation.
 * @returns A `canActivate` guard that allows valid queries, redirects after a valid repair,
 * or cancels navigation when repair fails.
 *
 * @example
 * ```ts
 * canActivate: [queryParamGuard(listQuerySchema, { fallbacks: { page: '1' } })],
 * runGuardsAndResolvers: 'paramsOrQueryParamsChange',
 * ```
 */
export const queryParamGuard = <Shape extends QueryParamShape>(schema: z.ZodObject<Shape>, options?: QueryParamGuardOptions<Shape>) => {
  const fallbacks = new Map(Object.entries(options?.fallbacks ?? {}));

  return ((route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
    const currentParams = route.queryParams;

    // Check object-level rules before attempting individual field repairs.
    if (schema.safeParse(currentParams).success) {
      return true;
    }

    // Start with the full query so repairs carry through keys owned by other features.
    const repairedParams = new Map(Object.entries(currentParams));

    for (const [key, field] of Object.entries(schema.shape)) {
      if (field.safeParse(repairedParams.get(key)).success) {
        continue;
      }

      const fallback = fallbacks.get(key);
      if (fallback !== undefined) {
        repairedParams.set(key, fallback);
      } else if (field.safeParse(undefined).success) {
        // Omitting the field lets a Zod default take effect when the resolver parses it.
        repairedParams.delete(key);
      } else {
        return false;
      }
    }

    // Use the pending URL so matrix parameters and named outlets survive the redirect.
    const router = inject(Router);
    const target = router.parseUrl(state.url);
    const repairedUrl = router.serializeUrl(
      new UrlTree(target.root, Object.fromEntries(repairedParams), target.fragment)
    );

    // An object-level failure can leave every field valid and produce the same URL.
    if (repairedUrl === router.serializeUrl(target)) {
      return false;
    }

    // Recheck the whole query in the form Angular will read on the redirected navigation.
    const redirect = router.parseUrl(repairedUrl);
    return schema.safeParse(redirect.queryParams).success
      ? new RedirectCommand(redirect)
      : false;
  }) satisfies CanActivateFn;
}


