import * as z from 'zod';
import {ActivatedRouteSnapshot} from '@angular/router';

/**
 * Reads typed query data from an Angular route snapshot. Use this in a resolver before
 * loading page data, with the same synchronous schema as the route's query guard.
 *
 * @typeParam Schema The Zod schema that defines the parsed output.
 * @param schema The schema that validates and converts the raw URL values.
 * @param route The pending route snapshot supplied to the resolver.
 * @returns The schema's output, including transforms and defaults.
 * @throws {ZodError} If the query fails validation.
 *
 * @example
 * ```ts
 * const filters = parseQueryParams(listQuerySchema, route);
 * ```
 */
export function parseQueryParams<Schema extends z.ZodType>(
  schema: Schema,
  route: ActivatedRouteSnapshot
): z.output<Schema> {
  // Pass the full query so object refinements can inspect related fields together.
  return schema.parse(route.queryParams);
}
