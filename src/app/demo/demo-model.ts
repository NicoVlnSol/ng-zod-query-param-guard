import * as z from 'zod';

export interface Employee {
  name: string;
  age: number;
  department: Department;
}

export enum Department {
  FRONT_DESK = 'Front Desk',
  BACKOFFICE = 'Backoffice',
  CEO = 'CEO',
}

export const DepartmentValues = Object.values(Department);

export const DemoPageQueryParamSchema = z.object({
  nameQuery: z.string().optional(),
  ageQuery: z.string().refine(value => value.trim().length > 0).transform(Number).refine(Number.isSafeInteger).optional(),
  departmentQuery: z.string().pipe(z.enum(Department))
});

export const ageQueryAttribute = (value?: string) => DemoPageQueryParamSchema.shape.ageQuery.parse(value);
export const departmentQueryAttribute = (value?: string) => DemoPageQueryParamSchema.shape.departmentQuery.parse(value);
