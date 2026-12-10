import {Component} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {NavigationCancel, NavigationCancellationCode, provideRouter, Router} from '@angular/router';
import type {ActivatedRouteSnapshot, Params} from '@angular/router';
import {firstValueFrom, of, ReplaySubject} from 'rxjs';
import type {Observable} from 'rxjs';
import {vi} from 'vitest';
import * as z from 'zod';
import {checksFor, pass, queryParamGuard, reject, repair} from './guard2';
import {parseQueryParams} from './parser';

type KilometerBounds = {begin: number; end: number};

const kilometer = z.string()
  .refine(value => value.trim().length > 0)
  .transform(Number)
  .refine(Number.isSafeInteger)
  .optional();

const highwaySchema = z.object({
  route: z.string().optional(),
  fromIntersection: z.string().optional(),
  toIntersection: z.string().optional(),
  fromKilometer: kilometer,
  toKilometer: kilometer,
});

const validQuery = {
  route: 'A01',
  fromIntersection: 'Kn Linz',
  toIntersection: 'Kn Wels',
  fromKilometer: '2',
  toKilometer: '10',
};

const kilometersByRoute: Record<string, Record<string, KilometerBounds>> = {
  A01: {
    'Kn Linz': {begin: 0, end: 10_000},
    'Kn Wels': {begin: 0, end: 500},
    'Kn Wien': {begin: 0, end: 10_000},
  },
  A02: {'Kn Graz': {begin: 25, end: 300}},
  A03: {},
};

@Component({template: ''})
class TestPage {}

function setupHighway() {
  const backend = {
    getRoutes: vi.fn((): Observable<string[]> => of(Object.keys(kilometersByRoute))),
    getIntersectionsForRoute: vi.fn((route: string): Observable<string[]> =>
      of(Object.keys(kilometersByRoute[route] ?? {}))),
    getKmBoundsForIntersection: vi.fn((route: string, intersection: string) => {
      const bounds = kilometersByRoute[route]?.[intersection];
      if (!bounds) throw new Error(`No kilometer bounds for ${intersection} on ${route}.`);
      return of(bounds);
    }),
  };

  async function checkIntersection(intersection: string | undefined, route: string | undefined) {
    if (intersection === undefined) return pass();
    if (route === undefined) return repair(null);
    const available = await firstValueFrom(backend.getIntersectionsForRoute(route));
    return available.includes(intersection) ? pass(intersection) : repair(null);
  }

  async function checkKilometer(
    value: number | undefined, route: string | undefined, intersection: string | undefined,
  ) {
    if (value === undefined) return pass();
    if (route === undefined || intersection === undefined) return repair(null);
    const {begin, end} = await firstValueFrom(backend.getKmBoundsForIntersection(route, intersection));
    return value >= begin && value <= end ? pass(value) : repair(null);
  }

  const {group} = checksFor(highwaySchema);
  const guard = queryParamGuard(highwaySchema, {
    checks: group('serial')
      .field('route', async route => {
        if (route === undefined) return pass();
        const available = await firstValueFrom(backend.getRoutes());
        return available.includes(route) ? pass(route) : reject();
      })
      .group('parallel')
        .group('serial')
          .field('fromIntersection', (value, {route}) => checkIntersection(value, route))
          .field('fromKilometer', (value, {route, fromIntersection}) => checkKilometer(value, route, fromIntersection))
        .endGroup()
        .group('serial')
          .field('toIntersection', (value, {route}) => checkIntersection(value, route))
          .field('toKilometer', (value, {route, toIntersection}) => checkKilometer(value, route, toIntersection))
        .endGroup()
      .endGroup()
      .check(['fromKilometer', 'toKilometer'], ({fromKilometer, toKilometer}) => {
        if (fromKilometer === undefined || toKilometer === undefined || fromKilometer <= toKilometer) {
          return pass({fromKilometer, toKilometer});
        }
        return repair({fromKilometer: null, toKilometer: null});
      }),
  });

  const resolveFilters = vi.fn((route: ActivatedRouteSnapshot) => parseQueryParams(highwaySchema, route));
  TestBed.configureTestingModule({
    providers: [provideRouter([
      {path: 'home', component: TestPage},
      {
        path: 'highway',
        component: TestPage,
        canActivate: [guard],
        resolve: {filters: resolveFilters},
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
      },
    ])],
  });

  const router = TestBed.inject(Router);
  const redirects: string[] = [];
  router.events.subscribe(event => {
    if (event instanceof NavigationCancel && event.code === NavigationCancellationCode.Redirect) {
      redirects.push(event.url);
    }
  });

  function navigate(queryParams: Params, fragment?: string) {
    return router.navigateByUrl(router.createUrlTree(['/highway'], {queryParams, fragment}));
  }

  return {backend, navigate, redirects, resolveFilters, router};
}

