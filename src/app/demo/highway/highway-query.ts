import {inject} from '@angular/core';
import {Router} from '@angular/router';
import * as z from 'zod';
import {checksFor, pass, queryParamGuard, reject, repair} from '../../query-param-guard';

type Intersection = {name: string; from: number; to: number};
type Highway = {code: string; intersections: readonly Intersection[]};

export const highways: readonly Highway[] = [
  {
    code: 'A01',
    intersections: [
      {name: 'Kn Linz', from: 0, to: 10_000},
      {name: 'Kn Wels', from: 0, to: 500},
      {name: 'Kn Wien', from: 0, to: 10_000},
    ],
  },
  {code: 'A02', intersections: [{name: 'Kn Graz', from: 25, to: 300}]},
  {code: 'A03', intersections: []},
];

const kilometer = z.string()
  .refine(value => value.trim().length > 0)
  .transform(Number)
  .refine(Number.isSafeInteger)
  .optional();

export const highwayInputSchema = z.object({
  route: z.string().optional(),
  fromIntersection: z.string().optional(),
  fromKilometer: z.string().optional(),
  toIntersection: z.string().optional(),
  toKilometer: z.string().optional(),
});

export const highwaySchema = highwayInputSchema.extend({
  fromKilometer: kilometer,
  toKilometer: kilometer,
});

export class HighwayTrial {
  // A repaired URL can run the same checks again.
  readonly notes = new Set<string>();
}

function currentTrial(): HighwayTrial | undefined {
  const info: unknown = inject(Router).currentNavigation()?.extras.info;
  return info instanceof HighwayTrial ? info : undefined;
}

async function findHighway(code: string) {
  return highways.find(highway => highway.code === code);
}

function checkIntersection(value: string | undefined, highway: Highway | undefined, end: string) {
  if (value === undefined) return pass();
  const intersection = highway?.intersections.find(item => item.name === value);
  if (intersection) return pass(intersection);

  currentTrial()?.notes.add(highway
    ? `${end} intersection “${value}” was removed because it is outside ${highway.code}.`
    : `${end} intersection “${value}” was removed because the URL has no highway.`);
  return repair(null);
}

function checkKilometer(value: number | undefined, intersection: Intersection | undefined, end: string) {
  if (value === undefined) return pass();
  if (intersection && value >= intersection.from && value <= intersection.to) return pass(value);

  currentTrial()?.notes.add(intersection
    ? `${end} kilometer ${value} was removed. ${intersection.name} accepts ${intersection.from}–${intersection.to} km.`
    : `${end} kilometer ${value} was removed because it needs an intersection.`);
  return repair(null);
}

const {group} = checksFor(highwaySchema);

export const highwayGuard = queryParamGuard(highwaySchema, {
  checks: group('serial')
    .field('route', async code => {
      if (code === undefined) return pass();
      const trial = currentTrial();
      const highway = await findHighway(code);
      if (highway) return pass(highway);

      trial?.notes.add(`“${code}” is not a highway in the lookup data. Try A01, A02, or A03.`);
      return reject();
    })
    .group('parallel')
      .group('serial')
        .field('fromIntersection', (value, {route}) => checkIntersection(value, route, 'Start'))
        .field('fromKilometer', (value, {fromIntersection}) => checkKilometer(value, fromIntersection, 'Start'))
      .endGroup()
      .group('serial')
        .field('toIntersection', (value, {route}) => checkIntersection(value, route, 'End'))
        .field('toKilometer', (value, {toIntersection}) => checkKilometer(value, toIntersection, 'End'))
      .endGroup()
    .endGroup()
    .check(['fromKilometer', 'toKilometer'], ({fromKilometer, toKilometer}) => {
      if (fromKilometer === undefined || toKilometer === undefined || fromKilometer <= toKilometer) {
        return pass({fromKilometer, toKilometer});
      }

      currentTrial()?.notes.add('Both kilometers were removed because the start was greater than the end.');
      return repair({fromKilometer: null, toKilometer: null});
    }),
});
