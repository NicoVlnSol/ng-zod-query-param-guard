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

export interface QueryParamGuardOptions<Shape extends QueryParamShape> {
  fallbacks?: Partial<Record<keyof Shape & string, RawQueryParam>>;
}

export const queryParamGuard = <Shape extends QueryParamShape>(schema: z.ZodObject<Shape>, options?: QueryParamGuardOptions<Shape>) => {
  const fallbacks = new Map(Object.entries(options?.fallbacks ?? {}));

  return ((route: ActivatedRouteSnapshot, state: RouterStateSnapshot) => {
    const currentParams = route.queryParams;

    if (schema.safeParse(currentParams).success) {
      return true;
    }

    const repairedParams = new Map(Object.entries(currentParams));

    for (const [key, field] of Object.entries(schema.shape)) {
      if (field.safeParse(repairedParams.get(key)).success) {
        continue;
      }

      const fallback = fallbacks.get(key);
      if (fallback !== undefined) {
        repairedParams.set(key, fallback);
      } else if (field.safeParse(undefined).success) {
        repairedParams.delete(key);
      } else {
        return false;
      }
    }

    const router = inject(Router);
    const target = router.parseUrl(state.url);
    const repairedUrl = router.serializeUrl(
      new UrlTree(target.root, Object.fromEntries(repairedParams), target.fragment)
    );

    if (repairedUrl === router.serializeUrl(target)) {
      return false;
    }

    const redirect = router.parseUrl(repairedUrl);
    return schema.safeParse(redirect.queryParams).success
      ? new RedirectCommand(redirect)
      : false;
  }) satisfies CanActivateFn;
}


