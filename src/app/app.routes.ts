import {Routes} from '@angular/router';
import {DocsComponent} from './docs/docs';
import {demoRoutes} from './demo/demo-routes';

export const routes: Routes = [
  {
    path: 'docs',
    component: DocsComponent
  },
  {
    path: 'demo',
    children: demoRoutes,
  },
  {
    path: '**',
    redirectTo: 'docs'
  }
];
