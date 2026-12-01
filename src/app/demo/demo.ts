import {Component, input} from '@angular/core';
import {FormsModule} from '@angular/forms';
import {InputsFromSchema, o} from '../utils/type-utils';
import {
  ageQueryAttribute,
  DemoPageQueryParamSchema,
  Department,
  departmentQueryAttribute,
  DepartmentValues,
  Employee
} from './demo-model';
import {injectQueryParamUpdater} from '../query-param-guard';

@Component({
  selector: 'demo',
  templateUrl: './demo.html',
  styleUrls: ['./demo.css'],
  imports: [
    FormsModule
  ]
})
export class DemoComponent implements InputsFromSchema<typeof DemoPageQueryParamSchema> {

  public readonly nameQuery = input.required<o<string>>();
  public readonly ageQuery = input.required<o<number>, o<string>>({transform: ageQueryAttribute});
  public readonly departmentQuery = input.required<Department, string>({transform: departmentQueryAttribute});

  public readonly data = input.required<Employee[]>();

  private readonly updateQueryParams = injectQueryParamUpdater(DemoPageQueryParamSchema, {debounceMs: 300});


  protected async applyNameQuery(nameQuery: string | null | undefined) {
    return await this.updateQueryParams({ nameQuery: nameQuery || null});
  }

  protected async applyAgeQuery(ageQuery: number | null | undefined) {
    return await this.updateQueryParams({ ageQuery: ageQuery == null ? null : String(ageQuery)});
  }

  protected async applyDepartmentQuery(departmentQuery: Department) {
    return await this.updateQueryParams({departmentQuery}, {debounceMs: 0});
  }

  protected readonly Departments = DepartmentValues;
}
