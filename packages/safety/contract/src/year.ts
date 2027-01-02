import { z } from 'zod';

const FIRST_YEAR = 2000;
const LAST_YEAR = 2999;

/** A calendar year in Korean time. */
export const recordYearSchema = z.number().int().min(FIRST_YEAR).max(LAST_YEAR);

/** Record list filter for one year: a report by the day it was received, a measure by the day it began. */
export const recordYearFilterSchema = z.coerce.number().int().min(FIRST_YEAR).max(LAST_YEAR);
