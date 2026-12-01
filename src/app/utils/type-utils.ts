import * as z from 'zod';
import {InputSignalWithTransform} from '@angular/core';

/**
 * Describes the component inputs that match a route query schema. Each field name becomes
 * a required class property. The signal accepts the schema's input type and exposes its
 * output type, so an optional URL field can still have an input whose value is `undefined`.
 * Angular takes the binding names from the component's input declarations.
 *
 * @typeParam Schema The Zod object shared by the route and component.
 *
 * @example
 * ```ts
 * const searchQuerySchema = z.object({ search: z.string().optional() });
 *
 * class ListPage implements InputsFromSchema<typeof searchQuerySchema> {
 *   readonly search = input<string>();
 * }
 * ```
 */
export type InputsFromSchema<Schema extends z.ZodObject> = {
  readonly [Key in keyof Schema['shape'] & string as `${Key}`]-?:
  InputSignalWithTransform<
    z.output<Schema['shape'][Key]>,
    z.input<Schema['shape'][Key]>
  >;
};

/**
 * Adds `undefined` to an input value type so a route can leave a filter unset.
 *
 * @typeParam T The type of a present value.
 */
export type o<T> = T | undefined;
