/**
 * Templates: a saved copy of a task, routine or goal that can start a new entry.
 * The stored entry is a normal entry of its kind (so it validates the same way);
 * the UI turns it into the starting values of the editor.
 */
import { isEntryOfKind } from '../../data/workspace-schema.mjs';
import { duplicateEntry, ENTRY_KINDS } from './entries.mjs';
import { entryGone, notFound, PlannerError } from '../shared/errors.mjs';
import * as field from '../shared/fields.mjs';
import { newId } from '../shared/ids.mjs';

const MAX_TEMPLATES = 50;

/** The entry as a template keeps: settings stay, progress, dates and links to other things go. */
function templateEntry(kind, entry) {
  const copy = duplicateEntry(kind, entry);
  for (const key of ['date', 'start', ...(kind === 'routine' ? [] : ['startTime']), 'completedOn', 'sample', 'sampleCopy', 'linkedRoutineId', 'fitnessSource']) delete copy[key];
  if (kind === 'routine') {
    // A routine needs a start date; the editor fills in the day the template is used.
    copy.start = entry.start;
    for (const key of ['end', 'pauses', 'moves', 'skips', 'extension', 'anchor', 'previousDone', 'timesDone', 'checklistDone']) delete copy[key];
  } else {
    delete copy.dueTime;
  }
  return copy;
}

export const templateCommands = {
  saveTemplate(state, { kind, id, name }) {
    const collection = Object.hasOwn(ENTRY_KINDS, kind) && ENTRY_KINDS[kind];
    if (!collection) throw new PlannerError('Invalid entry type.', 'Ungültiger Eintragstyp.');
    const entry = state[collection].find((candidate) => candidate.id === id);
    if (!entry) throw entryGone();
    state.templates ??= [];
    if (state.templates.length >= MAX_TEMPLATES) {
      throw new PlannerError('You can keep up to ' + MAX_TEMPLATES + ' templates.', 'Du kannst bis zu ' + MAX_TEMPLATES + ' Vorlagen behalten.');
    }
    const stored = templateEntry(kind, entry);
    if (!isEntryOfKind(kind, stored)) throw new PlannerError('This entry cannot be saved as a template.', 'Dieser Eintrag lässt sich nicht als Vorlage speichern.');
    state.templates.push({ id: newId(), kind, name: field.text(name ?? entry.title, 60, ['The template name', 'Der Vorlagenname'], true), entry: stored });
  },

  deleteTemplate(state, { id }) {
    const before = state.templates?.length ?? 0;
    state.templates = (state.templates ?? []).filter((template) => template.id !== id);
    if (state.templates.length === before) throw notFound('This template has already been removed.', 'Diese Vorlage wurde bereits entfernt.');
  }
};
