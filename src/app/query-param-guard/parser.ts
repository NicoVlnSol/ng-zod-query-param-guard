import * as z from 'zod';
import {ActivatedRouteSnapshot} from '@angular/router';

export function parseQueryParams<Schema extends z.ZodType>(
  schema: Schema,
  route: ActivatedRouteSnapshot
): z.output<Schema> {
  return schema.parse(route.queryParams);
}
