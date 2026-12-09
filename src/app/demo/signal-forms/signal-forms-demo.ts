import {Component, input} from '@angular/core';
import {DemoPageQueryParamSchema, DepartmentValues, Employee} from '../demo-model';
import {injectQueryParamFormModel} from '../../query-param-guard/signal-forms';
import {form, FormField} from '@angular/forms/signals';
import {FormsModule} from '@angular/forms';

@Component({
  selector: 'app-signal-forms-demo',
  templateUrl: './signal-forms-demo.html',
  styleUrls: ['./signal-forms-demo.css'],
  imports: [
    FormField,
    FormsModule
  ]
})
export class SignalFormsDemo {
  /** Filtered rows bound from the route resolver's `data` entry. */
  public readonly data = input.required<Employee[]>();

  private readonly filters = injectQueryParamFormModel(
    DemoPageQueryParamSchema,
    { emptyValues: { nameQuery: '', ageQuery: null }, debounceMs: 300 });
  protected readonly filtersForm = form(this.filters);

  protected readonly Departments = DepartmentValues;
}
