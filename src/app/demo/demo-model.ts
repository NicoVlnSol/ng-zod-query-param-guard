import * as z from 'zod';

/** Row returned by the demo resolver after applying the query filters. */
export interface Employee {
  /** Full name searched by the case-insensitive name filter. */
  name: string;
  /** Age in years, matched exactly by the age filter. */
  age: number;
  /** Department matched by the selected filter value. */
  department: Department;
}

/** Department labels used in the URL and in the demo's select control. */
export enum Department {
  FRONT_DESK = 'Front Desk',
  BACKOFFICE = 'Backoffice',
  CEO = 'CEO',
}

/** Values for the department select, in the order declared by the enum. */
export const DepartmentValues = Object.values(Department);

/**
 * Query contract shared by the demo guard, resolver, and component inputs.
 * The name and age may be omitted. The route guard supplies a fallback for the
 * required department.
 */
export const DemoPageQueryParamSchema = z.object({
  nameQuery: z.string().optional(),
  // Reject blank text before Number can coerce it to zero.
  ageQuery: z.string().refine(value => value.trim().length > 0).transform(Number).refine(Number.isSafeInteger).optional(),
  // Accept a raw string from the router and expose a validated Department.
  departmentQuery: z.string().pipe(z.enum(Department))
});

/**
 * Converts a bound age through the demo schema so it agrees with the resolver.
 *
 * @param value The URL string, or `undefined` when the filter is absent.
 * @returns A safe integer or `undefined` to leave the number input blank.
 * @throws {ZodError} If a supplied value fails the age schema.
 */
export const ageQueryAttribute = (value?: string) => DemoPageQueryParamSchema.shape.ageQuery.parse(value);
/**
 * Checks a bound department against the same enum used by the guard and resolver.
 *
 * @param value The raw department string delivered by the router after the guard runs.
 * @returns The matching department enum value.
 * @throws {ZodError} If the value is missing or outside the enum.
 */
export const departmentQueryAttribute = (value?: string) => DemoPageQueryParamSchema.shape.departmentQuery.parse(value);
