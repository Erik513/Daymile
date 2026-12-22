/** The documents of this browser (see data/documents.mjs). */
import { documents } from '../../../../data/documents.mjs';

const stored = documents(globalThis.localStorage);
export const plannerDocument = stored.planner;
export const householdDocuments = stored.household;
export const tripsDocument = stored.trips;
