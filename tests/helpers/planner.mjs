/** A planner on an in-memory storage, with a day the test can set. */
import { browserRepository } from '../../src/data/browser-repository.mjs';
import { plannerService } from '../../src/model/planner/planner.mjs';
import { memoryStorage } from './memory-storage.mjs';

/** `day` is a date (noon UTC) or a full instant. */
function planner(day) {
  const repository = browserRepository(memoryStorage());
  let current = day;
  const open = () => plannerService(repository, () => new Date(current.includes('T') ? current : current + 'T12:00:00Z'));
  return { repository, open, service: open(), setDay: (date) => { current = date; } };
}

/** The same without the built-in examples. */
async function emptyPlanner(day) {
  const context = planner(day);
  await context.service.change('me', { action: 'clearExamples' });
  return context;
}

/** With the examples; `open` starts a service as a freshly opened tab would. */
export async function plannerOn() {
  const { repository, open, setDay } = planner('2026-10-23');
  return { repository, open, setDay };
}

export async function taskSetup(day = '2026-12-01') {
  return (await emptyPlanner(day)).service;
}

export async function settingsPlanner(instant) {
  return (await emptyPlanner(instant)).service;
}

export async function eventSetup(day) {
  const { service, setDay } = await emptyPlanner(day);
  const save = (fields, id) => service.change('me', { action: 'save', kind: 'event', id, fields });
  return { planner: service, save, setDay };
}

export async function routineSetup(day) {
  const { service, setDay } = await emptyPlanner(day);
  const routine = async () => (await service.read('me')).routines[0];
  const create = async (fields) => (await service.change('me', { action: 'save', kind: 'routine', fields })).routines[0];
  const run = async (action, extra = {}) => {
    const { id, schedule } = await routine();
    return (await service.change('me', { action, kind: 'routine', id, occurrence: schedule.current ?? schedule.next, ...extra })).routines[0];
  };
  return { planner: service, routine, create, run, setDay };
}
