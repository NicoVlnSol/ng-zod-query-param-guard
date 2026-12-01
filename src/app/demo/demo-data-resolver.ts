import {ActivatedRouteSnapshot, ResolveFn} from '@angular/router';
import {DemoPageQueryParamSchema, Employee} from './demo-model';
import {parseQueryParams} from '../query-param-guard/parser';
import {demoData} from './demo-data';

export const DemoDataResolver: ResolveFn<Employee[]> = (route: ActivatedRouteSnapshot) => {
  const queryParams = parseQueryParams(DemoPageQueryParamSchema, route);

  return demoData.filter(employee => {
    return (queryParams.ageQuery === undefined || employee.age === queryParams.ageQuery)
      && (!queryParams.nameQuery || employee.name.toLowerCase().includes(queryParams.nameQuery.toLowerCase()))
      && (!queryParams.departmentQuery || employee.department === queryParams.departmentQuery);
  })
}
