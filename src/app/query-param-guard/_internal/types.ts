import * as z from 'zod';

/** URL values used by patches and fallbacks before a schema parses them. */
export type RawQueryParam = string | readonly string[];
/** A raw URL replacement, or `null` to remove a key. */
export type RepairValue = RawQueryParam | null;
/** Query key replacements before the complete URL is validated. */
export type RepairPatch = Readonly<Record<string, RepairValue>>;
/** The named field schemas used to type a route's patches and fallbacks. */
export type QueryParamShape = Record<string, z.ZodType>;
