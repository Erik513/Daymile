/**
 * Planner service: the entry point of the model layer.
 *
 * It loads a workspace from a repository, applies commands with optimistic
 * concurrency (retrying on revision conflicts) and returns UI snapshots.
 */
import { DEFAULT_TIME_ZONE, plannerCalendar } from '../shared/calendar.mjs';
import { applyChange } from './commands.mjs';
import { feedStepGoals } from '../fitness/fitness.mjs';
import { conflict } from '../shared/errors.mjs';
import { exampleContent } from './examples.mjs';
import { saveWithRetry } from '../shared/retry.mjs';
import { calendarOf, removeExpiredTasks } from './settings.mjs';
import { buildSnapshot } from './snapshot.mjs';

export { PlannerError } from '../shared/errors.mjs';
export { MAX_MILESTONES } from './milestones.mjs';

/**
 * @param {import('../../data/repository.mjs').WorkspaceRepository} repository
 * @param {() => Date} now
 */
export function plannerService(repository, now = () => new Date()) {
  async function load(userId, instant) {
    const workspace = await repository.find(userId);
    if (workspace) return workspace;
    const today = plannerCalendar({ timeZone: DEFAULT_TIME_ZONE }).today(instant);
    await repository.create(userId, exampleContent(today));
    return repository.find(userId);
  }

  return {
    async read(userId) {
      const instant = now();
      return buildSnapshot(await load(userId, instant), instant);
    },

    /**
     * Brings the stored planner up to date before it is read: completed tasks past the retention period are
     * permanently deleted, and goals that follow the steps show what counts for them.
     */
    async tidy(userId) {
      const instant = now();
      await saveWithRetry(repository, userId, () => repository.find(userId),
        (content) => {
          const today = calendarOf(content).today(instant);
          const removed = removeExpiredTasks(content, today);
          return feedStepGoals(content, today) || removed;
        });
    },

    async change(userId, command) {
      const instant = now();
      const saved = await saveWithRetry(repository, userId, () => load(userId, instant), (content) => {
        const calendar = calendarOf(content);
        applyChange(content, command, { today: calendar.today(instant), calendar, now: instant });
        // Nothing is saved that could not be read again: a change that breaks the planner is refused as a whole.
        buildSnapshot({ revision: 0, content }, instant);
      });
      if (saved) return buildSnapshot(saved, instant);
      throw conflict('Your workspace was updated at the same time. Please try again.',
        'Der Arbeitsbereich wurde gleichzeitig geändert. Bitte versuche es erneut.');
    }
  };
}
