import {Routes} from '@angular/router';
import {FormsDemo} from './forms/forms-demo';
import {DemoDataResolver} from './demo-data-resolver';
import {DemoComponent} from './demo';
import {queryParamGuard} from '../query-param-guard';
import {DemoPageQueryParamSchema, Department} from "./demo-model";
import {SignalFormsDemo} from './signal-forms/signal-forms-demo';
import {ReactiveFormsDemo} from './reactive-forms/reactive-forms-demo';

export const demoRoutes: Routes = [
  {
    path: '',
    component: DemoComponent,
    children: [
      {
        path: 'forms',
        component: FormsDemo,
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        resolve: {
          data: DemoDataResolver
        },
        canActivate: [queryParamGuard(DemoPageQueryParamSchema, {fallbacks: {departmentQuery: Department.BACKOFFICE}})]
      },
      {
        path: 'signal-forms',
        component: SignalFormsDemo,
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        resolve: {
          data: DemoDataResolver
        },
        canActivate: [queryParamGuard(DemoPageQueryParamSchema, {fallbacks: {departmentQuery: Department.BACKOFFICE}})]
      },
      {
        path: 'reactive-forms',
        component: ReactiveFormsDemo,
        runGuardsAndResolvers: 'paramsOrQueryParamsChange',
        resolve: {
          data: DemoDataResolver
        },
        canActivate: [queryParamGuard(DemoPageQueryParamSchema, { fallbacks: {departmentQuery: Department.BACKOFFICE}})]
      },
      {
        path: 'highway',
        loadChildren: () => import('./highway/highway-demo').then(module => module.highwayRoutes),
      },

      {
        path: '**',
        redirectTo: 'forms'
      }
    ]
  }
]
