# Ng Zod Query Param Guard

Use one Zod schema to validate Angular query parameters, read typed filters in a resolver, and sync form edits with the URL.

## Try the demos

```bash
npm ci
npm start
```

- [FormsModule demo](http://localhost:4200/demo/forms)
- [Reactive Forms demo](http://localhost:4200/demo/reactive-forms)
- [Signal Forms demo](http://localhost:4200/demo/signal-forms)
- [Highway demo (advanced)](http://localhost:4200/demo/highway)

The guard repairs `/demo/forms?ageQuery=oops` by removing the invalid age and adding `departmentQuery=Backoffice`. [Try the invalid URL](http://localhost:4200/demo/forms?ageQuery=oops) · [Open the docs page](http://localhost:4200/docs)

## On this page

- [Define a schema](#define-a-schema)
- [Configure the route](#configure-the-route)
- [Read filters in a resolver](#read-filters-in-a-resolver)
- [Bind the filters](#bind-the-filters)
  - [FormsModule](#formsmodule)
  - [Reactive Forms](#reactive-forms)
  - [Signal Forms](#signal-forms)
  - [Options for Reactive Forms and Signal Forms](#options-for-reactive-forms-and-signal-forms)
- [URL behavior](#url-behavior)
- [Advanced topics](#advanced-topics)
  - [Custom query checks](#custom-query-checks)
  - [Highway demo with Signal Forms](#highway-demo-with-signal-forms)

## Define a schema

Name each field after its URL key. The demo keeps name and age optional and requires a department. The age field converts URL text to a number. [Demo schema](src/app/demo/demo-model.ts)

```ts
import * as z from 'zod';

export enum Department {
  FRONT_DESK = 'Front Desk',
  BACKOFFICE = 'Backoffice',
  CEO = 'CEO',
}

export const DepartmentValues = Object.values(Department);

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

Pass the schema to the guard and supply raw URL values for fallbacks. Set `runGuardsAndResolvers` so query changes on the same page rerun validation and refresh the results. [Demo routes](src/app/demo/demo-routes.ts)

```ts
import { Routes } from '@angular/router';
import { queryParamGuard } from './query-param-guard';
import { FiltersPage } from './demo/filters-page';
import { DemoDataResolver } from './demo/demo-data-resolver';
import { DemoPageQueryParamSchema, Department } from './demo/demo-model';

export const routes: Routes = [{
  path: 'demo',
  component: FiltersPage,
  canActivate: [queryParamGuard(DemoPageQueryParamSchema, {
    fallbacks: { departmentQuery: Department.BACKOFFICE },
  })],
  runGuardsAndResolvers: 'paramsOrQueryParamsChange',
  resolve: { data: DemoDataResolver },
}];
```

Use `provideRouter(routes, withComponentInputBinding())` to deliver the resolver’s `data` to the page. Angular also uses it to populate the named query inputs in the FormsModule example. [App config](src/app/app.config.ts)

## Read filters in a resolver

Pass the route snapshot and the same schema to `parseQueryParams`. The parser returns the schema’s output, so the resolver can compare ages as numbers and departments as enum values. [Demo resolver](src/app/demo/demo-data-resolver.ts)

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

## Bind the filters

Use the component and template from one of the following sections with the shared setup above. Save them as `filters-page.ts` and `filters-page.html` in `src/app/demo`. Read `data()` in the template to display the rows from the resolver.

### FormsModule

Use the query keys as component input names and bind them with `ngModel`. The input transforms parse URL values. Change handlers pass patches to `injectQueryParamModelUpdater`. [FormsModule demo source](src/app/demo/forms/forms-demo.ts)

```ts
import { Component, input } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { injectQueryParamModelUpdater } from '../query-param-guard/forms';
import { InputsFromSchema } from '../utils/type-utils';
import {
  DemoPageQueryParamSchema, Department, DepartmentValues, type Employee,
} from './demo-model';

@Component({
  selector: 'app-filters-page',
  imports: [FormsModule],
  templateUrl: './filters-page.html',
})
export class FiltersPage implements InputsFromSchema<typeof DemoPageQueryParamSchema> {
  readonly nameQuery = input.required<string | undefined>();

  readonly ageQuery = input.required<number | undefined, string | undefined>({
    transform: value => DemoPageQueryParamSchema.shape.ageQuery.parse(value),
  });

  readonly departmentQuery = input.required<Department, string>({
    transform: value => DemoPageQueryParamSchema.shape.departmentQuery.parse(value),
  });

  readonly data = input.required<Employee[]>();
  protected readonly departments = DepartmentValues;

  private readonly updateQueryParams = injectQueryParamModelUpdater(
    DemoPageQueryParamSchema,
    { debounceMs: 300 },
  );

  protected applyNameQuery(name: string) {
    return this.updateQueryParams({ nameQuery: name || null }, { replaceUrl: true });
  }

  protected applyAgeQuery(age: number | null) {
    return this.updateQueryParams(
      { ageQuery: age == null ? null : String(age) },
      { replaceUrl: true },
    );
  }

  protected applyDepartmentQuery(departmentQuery: Department) {
    return this.updateQueryParams({ departmentQuery }, { debounceMs: 0 });
  }
}
```

```html
<label>
  Name
  <input type="text" [ngModel]="nameQuery()" (ngModelChange)="applyNameQuery($event)">
</label>

<label>
  Age
  <input type="number" [ngModel]="ageQuery()" (ngModelChange)="applyAgeQuery($event)">
</label>

<label>
  Department
  <select [ngModel]="departmentQuery()" (ngModelChange)="applyDepartmentQuery($event)">
    @for (department of departments; track department) {
      <option [ngValue]="department">{{ department }}</option>
    }
  </select>
</label>
```

| Patch value | Effect |
| --- | --- |
| A value | Sets the query key. Pass a URL value, such as a string for age. |
| `null` | Removes the key. The guard may fill a fallback for a required field. |
| `undefined` or an omitted key | Leaves the key alone. |

Each call can override the updater’s default `debounceMs`. The department handler passes `0` to send the selection and any queued edits immediately. The name and age handlers pass `replaceUrl: true` to replace the current history entry when they write.

### Reactive Forms

`injectQueryParamFormGroup` creates a typed `FormGroup` with one control per schema key. Bind the group with `[formGroup]` and the controls with `formControlName`. [Reactive Forms demo source](src/app/demo/reactive-forms/reactive-forms-demo.ts)

```ts
import { Component, input } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { injectQueryParamFormGroup } from '../query-param-guard/reactive-forms';
import { DemoPageQueryParamSchema, DepartmentValues, type Employee } from './demo-model';

@Component({
  selector: 'app-filters-page',
  imports: [ReactiveFormsModule],
  templateUrl: './filters-page.html',
})
export class FiltersPage {
  readonly data = input.required<Employee[]>();
  protected readonly departments = DepartmentValues;

  protected readonly filtersForm = injectQueryParamFormGroup(DemoPageQueryParamSchema, {
    emptyValues: { nameQuery: '', ageQuery: null },
    debounceMs: 300,
    replaceUrl: true,
  });
}
```

```html
<form [formGroup]="filtersForm">
  <label>
    Name
    <input type="text" formControlName="nameQuery">
  </label>

  <label>
    Age
    <input type="number" formControlName="ageQuery">
  </label>

  <label>
    Department
    <select formControlName="departmentQuery">
      @for (department of departments; track department) {
        <option [value]="department">{{ department }}</option>
      }
    </select>
  </label>
</form>
```

### Signal Forms

`injectQueryParamFormModel` returns a writable signal. Pass it to `form()` and bind its fields with `[formField]`. [Signal Forms demo source](src/app/demo/signal-forms/signal-forms-demo.ts)

```ts
import { Component, input } from '@angular/core';
import { FormField, form } from '@angular/forms/signals';
import { injectQueryParamFormModel } from '../query-param-guard/signal-forms';
import { DemoPageQueryParamSchema, DepartmentValues, type Employee } from './demo-model';

@Component({
  selector: 'app-filters-page',
  imports: [FormField],
  templateUrl: './filters-page.html',
})
export class FiltersPage {
  readonly data = input.required<Employee[]>();
  protected readonly departments = DepartmentValues;

  private readonly filters = injectQueryParamFormModel(DemoPageQueryParamSchema, {
    emptyValues: { nameQuery: '', ageQuery: null },
    debounceMs: 300,
    replaceUrl: true,
  });

  protected readonly filtersForm = form(this.filters);
}
```

```html
<label>
  Name
  <input type="text" [formField]="filtersForm.nameQuery">
</label>

<label>
  Age
  <input type="number" [formField]="filtersForm.ageQuery">
</label>

<label>
  Department
  <select [formField]="filtersForm.departmentQuery">
    @for (department of departments; track department) {
      <option [value]="department">{{ department }}</option>
    }
  </select>
</label>
```

### Options for Reactive Forms and Signal Forms

Both helpers read the URL when the component opens and refresh the form after navigation. They validate the merged query before writing it and keep invalid edits in the form.

| Option | Effect |
| --- | --- |
| `emptyValues` | Fills missing optional fields with the selected values, such as `''` for name and `null` for age. Clearing a control to its configured value removes the query key. |
| `debounceMs` | Sets how long to wait after the latest edit. The default is `0`. |
| `replaceUrl` | Set to `true` to replace the current browser history entry on each write. The default is `false`. |

## URL behavior

| Field | Behavior |
| --- | --- |
| Optional | The guard drops an invalid value when the field accepts omission and has no configured fallback. |
| Required | A missing or invalid value needs a fallback that passes the full schema. If repair fails, the guard cancels navigation. |
| Repeated | A URL with `?tag=one` opens with a string. `?tag=one&tag=two` opens with an array. If both are valid for your route, accept both shapes in the field schema and normalize the result to an array. |

Back and Forward discard edits that are still waiting to be written.

## Advanced topics

### Custom query checks

Use custom checks for rules that need a lookup or several parsed values. Build a plan with `checksFor(schema)` and pass it as the `checks` option to `queryParamGuard`. The guard runs the plan after Zod accepts the query.

| API | Use it to |
| --- | --- |
| `group('serial')` | Run checks in order. Later checks can read earlier `pass()` results from the `previous` argument. A repair or rejection stops the group. |
| `group('parallel')` | Run independent branches with the same results available before the group. A rejection takes priority, and repairs to different keys can share one redirect. |
| `.field(key, check)` | Read one parsed value. The callback can publish a result under that key or repair it. |
| `.check(keys, check)` | Read an object with the selected parsed values. Use `pass({...})` to publish results or `repair({...})` to change the declared keys. |

Nest groups with `.group(...)` and close each child with `.endGroup()`. Put checks that depend on each other in a serial group. A callback can return a result directly, in a promise, or in an Observable. Its third argument is the full parsed query.

- `pass(value)` continues and publishes a value for later checks. Use `pass()` when you have no data to share.
- `reject()` cancels navigation and keeps the active URL.
- `repair(...)` proposes a raw URL value for one field or a patch for several fields. Use `null` to remove a key. The guard validates the repaired query before redirecting.

The highway guard publishes the highway record to both endpoint branches. Each branch checks its intersection before using it to check the kilometer. The last check compares the two kilometers. This excerpt uses the demo’s lookup functions. Add `highwayGuard` to the route’s `canActivate`. [Highway guard source](src/app/demo/highway/highway-query.ts)

```ts
import * as z from 'zod';
import { checksFor, pass, queryParamGuard, reject, repair } from '../../query-param-guard';

const text = z.string().optional();
export const highwayInputSchema = z.object({
  route: text,
  fromIntersection: text,
  fromKilometer: text,
  toIntersection: text,
  toKilometer: text,
});

const kilometer = z.string()
  .refine(value => value.trim().length > 0)
  .transform(Number)
  .refine(Number.isSafeInteger)
  .optional();

export const highwaySchema = highwayInputSchema.extend({
  fromKilometer: kilometer,
  toKilometer: kilometer,
});

const { group } = checksFor(highwaySchema);

export const highwayGuard = queryParamGuard(highwaySchema, {
  checks: group('serial')
    .field('route', async code => {
      if (code === undefined) return pass();
      const highway = await findHighway(code);
      return highway ? pass(highway) : reject();
    })
    .group('parallel')
      .group('serial')
        .field('fromIntersection', (value, { route }) => checkIntersection(value, route, 'Start'))
        .field('fromKilometer', (value, { fromIntersection }) => checkKilometer(value, fromIntersection, 'Start'))
      .endGroup()
      .group('serial')
        .field('toIntersection', (value, { route }) => checkIntersection(value, route, 'End'))
        .field('toKilometer', (value, { toIntersection }) => checkKilometer(value, toIntersection, 'End'))
      .endGroup()
    .endGroup()
    .check(['fromKilometer', 'toKilometer'], ({ fromKilometer, toKilometer }) => {
      if (fromKilometer === undefined || toKilometer === undefined || fromKilometer <= toKilometer) {
        return pass({ fromKilometer, toKilometer });
      }
      return repair({ fromKilometer: null, toKilometer: null });
    }),
});
```

### Highway demo with Signal Forms

Pick a preset or enter your own values, then select **Run guard** to compare the requested and active URLs. Try **Unknown highway** to see a rejection or **Reversed range** to see the guard remove both kilometers. [Open the highway demo](http://localhost:4200/demo/highway)

Use `injectQueryParamFormModel` with `highwayInputSchema` to read the active URL as text. Set missing fields to `''` through `emptyValues` so Signal Forms can bind them. Copy those values into a local draft and pass the draft to `form()`.

The helper normally validates edits before writing them to the URL. The draft keeps text like `12.5` until submission so the guard can handle it. Refresh the draft after external navigation and keep the submitted text visible during a trial. [Highway component](src/app/demo/highway/highway-demo.ts)

```ts
import { Component, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormField, form } from '@angular/forms/signals';
import { ActivatedRoute, NavigationEnd, Router } from '@angular/router';
import { injectQueryParamFormModel } from '../../query-param-guard/signal-forms';
import { highwayInputSchema } from './highway-query';

@Component({
  selector: 'app-highway-demo',
  imports: [FormField],
  templateUrl: './highway-demo.html',
})
export class HighwayDemo {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly urlFilters = injectQueryParamFormModel(highwayInputSchema, {
    emptyValues: {
      route: '', fromIntersection: '', fromKilometer: '',
      toIntersection: '', toKilometer: '',
    },
  });

  private readonly draft = signal({ ...this.urlFilters() });
  protected readonly highwayForm = form(this.draft);
  protected readonly pending = signal(false);

  constructor() {
    this.router.events.pipe(takeUntilDestroyed()).subscribe(event => {
      if (event instanceof NavigationEnd && !this.pending()) {
        this.draft.set({ ...this.urlFilters() });
      }
    });
  }

  protected async run(event: Event) {
    event.preventDefault();
    if (this.pending()) return;

    const queryParams = Object.fromEntries(
      Object.entries(this.draft()).map(([key, value]) => [key, value === '' ? null : value]),
    );
    const target = this.router.createUrlTree([], {
      relativeTo: this.route,
      queryParams,
      queryParamsHandling: 'merge',
      preserveFragment: true,
    });

    this.pending.set(true);
    try {
      await this.router.navigateByUrl(target, { onSameUrlNavigation: 'reload' });
    } finally {
      this.pending.set(false);
    }
  }
}
```

```html
<form (submit)="run($event)">
  <label>Highway <input type="text" [formField]="highwayForm.route"></label>
  <label>Start intersection <input type="text" [formField]="highwayForm.fromIntersection"></label>
  <label>Start kilometer <input type="text" [formField]="highwayForm.fromKilometer"></label>
  <label>End intersection <input type="text" [formField]="highwayForm.toIntersection"></label>
  <label>End kilometer <input type="text" [formField]="highwayForm.toKilometer"></label>
  <button type="submit" [disabled]="pending()">Run guard</button>
</form>
```

A blank field becomes `null` in the URL patch, which removes that key. The demo pairs `onSameUrlNavigation: 'reload'` with `runGuardsAndResolvers: 'always'` so **Run guard** also works when the requested URL is already active. [Advanced topics on the docs page](http://localhost:4200/docs#advanced-topics)

## Development

- `npm run build` creates the production build in `dist/`.
- `npm test -- --watch=false` runs the unit tests once.

## License

[MIT](LICENSE)
