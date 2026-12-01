import {ActivatedRouteSnapshot, ResolveFn} from '@angular/router';
import {DemoPageQueryParamSchema, Employee} from './demo-model';
import {parseQueryParams} from '../query-param-guard/parser';
import {demoData} from './demo-data';

/**
 * Resolves the employee rows shown by the demo. Age and department use exact matches.
 * Name uses a case-insensitive substring match.
 *
 * @param route The pending demo route after the query guard has run.
 * @returns Rows that match every supplied filter.
 * @throws {ZodError} If a query value still fails the shared schema.
 */
export const DemoDataResolver: ResolveFn<Employee[]> = (route: ActivatedRouteSnapshot) => {
  // Convert the query once so every row is compared against the same typed filters.
  const queryParams = parseQueryParams(DemoPageQueryParamSchema, route);

  return demoData.filter(employee => {
    // Check age explicitly so zero participates in the filter.
    return (queryParams.ageQuery === undefined || employee.age === queryParams.ageQuery)
      && (!queryParams.nameQuery || employee.name.toLowerCase().includes(queryParams.nameQuery.toLowerCase()))
      && (!queryParams.departmentQuery || employee.department === queryParams.departmentQuery);
  })
}
