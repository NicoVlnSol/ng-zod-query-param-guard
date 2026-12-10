import type {CanActivateFn} from '@angular/router';
import type * as z from 'zod';
import {createQuerySchemaValidator} from './_internal/query-schema-validation';
import type {QueryParamShape, RawQueryParam} from './_internal/types';

/**
 * Configures how the guard repairs query values that fail their field schema.
 *
 * @typeParam Shape The fields declared by the route's Zod object.
 */
export interface QueryParamGuardOptions<Shape extends QueryParamShape> {
  /**
   * Replacement URL values for missing or invalid fields. Supply the value before any Zod
   * transform, such as `'1'` for a field that parses to the number `1`. Each replacement must
   * produce a query that passes the complete schema.
   */
  fallbacks?: Partial<Record<keyof Shape & string, RawQueryParam>>;
}

/**
 * Creates a route guard that checks query parameters against a synchronous Zod object.
 *
 * A valid query proceeds with its original URL values. If it fails, the guard tries configured
 * fallbacks and drops invalid fields whose schemas accept `undefined`. A successful repair
 * redirects to the same route with the repaired query. The guard keeps the path, fragment,
 * and query keys outside the schema when constructing that redirect.
 *
 * Use `runGuardsAndResolvers: 'paramsOrQueryParamsChange'` on routes that should validate
 * changes to the query while the page is already open.
 *
 * @typeParam Shape The fields the guard can repair.
 * @param schema The schema for the full query. Share it with the page's resolver to keep
 * validation and parsing in sync.
 * @param options Route-specific replacements to try when a field fails validation.
 * @returns A `canActivate` guard that allows valid queries, redirects after a valid repair,
 * or cancels navigation when repair fails.
 *
 * @example
 * ```ts
 * canActivate: [queryParamGuard(listQuerySchema, { fallbacks: { page: '1' } })],
 * runGuardsAndResolvers: 'paramsOrQueryParamsChange',
 * ```
 */
export const queryParamGuard = <Shape extends QueryParamShape>(schema: z.ZodObject<Shape>, options?: QueryParamGuardOptions<Shape>) => {
  const validate = createQuerySchemaValidator(schema, options?.fallbacks);

  return ((route, state) => {
    const result = validate(route, state);
    return result.success ? true : result.decision;
  }) satisfies CanActivateFn;
}


