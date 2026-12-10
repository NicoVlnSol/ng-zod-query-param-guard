import { NgTemplateOutlet } from '@angular/common';
import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface CodeExample {
  id: string;
  title: string;
  file: string;
  code: string;
}

interface GuideSection extends CodeExample {
  description: string;
}

interface FormGuide {
  id: string;
  title: string;
  description: string;
  demoPath: string;
  examples: readonly CodeExample[];
  behavior?: readonly { term: string; description: string }[];
  note: string;
}

const guideSections: readonly GuideSection[] = [
  {
    id: 'schema',
    title: 'Define a schema',
    description: 'Name each field after its URL key. The demo keeps name and age optional and requires a department. The age field converts URL text to a number.',
    file: 'demo-model.ts',
    code: `import * as z from 'zod';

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
});`,
  },
  {
    id: 'route',
    title: 'Configure the route',
    description: 'Use the FiltersPage component from your chosen form example below. Pass the schema to the guard, provide raw URL values for fallbacks, and rerun the guard and resolver when the query changes on the same page.',
    file: 'app.routes.ts',
    code: `import { Routes } from '@angular/router';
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
}];`,
  },
  {
    id: 'resolver',
    title: 'Read filters in a resolver',
    description: 'Pass the route snapshot and the same schema to the parser. The result uses the schema’s output types, so the resolver can compare ages as numbers and departments as enum values.',
    file: 'demo-data-resolver.ts',
    code: `import { ActivatedRouteSnapshot, ResolveFn } from '@angular/router';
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
  };`,
  },
];

const formGuides: readonly FormGuide[] = [
  {
    id: 'forms-module',
    title: 'FormsModule',
    description: 'Use query keys as component input names and bind the controls with ngModel. The input transforms parse URL values, and change handlers send patches through injectQueryParamModelUpdater.',
    demoPath: '/demo/forms',
    examples: [
      {
        id: 'inputs',
        title: 'FormsModule component',
        file: 'filters-page.ts',
        code: `import { Component, input } from '@angular/core';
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
}`,
      },
      {
        id: 'updates',
        title: 'FormsModule template',
        file: 'filters-page.html',
        code: `<label>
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
</label>`,
      },
    ],
    behavior: [
      { term: 'Set a key', description: 'Send the URL value. The age handler converts a number to a string.' },
      { term: 'Remove a key', description: 'Send null. The guard may fill a fallback for a required field.' },
      { term: 'Leave a key alone', description: 'Omit it or send undefined.' },
    ],
    note: 'The department handler uses debounceMs: 0 to flush the selection and any queued edits. The typing handlers use replaceUrl so edits replace the current history entry.',
  },
  {
    id: 'reactive-forms',
    title: 'Reactive Forms',
    description: 'Import ReactiveFormsModule and pass the shared schema to injectQueryParamFormGroup. Bind the returned FormGroup with formGroup and use the schema keys as control names. The helper keeps the controls and the URL in sync.',
    demoPath: '/demo/reactive-forms',
    examples: [
      {
        id: 'reactive-form-group',
        title: 'Reactive Forms component',
        file: 'filters-page.ts',
        code: `import { Component, input } from '@angular/core';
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
}`,
      },
      {
        id: 'reactive-form-template',
        title: 'Reactive Forms template',
        file: 'filters-page.html',
        code: `<form [formGroup]="filtersForm">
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
</form>`,
      },
    ],
    note: 'The group has a control for every schema key. The emptyValues option fills missing name and age values. Clearing either control removes its query key, and edits made during the debounce share one navigation.',
  },
  {
    id: 'signal-forms',
    title: 'Signal Forms',
    description: 'Pass the same schema to injectQueryParamFormModel and give the returned signal to form(). The helper reads the current URL, writes valid edits, and reloads the form when the query changes.',
    demoPath: '/demo/signal-forms',
    examples: [
      {
        id: 'signal-form-model',
        title: 'Signal Forms component',
        file: 'filters-page.ts',
        code: `import { Component, input } from '@angular/core';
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
}`,
      },
      {
        id: 'signal-form-template',
        title: 'Signal Forms template',
        file: 'filters-page.html',
        code: `<label>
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
</label>`,
      },
    ],
    note: 'The emptyValues option gives missing name and age params values the controls can display. Clearing either input removes its query key. The debounce and history settings apply to the whole form.',
  },
];

const highwayExamples = {
  guard: {
    id: 'highway-guard',
    title: 'Highway schema and custom checks',
    file: 'highway-query.ts',
    code: `import * as z from 'zod';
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
});`,
  },
  form: {
    id: 'highway-form-model',
    title: 'Highway Signal Forms component',
    file: 'highway-demo.ts',
    code: `import { Component, inject, signal } from '@angular/core';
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
}`,
  },
  template: {
    id: 'highway-form-template',
    title: 'Highway Signal Forms template',
    file: 'highway-demo.html',
    code: `<form (submit)="run($event)">
  <label>Highway <input type="text" [formField]="highwayForm.route"></label>
  <label>Start intersection <input type="text" [formField]="highwayForm.fromIntersection"></label>
  <label>Start kilometer <input type="text" [formField]="highwayForm.fromKilometer"></label>
  <label>End intersection <input type="text" [formField]="highwayForm.toIntersection"></label>
  <label>End kilometer <input type="text" [formField]="highwayForm.toKilometer"></label>
  <button type="submit" [disabled]="pending()">Run guard</button>
</form>`,
  },
} satisfies Record<string, CodeExample>;

@Component({
  selector: 'app-docs',
  templateUrl: './docs.html',
  styleUrls: ['./docs.css'],
  imports: [NgTemplateOutlet, RouterLink],
})
export class DocsComponent {
  private readonly document = inject(DOCUMENT);

  protected readonly sections = guideSections;
  protected readonly formGuides = formGuides;
  protected readonly highwayExamples = highwayExamples;
  protected readonly copyFeedback = signal<{ example: CodeExample; copied: boolean } | null>(null);

  protected async copyCode(example: CodeExample): Promise<void> {
    const clipboard = this.document.defaultView?.navigator.clipboard;

    try {
      if (clipboard) {
        await clipboard.writeText(example.code);
        this.copyFeedback.set({ example, copied: true });
        return;
      }
    } catch {
      // Some browser settings block clipboard writes. Leave the sample selectable.
    }

    this.copyFeedback.set({ example, copied: false });
  }
}
