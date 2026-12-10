import {Component, inject, InjectionToken} from '@angular/core';
import {TestBed} from '@angular/core/testing';
import {NavigationCancel, NavigationCancellationCode, provideRouter, Router} from '@angular/router';
import type {CanActivateFn} from '@angular/router';
import {firstValueFrom, Observable, of, ReplaySubject} from 'rxjs';
import * as z from 'zod';
import {checksFor, pass, queryParamGuard, reject, repair} from './guard2';

const routeCode = new InjectionToken<string>('route code');

@Component({template: ''})
class TestPage {}

function setup(guard: CanActivateFn) {
  TestBed.configureTestingModule({
    providers: [provideRouter([
      {path: 'home', component: TestPage},
      {
        path: 'search',
        component: TestPage,
        canActivate: [guard],
        providers: [{provide: routeCode, useValue: 'A01'}],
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
  return {router, redirects};
}

describe('queryParamGuard checks', () => {
  it('runs checks after applying schema fallbacks and supports route injection after an async check', async () => {
    const schema = z.object({
      route: z.literal('A01'),
      km: z.string().regex(/^\d+$/).transform(Number),
    });
    const {group} = checksFor(schema);
    const seen: [string, number][] = [];
    const {router, redirects} = setup(queryParamGuard(schema, {
      fallbacks: {km: '3'},
      checks: group('serial')
        .field('route', async route => pass(route))
        .field('km', (km, {route}) => {
          seen.push([route, km]);
          return of(route === inject(routeCode) ? pass(km) : reject());
        }),
    }));

    expect(await router.navigateByUrl('/search?route=A01&km=invalid')).toBe(true);
    expect(redirects).toEqual(['/search?route=A01&km=invalid']);
    expect(seen).toEqual([['A01', 3]]);
    expect(router.url).toBe('/search?route=A01&km=3');
  });

  it('applies parallel repairs in one redirect and checks the repaired URL again', async () => {
    const schema = z.object({name: z.string().optional(), age: z.string()});
    const {group} = checksFor(schema);
    const seenAges: string[] = [];
    const navigationInfo = {};
    const {router, redirects} = setup(queryParamGuard(schema, {
      checks: group('parallel')
        .field('name', name => name === '' ? repair(null) : pass(name))
        .field('age', age => {
          expect(inject(Router).currentNavigation()?.extras.info).toBe(navigationInfo);
          seenAges.push(age);
          return age === '0' ? repair('18') : pass(age);
        }),
    }));

    const target = '/search;list=students?name=&age=0&tag=a&tag=b#results';
    expect(await router.navigateByUrl(target, {info: navigationInfo, replaceUrl: true})).toBe(true);
    expect(redirects).toEqual([target]);
    expect(seenAges).toEqual(['0', '18']);
    expect(router.url).toBe('/search;list=students?age=18&tag=a&tag=b#results');
    expect(router.lastSuccessfulNavigation()?.extras.replaceUrl).toBe(true);
  });

  it('cancels rejected, schema-invalid, and unchanged repairs', async () => {
    const schema = z.object({age: z.string().regex(/^\d+$/)});
    const {field} = checksFor(schema);
    const {router, redirects} = setup(queryParamGuard(schema, {
      checks: field('age', age => {
        if (age === '0') return reject();
        return repair(age === '1' ? 'invalid' : age);
      }),
    }));

    expect(await router.navigateByUrl('/home')).toBe(true);
    for (const age of ['0', '1', '2']) {
      expect(await router.navigateByUrl('/search?age=' + age)).toBe(false);
    }
    expect(redirects).toEqual([]);
    expect(router.url).toBe('/home');
  });

  it('stops repair cycles and caps chains that keep producing new URLs', async () => {
    const schema = z.object({value: z.string()});
    const {field} = checksFor(schema);
    const {router, redirects} = setup(queryParamGuard(schema, {
      checks: field('value', value => {
        if (value === 'valid') return pass();
        if (value === 'a') return repair('b');
        if (value === 'b') return repair('a');
        return repair(String(Number(value) + 1));
      }),
    }));

    expect(await router.navigateByUrl('/search?value=a')).toBe(false);
    expect(redirects.splice(0)).toEqual(['/search?value=a']);
    expect(await router.navigateByUrl('/search?value=0')).toBe(false);
    expect(redirects).toHaveLength(10);
    expect(await router.navigateByUrl('/search?value=valid')).toBe(true);
  });

  it('unsubscribes a pending check when another navigation starts', async () => {
    const schema = z.object({name: z.string()});
    const {field} = checksFor(schema);
    const started = new ReplaySubject<void>(1);
    let unsubscribed = false;
    const {router} = setup(queryParamGuard(schema, {
      checks: field('name', () => new Observable<ReturnType<typeof pass>>(() => {
        started.next();
        return () => { unsubscribed = true; };
      })),
    }));

    const pending = router.navigateByUrl('/search?name=test');
    await firstValueFrom(started);
    expect(await router.navigateByUrl('/home')).toBe(true);
    expect(await pending).toBe(false);
    expect(unsubscribed).toBe(true);
  });
});
