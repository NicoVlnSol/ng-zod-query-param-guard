import * as z from 'zod';

export type RawQueryParam = string | readonly string[];
export type QueryParamShape = Record<string, z.ZodType>;
