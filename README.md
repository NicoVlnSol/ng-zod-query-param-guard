# Ng Zod Query Param Guard

Use one Zod schema to validate the URL, read typed filters in a resolver, and bind them to Angular signal inputs.

## Try the demo

```bash
npm ci
npm start
```

The guard removes the invalid age from `/demo?ageQuery=oops` and fills in the default department. The repaired URL is `/demo?departmentQuery=Backoffice`. [Try the invalid URL](http://localhost:4200/demo?ageQuery=oops) · [Open the docs page](http://localhost:4200/docs)

## On this page

- [Define a schema](#define-a-schema)
- [Configure the route](#configure-the-route)
- [Read filters in a resolver](#read-filters-in-a-resolver)
- [Bind signal inputs](#bind-signal-inputs)
- [Update the URL](#update-the-url)
- [URL behavior](#url-behavior)

## Define a schema

Name each field after its URL key. The demo keeps name and age optional and requires a department. The age field converts URL text to a number. [`demo-model.ts`](src/app/demo/demo-model.ts)

```ts
import * as z from 'zod';

export enum Department {
  FRONT_DESK = 'Front Desk',
  BACKOFFICE = 'Backoffice',
  CEO = 'CEO',
}

export interface Employee {
  name: string;
  age: number;
  department: Department;
}

export const DemoPageQueryParamSchema = z.object({
  nameQuery: z.string().optional(),
  ageQuery: z.string()
    .refine(value => value.trim().length > 0)
    .transform(Number)
    .refine(Number.isSafeInteger)
    .optional(),
  departmentQuery: z.string().pipe(z.enum(Department)),
});
```

## Configure the route

Pass the schema to the guard and provide a URL value for each field you want to repair with a fallback. Rerun the guard and resolver when the query changes on the same page. [`app.routes.ts`](src/app/app.routes.ts)

```ts
import { Routes } from '@angular/router';
import { queryParamGuard } from './query-param-guard';
import { DemoComponent } from './demo/demo';
import { DemoDataResolver } from './demo/demo-data-resolver';
import { DemoPageQueryParamSchema, Department } from './demo/demo-model';

export const routes: Routes = [{
  path: 'demo',
  component: DemoComponent,
  canActivate: [queryParamGuard(DemoPageQueryParamSchema, {
    fallbacks: { departmentQuery: Department.BACKOFFICE },
  })],
  runGuardsAndResolvers: 'paramsOrQueryParamsChange',
  resolve: { data: DemoDataResolver },
}];
```

In your app config, use `provideRouter(routes, withComponentInputBinding())` to bind query values and resolved data to the component. [`app.config.ts`](src/app/app.config.ts)

## Read filters in a resolver

Pass the route snapshot and the same schema to the parser. The result uses the schema’s output types, so the resolver can compare ages as numbers and departments as enum values. [`demo-data-resolver.ts`](src/app/demo/demo-data-resolver.ts)

```ts
import { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
import { parseQueryParams } from '../query-param-guard';
import { DemoPageQueryParamSchema, Employee } from './demo-model';
import { demoData } from './demo-data';

export const DemoDataResolver: ResolveFn<Employee[]> =
  (route: ActivatedRouteSnapshot) => {
    const filters = parseQueryParams(DemoPageQueryParamSchema, route);
    const name = filters.nameQuery?.toLowerCase();

    return demoData.filter(employee =>
      (!name || employee.name.toLowerCase().includes(name)) &&
      (filters.ageQuery === undefined || employee.age === filters.ageQuery) &&
      employee.department === filters.departmentQuery
    );
  };
```

## Bind signal inputs

Use the query keys as input names. `InputsFromSchema` checks the match at compile time. Use the field schema to convert the router’s string values when a signal needs a different type. [`demo.ts`](src/app/demo/demo.ts)

```ts
import { input } from '@angular/core';
import { InputsFromSchema } from '../utils/type-utils';
import { DemoPageQueryParamSchema, Department, Employee } from './demo-model';

export class DemoComponent implements InputsFromSchema<typeof DemoPageQueryParamSchema> {
  readonly nameQuery = input.required<string | undefined>();

  readonly ageQuery = input.required<number | undefined, string | undefined>({
    transform: value => DemoPageQueryParamSchema.shape.ageQuery.parse(value),
  });

  readonly departmentQuery = input.required<Department, string>({
    transform: value => DemoPageQueryParamSchema.shape.departmentQuery.parse(value),
  });

  readonly data = input.required<Employee[]>();
}
```

## Update the URL

Create the updater in a component field initializer. Pass a patch with the fields that changed and use URL values, such as a string for age. The updater merges the patch into the current URL and the guard checks it. [`demo.ts`](src/app/demo/demo.ts)

```ts
import { injectQueryParamUpdater } from '../query-param-guard';

// Add these members to DemoComponent.
private readonly updateQueryParams = injectQueryParamUpdater(
  DemoPageQueryParamSchema,
  { debounceMs: 300 },
);

protected applyAgeQuery(age: number | null) {
  return this.updateQueryParams(
    { ageQuery: age == null ? null : String(age) },
    { replaceUrl: true },
  );
}

protected applyDepartmentQuery(departmentQuery: Department) {
  return this.updateQueryParams({ departmentQuery }, { debounceMs: 0 });
}
```

Call the handler from the form control, for example `(ngModelChange)="applyAgeQuery($event)"`. [`demo.html`](src/app/demo/demo.html)

| Patch value | Effect |
| --- | --- |
| A value | Sets the field in the URL. |
| `null` | Removes the field. The guard may fill a fallback for a required field. |
| `undefined` or an omitted key | Leaves the field alone. |

The factory’s `debounceMs` applies by default. A call can override it with `0` to send pending edits immediately. Use `replaceUrl: true` for typing so intermediate edits replace the current history entry. Back and Forward discard edits still waiting to run.

## URL behavior

| Field | Behavior |
| --- | --- |
| Optional | The guard drops an invalid value when the field accepts omission and has no configured fallback. |
| Required | A missing or invalid value needs a fallback that passes the full schema. If repair fails, the guard cancels navigation. |
| Repeated | A URL with `?tag=one` opens with a string. `?tag=one&tag=two` opens with an array. If both are valid for your route, accept both shapes in the field schema and normalize the result to an array. |

## Development

- `npm run build` creates the production build in `dist/`.
- `npm test -- --watch=false` runs the unit tests once.

## License

[MIT](LICENSE)
