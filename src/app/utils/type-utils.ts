import * as z from 'zod';
import {InputSignalWithTransform} from '@angular/core';

export type InputsFromSchema<Schema extends z.ZodObject> = {
  readonly [Key in keyof Schema['shape'] & string as `${Key}`]-?:
  InputSignalWithTransform<
    z.output<Schema['shape'][Key]>,
    z.input<Schema['shape'][Key]>
  >;
};

export type o<T> = T | undefined;