describe('highway query guard', () => {
  it('accepts a URL without filters and skips all lookups', async () => {
    const {backend, navigate, redirects, resolveFilters} = setupHighway();

    expect(await navigate({})).toBe(true);

    expect(backend.getRoutes).not.toHaveBeenCalled();
    expect(backend.getIntersectionsForRoute).not.toHaveBeenCalled();
    expect(backend.getKmBoundsForIntersection).not.toHaveBeenCalled();
    expect(redirects).toEqual([]);
    expect(resolveFilters.mock.results[0]?.value).toEqual({});
  });

  it.each([
    {from: '2', to: '10'},
    {from: '0', to: '500'},
    {from: '500', to: '500'},
  ])('accepts the numeric range $from to $to and resolves it as numbers', async ({from, to}) => {
    const {navigate, redirects, resolveFilters} = setupHighway();
    const query = {...validQuery, fromKilometer: from, toKilometer: to};

    expect(await navigate(query)).toBe(true);

    expect(redirects).toEqual([]);
    expect(resolveFilters.mock.results[0]?.value).toEqual({
      ...query, fromKilometer: Number(from), toKilometer: Number(to),
    });
  });

  it('rejects an unknown route before looking up intersections or resolving the page', async () => {
    const {backend, navigate, redirects, resolveFilters, router} = setupHighway();
    expect(await router.navigateByUrl('/home')).toBe(true);

    expect(await navigate({...validQuery, route: 'A99'})).toBe(false);

    expect(backend.getRoutes).toHaveBeenCalledTimes(1);
    expect(backend.getIntersectionsForRoute).not.toHaveBeenCalled();
    expect(backend.getKmBoundsForIntersection).not.toHaveBeenCalled();
    expect(resolveFilters).not.toHaveBeenCalled();
    expect(redirects).toEqual([]);
    expect(router.url).toBe('/home');
  });

  it('waits for the route, then validates the two endpoints independently', async () => {
    const {backend, navigate, resolveFilters} = setupHighway();
    const routes = new ReplaySubject<string[]>(1);
    const from = new ReplaySubject<string[]>(1);
    const to = new ReplaySubject<string[]>(1);
    backend.getRoutes.mockReturnValue(routes);
    backend.getIntersectionsForRoute.mockReturnValueOnce(from).mockReturnValueOnce(to);

    const navigation = navigate(validQuery);
    await vi.waitFor(() => expect(backend.getRoutes).toHaveBeenCalledOnce());
    expect(backend.getIntersectionsForRoute).not.toHaveBeenCalled();
    routes.next(['A01']);

    await vi.waitFor(() => expect(backend.getIntersectionsForRoute.mock.calls).toEqual([['A01'], ['A01']]));
    expect(backend.getKmBoundsForIntersection).not.toHaveBeenCalled();
    to.next(['Kn Wels']);

    await vi.waitFor(() => expect(backend.getKmBoundsForIntersection.mock.calls).toEqual([['A01', 'Kn Wels']]));
    expect(resolveFilters).not.toHaveBeenCalled();
    from.next(['Kn Linz']);

    expect(await navigation).toBe(true);
    expect(backend.getKmBoundsForIntersection.mock.calls).toEqual([
      ['A01', 'Kn Wels'],
      ['A01', 'Kn Linz'],
    ]);
    expect(resolveFilters).toHaveBeenCalledOnce();
  });

  it.each(['from', 'to'] as const)('removes a foreign %s intersection and its kilometer', async endpoint => {
    const {backend, navigate, redirects, resolveFilters, router} = setupHighway();
    const intersection = `${endpoint}Intersection` as const;
    const distance = `${endpoint}Kilometer` as const;
    const query = {...validQuery, [intersection]: 'Kn Graz', view: 'map'};
    const {[intersection]: removedIntersection, [distance]: removedKilometer, ...repaired} = query;

    expect(await navigate(query, 'results')).toBe(true);

    const [initial, afterIntersectionRepair] = redirects.map(url => router.parseUrl(url).queryParams);
    expect(redirects).toHaveLength(2);
    expect(initial).toEqual(query);
    expect(afterIntersectionRepair).toEqual({...repaired, [distance]: removedKilometer});
    expect(router.parseUrl(router.url).queryParams).toEqual(repaired);
    expect(router.parseUrl(router.url).fragment).toBe('results');
    expect(backend.getKmBoundsForIntersection).not.toHaveBeenCalledWith('A01', removedIntersection);
    expect(resolveFilters).toHaveBeenCalledOnce();
  });

  it('removes endpoints and kilometers that have no route without calling the backend', async () => {
    const {backend, navigate, redirects, router} = setupHighway();

    expect(await navigate({...validQuery, route: undefined})).toBe(true);

    expect(redirects.map(url => router.parseUrl(url).queryParams)).toEqual([
      {fromIntersection: 'Kn Linz', toIntersection: 'Kn Wels', fromKilometer: '2', toKilometer: '10'},
      {fromKilometer: '2', toKilometer: '10'},
    ]);
    expect(router.url).toBe('/highway');
    expect(backend.getRoutes).not.toHaveBeenCalled();
    expect(backend.getIntersectionsForRoute).not.toHaveBeenCalled();
    expect(backend.getKmBoundsForIntersection).not.toHaveBeenCalled();
  });

  it.each([
    {reason: 'both endpoints exceed their bounds', from: '-1', to: '501'},
    {reason: 'the endpoints are in bounds but reversed', from: '90', to: '10'},
  ])('clears both kilometers in one redirect when $reason', async ({from, to}) => {
    const {navigate, redirects, resolveFilters, router} = setupHighway();
    const query = {...validQuery, fromKilometer: from, toKilometer: to};
    const expected = {route: 'A01', fromIntersection: 'Kn Linz', toIntersection: 'Kn Wels'};

    expect(await navigate(query)).toBe(true);

    expect(redirects.map(url => router.parseUrl(url).queryParams)).toEqual([query]);
    expect(router.parseUrl(router.url).queryParams).toEqual(expected);
    expect(resolveFilters).toHaveBeenCalledOnce();
    expect(resolveFilters.mock.results[0]?.value).toEqual(expected);
  });

  it('revalidates query-only navigation and keeps a valid kilometer after repairing the other', async () => {
    const {navigate, redirects, resolveFilters, router} = setupHighway();
    expect(await navigate(validQuery)).toBe(true);

    // The new start value is out of bounds and greater than the end value.
    // Repairing it first leaves a valid one-sided range.
    const query = {...validQuery, fromKilometer: '10001'};
    expect(await navigate(query)).toBe(true);

    const {fromKilometer, ...expected} = validQuery;
    expect(redirects.map(url => router.parseUrl(url).queryParams)).toEqual([query]);
    expect(router.parseUrl(router.url).queryParams).toEqual(expected);
    expect(resolveFilters).toHaveBeenCalledTimes(2);
    expect(resolveFilters.mock.results[1]?.value).toEqual({...expected, toKilometer: 10});
  });

  it.each([
    {label: 'blank', value: ' '},
    {label: 'fractional', value: '1.5'},
    {label: 'unsafe', value: '9007199254740992'},
    {label: 'repeated', value: ['1', '2']},
  ])('clears a $label kilometer before any custom lookup', async ({value}) => {
    const {backend, navigate, redirects, resolveFilters, router} = setupHighway();
    const pendingQueries: Params[] = [];
    backend.getRoutes.mockImplementation(() => {
      pendingQueries.push(router.currentNavigation()!.extractedUrl.queryParams);
      return of(['A01']);
    });

    expect(await navigate({...validQuery, fromKilometer: value})).toBe(true);

    const expected = {route: 'A01', fromIntersection: 'Kn Linz', toIntersection: 'Kn Wels', toKilometer: '10'};
    expect(redirects).toHaveLength(1);
    expect(pendingQueries).toEqual([expected]);
    expect(backend.getKmBoundsForIntersection.mock.calls).toEqual([['A01', 'Kn Wels']]);
    expect(resolveFilters.mock.results[0]?.value).toEqual({...expected, toKilometer: 10});
  });
});
