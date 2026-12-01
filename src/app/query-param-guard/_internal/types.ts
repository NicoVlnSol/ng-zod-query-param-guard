import * as z from 'zod';

/** URL values used by patches and fallbacks before a schema parses them. */
export type RawQueryParam = string | readonly string[];
/** The named field schemas used to type a route's patches and fallbacks. */
export type QueryParamShape = Record<string, z.ZodType>;
