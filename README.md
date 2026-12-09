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

## Development

- `npm run build` creates the production build in `dist/`.
- `npm test -- --watch=false` runs the unit tests once.

## License

[MIT](LICENSE)
