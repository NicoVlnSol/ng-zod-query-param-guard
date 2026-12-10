import {
  NavigationCancel,
  NavigationCancellationCode,
  NavigationEnd,
  NavigationError,
  NavigationSkipped,
  UrlTree,
} from '@angular/router';
import type {RedirectCommand, Router} from '@angular/router';
import {filter, take} from 'rxjs';
import type * as z from 'zod';
import {createValidatedQueryRedirect} from './query-schema-validation';
import type {QueryParamShape, RepairPatch} from './types';

const maxRepairRedirects = 10;

type RepairChain = {
  nextNavigationId: number;
  destination: string;
  visited: ReadonlySet<string>;
  redirects: number;
};

function urlKey(router: Router, url: UrlTree): string {
  // Ignore query key order while preserving the order of repeated values.
  const keys = Object.keys(url.queryParams).sort();
  const params = Object.fromEntries(keys.map(key => [key, url.queryParams[key]]));
  return router.serializeUrl(new UrlTree(url.root, params, url.fragment));
}

export function createQueryRepairRedirects(schema: z.ZodObject<QueryParamShape>) {
  const chains = new WeakMap<Router, RepairChain>();

  function follow(router: Router, target: UrlTree, redirect: RedirectCommand): false | RedirectCommand {
    const current = urlKey(router, target);
    const destination = urlKey(router, redirect.redirectTo);
    if (current === destination) return false;

    const navigation = router.currentNavigation();
    if (!navigation) return redirect;

    const pending = chains.get(router);
    const chain = pending?.nextNavigationId === navigation.id
      && navigation.trigger === 'imperative'
      && pending.destination === urlKey(router, navigation.extractedUrl) ? pending : undefined;
    const redirects = chain?.redirects ?? 0;
    const visited = new Set(chain?.visited);
    visited.add(current);
    if (redirects >= maxRepairRedirects || visited.has(destination)) {
      return false;
    }

    // Carry the chain forward only if Angular redirects this navigation.
    // Keep the caller's navigation extras available to the page and form helpers.
    router.events.pipe(
      filter(event => (event instanceof NavigationCancel || event instanceof NavigationEnd
        || event instanceof NavigationError || event instanceof NavigationSkipped) && event.id === navigation.id),
      take(1),
    ).subscribe(event => {
      if (event instanceof NavigationCancel && event.code === NavigationCancellationCode.Redirect) {
        chains.set(router, {nextNavigationId: navigation.id + 1, destination, visited, redirects: redirects + 1});
      }
    });

    return redirect;
  }

  function repair(router: Router, target: UrlTree, patch: RepairPatch): false | RedirectCommand {
    const queryParams = new Map(Object.entries(target.queryParams));
    for (const [key, value] of Object.entries(patch)) {
      if (value === null) {
        queryParams.delete(key);
      } else {
        queryParams.set(key, value);
      }
    }

    const redirect = createValidatedQueryRedirect(schema, router, target, Object.fromEntries(queryParams));
    return redirect && follow(router, target, redirect);
  }

  return {follow, repair};
}
