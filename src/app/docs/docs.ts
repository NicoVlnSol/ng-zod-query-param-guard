import { Component, DOCUMENT, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';

interface GuideSection {
  id: string;
  title: string;
  description: string;
  file: string;
  code: string;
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
    description: 'Pass the schema to the guard and provide a URL value for each field you want to repair with a fallback. Rerun the guard and resolver when the query changes on the same page.',
    file: 'app.routes.ts',
    code: `import { Routes } from '@angular/router';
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
  {
    id: 'inputs',
    title: 'Bind signal inputs',
    description: 'Use the query keys as input names. InputsFromSchema checks the match at compile time. Use the field schema to convert the router’s string values when a signal needs a different type.',
    file: 'demo.ts · component inputs',
    code: `import { input } from '@angular/core';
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
}`,
  },
  {
    id: 'updates',
    title: 'Update the URL',
    description: 'Create the updater in a component field initializer. Pass a patch with the fields that changed and use URL values, such as a string for age. The updater merges the patch into the current URL and the guard checks it.',
    file: 'demo.ts · filter handlers',
    code: `import { injectQueryParamUpdater } from '../query-param-guard';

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
}`,
  },
];

@Component({
  selector: 'app-docs',
  templateUrl: './docs.html',
  styleUrls: ['./docs.css'],
  imports: [RouterLink],
})
export class DocsComponent {
  private readonly document = inject(DOCUMENT);

  protected readonly sections = guideSections;
  protected readonly copyFeedback = signal<{ section: GuideSection; copied: boolean } | null>(null);

  protected async copyCode(section: GuideSection): Promise<void> {
    const clipboard = this.document.defaultView?.navigator.clipboard;

    try {
      if (clipboard) {
        await clipboard.writeText(section.code);
        this.copyFeedback.set({ section, copied: true });
        return;
      }
    } catch {
      // Some browser settings block clipboard writes. Leave the sample selectable.
    }

    this.copyFeedback.set({ section, copied: false });
  }
}
