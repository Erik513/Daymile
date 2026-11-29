/**
 * Planner service: the entry point of the model layer.
 *
 * It loads a workspace from a repository, applies commands with optimistic
 * concurrency (retrying on revision conflicts) and returns UI snapshots.
 */
import { DEFAULT_TIME_ZONE, plannerCalendar } from './calendar.mjs';
import { applyChange } from './commands.mjs';
import { conflict } from './errors.mjs';
import { exampleContent } from './examples.mjs';
import { calendarOf, removeExpiredTasks } from './settings.mjs';
import { buildSnapshot } from './snapshot.mjs';

export { PlannerError } from './errors.mjs';
export { MAX_MILESTONES } from './milestones.mjs';

const MAX_ATTEMPTS = 5;

/**
 * @param {import('../data/repository.mjs').WorkspaceRepository} repository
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

    /** Permanently deletes completed tasks past the retention period. */
    async pruneCompletedTasks(userId) {
      const instant = now();
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const workspace = await repository.find(userId);
        if (!workspace || !removeExpiredTasks(workspace.content, calendarOf(workspace.content).today(instant))) return;
        if (await repository.update(userId, workspace.revision, workspace.content)) return;
      }
    },

    async change(userId, command) {
      const instant = now();
      for (let attempt = 0; attempt < MAX_ATTEMPTS; attempt++) {
        const workspace = await load(userId, instant);
        const calendar = calendarOf(workspace.content);
        applyChange(workspace.content, command, { today: calendar.today(instant), calendar, now: instant });
        if (await repository.update(userId, workspace.revision, workspace.content)) {
          workspace.revision++;
          return buildSnapshot(workspace, instant);
        }
      }
      throw conflict('Your workspace was updated at the same time. Please try again.',
        'Der Arbeitsbereich wurde gleichzeitig geändert. Bitte versuche es erneut.');
    }
  };
}
