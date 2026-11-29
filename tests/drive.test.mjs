import assert from 'node:assert/strict';
import { test } from 'node:test';
import { driveRepository } from '../src/data/drive-repository.mjs';
import { plannerService } from '../src/model/planner.mjs';
import { isWorkspaceContent } from '../src/data/workspace-schema.mjs';
import { contentFromSnapshot } from '../src/model/snapshot.mjs';

test('Drive starts without writing examples and synchronizes edits between clients', async () => {
  let document;
  const etag = () => '"' + document.revision + '"';
  const request = async (url, options = {}) => {
    const target = new URL(url);
    if (options.method === 'POST') {
      assert.equal(target.searchParams.get('uploadType'), 'multipart');
      const parts = options.body.split('\r\n\r\n');
      assert.deepEqual(JSON.parse(parts[1].split('\r\n')[0]).parents, ['appDataFolder']);
      assert.equal(document, undefined);
      document = JSON.parse(parts[2].split('\r\n')[0]);
      return Response.json({ id: 'workspace' });
    }
    if (options.method === 'PATCH') {
      assert.equal(options.headers['If-Match'], etag());
      document = JSON.parse(options.body);
      return Response.json({ id: 'workspace' });
    }
    if (target.searchParams.get('alt') === 'media') {
      return Response.json(document, { headers: { etag: etag() } });
    }
    assert.equal(target.searchParams.get('spaces'), 'appDataFolder');
    return Response.json({ files: document ? [{ id: 'workspace' }] : [] });
  };

  const owner = 'owner';
  const desktop = driveRepository(request, isWorkspaceContent);
  const first = plannerService(desktop);
  const phone = driveRepository(request, isWorkspaceContent);
  const second = plannerService(phone);
  assert.ok((await first.read(owner)).tasks.length);
  assert.equal(document, undefined);
  const changed = await first.change(owner, { action: 'save', kind: 'task', fields: { title: 'On desktop', date: '' } });
  assert.equal(changed.revision, 1);
  const other = await second.read(owner);
  assert.equal(other.tasks.at(-1).title, 'On desktop');
  const edited = await second.change(owner, { action: 'save', kind: 'task', id: other.tasks.at(-1).id,
    fields: { title: 'On phone', date: '' } });
  assert.equal(edited.revision, 2);
  assert.equal(await desktop.update(owner, 1, document.content), false);
  assert.equal((await first.read(owner)).tasks.at(-1).title, 'On phone');
  await assert.rejects(phone.import(owner, contentFromSnapshot(changed)), { message: 'workspace_exists' });
  assert.equal(document.revision, 2);

  const withGoal = await first.change(owner, { action: 'save', kind: 'goal', fields: {
    title: 'Steps', date: '', progress: 6000, target: 10000, milestones: [{ target: 6000, days: 7 }]
  } });
  const onPhone = (await second.read(owner)).goals.find(({ title }) => title === 'Steps');
  assert.deepEqual(onPhone.activeMilestone, { index: 0, streak: 1 });
  const backup = contentFromSnapshot(withGoal);
  assert.deepEqual(backup.goals.at(-1).milestones, onPhone.milestones);
  assert.equal(Object.hasOwn(backup.goals.at(-1), 'activeMilestone'), false);
});
