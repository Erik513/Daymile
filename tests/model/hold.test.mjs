import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HOLD_MS, holdEntry, isHeld, onHoldRelease, placed } from '../../src/ui/public/app/core/hold.mjs';

test('a changed entry keeps its old place while changes keep coming and goes on after the hold', (context) => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  let released = 0;
  onHoldRelease(() => { released++; });
  const before = { id: 'a', completedOn: null, status: 'open' };
  const now = { id: 'a', completedOn: '2026-12-02', status: 'done' };

  assert.equal(placed('task', now), now, 'nothing is held at first');
  holdEntry('task', 'a', before);
  assert.equal(placed('task', now), before, 'a held entry counts as it was before');
  assert.ok(isHeld('task', now));
  assert.equal(placed('routine', now), now, 'other kinds are not affected');

  // A second change extends the hold but keeps the first "before".
  context.mock.timers.tick(HOLD_MS - 10_000);
  holdEntry('task', 'a', now);
  assert.equal(placed('task', now), before);
  context.mock.timers.tick(HOLD_MS - 10_000);
  assert.equal(placed('task', now), before, 'still held, the last change was recent');
  assert.equal(released, 0);

  context.mock.timers.tick(20_000);
  assert.equal(placed('task', now), now, 'released after a quiet minute');
  assert.ok(released >= 1, 'the page is told to put the entry where it belongs');
});

test('entries held together (the shopping list) stay put while ticking goes on and then move at once, soon', (context) => {
  context.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const entry = (id, checkedAt) => ({ id, ...(checkedAt ? { checkedAt } : {}) });
  holdEntry('shopping', 'a', entry('a'), { ms: 2500, together: true });
  context.mock.timers.tick(2000);
  holdEntry('shopping', 'b', entry('b'), { ms: 2500, together: true });
  context.mock.timers.tick(2000);
  assert.ok(isHeld('shopping', entry('a', 'x')), 'the first one waits for the second');
  context.mock.timers.tick(600);
  assert.ok(!isHeld('shopping', entry('a', 'x')) && !isHeld('shopping', entry('b', 'x')), 'both go a moment after the last tick');
});
