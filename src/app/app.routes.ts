import {Routes} from '@angular/router';
import {DemoComponent} from './demo/demo';
import {DocsComponent} from './docs/docs';
import {DemoDataResolver} from './demo/demo-data-resolver';
import {queryParamGuard} from './query-param-guard/guard';
import {DemoPageQueryParamSchema, Department} from './demo/demo-model';

export const routes: Routes = [
  {
    path: 'docs',
    component: DocsComponent
  },
  {
    path: 'demo',
    component: DemoComponent,
    runGuardsAndResolvers: 'paramsOrQueryParamsChange',
    canActivate: [queryParamGuard(DemoPageQueryParamSchema, {fallbacks: {departmentQuery: Department.BACKOFFICE}})],
    resolve: {
      data: DemoDataResolver
    }
  },
  {
    path: '**',
    redirectTo: 'docs'
  }
];
