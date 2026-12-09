import {Component, Input} from '@angular/core';
import {ReactiveFormsModule} from '@angular/forms';
import {DemoPageQueryParamSchema, DepartmentValues, Employee} from '../demo-model';
import {injectQueryParamFormGroup} from '../../query-param-guard/reactive-forms';

@Component({
  selector: 'app-reactive-forms-demo',
  templateUrl: './reactive-forms-demo.html',
  styleUrls: ['./reactive-forms-demo.css'],
  imports: [ReactiveFormsModule]
})
export class ReactiveFormsDemo {
  /** Filtered rows bound from the route resolver's `data` entry. */
  @Input({ required: true })
  public data: Employee[] = [];

  protected form = injectQueryParamFormGroup(
    DemoPageQueryParamSchema,
    { emptyValues: { nameQuery: '', ageQuery: null }, debounceMs: 300 });

  protected Departments = DepartmentValues;
}
