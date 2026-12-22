/** From the filled in form to the fields of the `save` command. */
import { parseDecimal } from '../../core/format.mjs';
import { form } from './parts.mjs';
import { INTERVAL_CADENCES } from './schedule-fields.mjs';

/** Converts the form into the `fields` object expected by the planner `save` command. */
export function readFields(kind) {
  const formData = new FormData(form);
  const fields = Object.fromEntries(formData);
  if (kind === 'routine') {
    const { cadence } = fields;
    const interval = INTERVAL_CADENCES.includes(cadence);
    fields.unit = interval ? cadence : cadence === 'weekdays' ? 'days' : 'months';
    fields.weekdays = cadence === 'weekdays' ? formData.getAll('weekdays').map(Number) : null;
    fields.monthDays = cadence === 'monthdays' ? formData.getAll('monthDays').map(Number) : null;
    fields.monthWeekday = cadence === 'monthweekday' ? { nth: Number(fields.monthNth), weekday: Number(fields.monthWeekdayDay) } : null;
    fields.repeat = interval ? (fields.repeat || 'fixed') : 'fixed';
    fields.due = interval && fields.repeat === 'fixed' ? (fields.due || 'end') : 'end';
    for (const key of ['monthNth', 'monthWeekdayDay']) delete fields[key];
    fields.times = formData.getAll('timeOfDay').filter(Boolean);
    delete fields.timeOfDay;
    const pauseTo = formData.getAll('pauseTo');
    fields.pauses = formData.getAll('pauseFrom').map((from, index) => ({ from, to: pauseTo[index] }));
    delete fields.pauseFrom;
    delete fields.pauseTo;
    fields.every = fields.every || 1;
    delete fields.cadence;
  }
  fields.important = formData.has('important');
  if (kind === 'task') {
    const range = Boolean(fields.fromDate) && fields.fromDate < fields.date;
    fields.onDay = range || (Boolean(fields.date) && !formData.has('early'));
    fields.start = range ? fields.fromDate : '';
    fields.startTime = fields.onDay ? fields.fromTime ?? '' : '';
    delete fields.early;
    delete fields.fromTime;
    delete fields.fromDate;
  }
  if (kind === 'event') {
    fields.allDay = formData.has('allDay');
    fields.weekdays = fields.recurrence === 'weekly' ? formData.getAll('weekdays').map(Number) : null;
  }
  if (kind === 'goal' && form.elements.fitnessSource) fields.fitnessSource = formData.get('fitnessSource') ? JSON.parse(formData.get('fitnessSource')) : null;
  if (kind === 'goal') fields.linkedRoutineId = formData.get('linkedRoutineId') ?? '';
  if (kind === 'task' || kind === 'routine') {
    const ids = formData.getAll('checklistId');
    fields.checklist = formData.getAll('checklistTitle').map((title, index) => ids[index] ? { id: ids[index], title } : { title });
    delete fields.checklistId;
    delete fields.checklistTitle;
  }
  if (kind === 'task' || kind === 'routine') {
    const { trackQuantity, targetAmount, stepAmount, measurementUnit } = fields;
    fields.measurement = trackQuantity ? { target: Number(targetAmount), step: Number(stepAmount), unit: measurementUnit } : null;
    for (const key of ['trackQuantity', 'targetAmount', 'stepAmount', 'measurementUnit']) delete fields[key];
  }
  if (kind === 'task' || kind === 'routine') {
    fields.dayWindow = fields.dayWindow ?? '';
  }
  if (kind === 'routine') {
    fields.fitnessSource = fields.followSteps && fields.measurement ? { type: 'steps' } : null;
    delete fields.followSteps;
  }
  if (kind === 'goal' || (kind === 'routine' && fields.measurement)) {
    // The target is the level that applies now; the model sorts the levels and keeps the hardest as the final target.
    fields.levels = formData.getAll('milestoneTarget').map(parseDecimal);
    fields.levelDays = Number(fields.levelDays || 0);
  }
  delete fields.milestoneTarget;
  if (!Object.hasOwn(fields, 'levels')) delete fields.levelDays;
  fields.categoryIds = formData.getAll('categoryIds');
  if (!fields.newCategoryName?.trim()) delete fields.newCategoryName;
  for (const key of ['every', 'target', 'progress', 'startValue', 'step']) {
    if (Object.hasOwn(fields, key) && fields[key] !== '') fields[key] = parseDecimal(fields[key]);
  }
  return fields;
}
