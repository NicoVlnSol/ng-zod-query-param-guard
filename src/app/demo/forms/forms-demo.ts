import {Component, input} from '@angular/core';
import {
  ageQueryAttribute,
  DemoPageQueryParamSchema,
  Department,
  departmentQueryAttribute,
  DepartmentValues,
  Employee
} from '../demo-model';
import {injectQueryParamModelUpdater} from '../../query-param-guard/forms';
import {InputsFromSchema, o} from '../../utils/type-utils';
import {FormsModule} from '@angular/forms';

/**
 * Shows the employee table with filters bound to the route's query parameters.
 * The resolver supplies the rows after the router applies a filter change.
 */
@Component({
  selector: 'app-demo-forms',
  templateUrl: './forms-demo.html',
  styleUrls: ['./forms-demo.css'],
  imports: [FormsModule]
})
export class FormsDemo implements InputsFromSchema<typeof DemoPageQueryParamSchema> {

  /** Name search text, or `undefined` when the URL has no name filter. */
  public readonly nameQuery = input.required<o<string>>();
  /** Parsed age, or `undefined` when the number input should be blank. */
  public readonly ageQuery = input.required<o<number>, o<string>>({transform: ageQueryAttribute});
  /** Department selected by the URL or supplied by the guard's fallback. */
  public readonly departmentQuery = input.required<Department, string>({transform: departmentQueryAttribute});

  /** Filtered rows bound from the route resolver's `data` entry. */
  public readonly data = input.required<Employee[]>();

  // Text and number edits share a debounce so the resolver runs after the user pauses.
  private readonly updateQueryParams = injectQueryParamModelUpdater(DemoPageQueryParamSchema, {debounceMs: 300});


  /**
   * Queues the name filter from the text input.
   *
   * @param nameQuery Text entered in the control. Empty text clears the filter.
   * @returns The result of the navigation that applies the edit.
   */
  protected async applyNameQuery(nameQuery: string | null | undefined) {
    // Send null so clearing the input also overwrites any text still queued in the batch.
    return await this.updateQueryParams({ nameQuery: nameQuery || null});
  }

  /**
   * Queues the age filter from the number input.
   *
   * @param ageQuery Numeric value from the control, or an absent value when cleared.
   * @returns The result of the navigation that applies the edit.
   */
  protected async applyAgeQuery(ageQuery: number | null | undefined) {
    // Stringify zero like any other age and reserve null for a cleared filter.
    return await this.updateQueryParams({ ageQuery: ageQuery == null ? null : String(ageQuery)});
  }

  /**
   * Applies a department selection together with any pending filter edits.
   *
   * @param departmentQuery The enum value selected in the department control.
   * @returns The result of the navigation that applies the selection.
   */
  protected async applyDepartmentQuery(departmentQuery: Department) {
    // The select commits on change, so flush the batch without waiting for a typing pause.
    return await this.updateQueryParams({departmentQuery}, {debounceMs: 0});
  }

  protected readonly Departments = DepartmentValues;
}
