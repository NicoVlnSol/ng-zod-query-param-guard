import {inject} from '@angular/core';
import {RedirectCommand, Router, UrlTree} from '@angular/router';
import type {ActivatedRouteSnapshot, Params, RouterStateSnapshot} from '@angular/router';
import type * as z from 'zod';
import type {QueryParamShape, RawQueryParam} from './types';

type QuerySchemaResult<Query> =
  | {success: true; query: Query}
  | {success: false; decision: false | RedirectCommand};

export function createValidatedQueryRedirect(
  schema: z.ZodObject<QueryParamShape>,
  router: Router,
  target: UrlTree,
  queryParams: Params,
): false | RedirectCommand {
  const repairedUrl = router.serializeUrl(new UrlTree(target.root, queryParams, target.fragment));
  if (repairedUrl === router.serializeUrl(target)) {
    return false;
  }

  // Validate the query in the form Angular reads from the redirected URL.
  const redirect = router.parseUrl(repairedUrl);
  return schema.safeParse(redirect.queryParams).success ? new RedirectCommand(redirect) : false;
}

export function createQuerySchemaValidator<Shape extends QueryParamShape>(
  schema: z.ZodObject<Shape>,
  fallbackValues?: Partial<Record<keyof Shape & string, RawQueryParam>>,
) {
  const fallbacks = new Map(Object.entries(fallbackValues ?? {}));

  return (
    route: ActivatedRouteSnapshot,
    state: RouterStateSnapshot,
  ): QuerySchemaResult<z.output<z.ZodObject<Shape>>> => {
    const currentParams = route.queryParams;

    // Check object-level rules before attempting individual field repairs.
    const parsed = schema.safeParse(currentParams);
    if (parsed.success) {
      return {success: true, query: parsed.data};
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
        return {success: false, decision: false};
      }
    }

    // Use the pending URL so matrix parameters and named outlets survive the redirect.
    const router = inject(Router);
    const target = router.parseUrl(state.url);
    const decision = createValidatedQueryRedirect(schema, router, target, Object.fromEntries(repairedParams));
    return {success: false, decision};
  };
}
