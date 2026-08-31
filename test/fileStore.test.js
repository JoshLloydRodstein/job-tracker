import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { FileJobStore } from '../src/store/fileStore.js';

let tmpDir;
let store;

before(() => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'job-tracker-test-'));
});

after(() => {
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

beforeEach(() => {
  // Fresh store + fresh file per test so tests can't affect each other.
  // Pre-write an empty array so tests are isolated from the *contents* of
  // the real seed-data.json (which will keep changing as actual jobs get
  // added) -- only the dedicated seeding test below should depend on it.
  const dataPath = path.join(tmpDir, `jobs-${Date.now()}-${Math.random()}.json`);
  fs.writeFileSync(dataPath, '[]', 'utf8');
  store = new FileJobStore({ dataPath });
});

test('list() seeds from seed-data.json on first read', async () => {
  // Deliberately does NOT use the shared `store` from beforeEach (that one's
  // file already exists as "[]"). This test needs a path that has never
  // been touched, so _ensureDataFile's seeding path actually runs.
  const freshPath = path.join(tmpDir, `never-touched-${Date.now()}-${Math.random()}.json`);
  const freshStore = new FileJobStore({ dataPath: freshPath });
  const jobs = await freshStore.list();
  assert.ok(Array.isArray(jobs));
  assert.ok(jobs.length > 0, 'expected seed data to populate a brand-new store');
});

test('add() requires company and role', async () => {
  await assert.rejects(() => store.add({ company: 'Acme' }), /required/);
  await assert.rejects(() => store.add({ role: 'Engineer' }), /required/);
});

test('add() rejects an invalid status', async () => {
  await assert.rejects(
    () => store.add({ company: 'Acme', role: 'Engineer', status: 'not-a-real-status' }),
    /Invalid status/
  );
});

test('add() then get() round-trips correctly', async () => {
  const created = await store.add({ company: 'Acme', role: 'Engineer', status: 'prospective' });
  assert.equal(created.company, 'Acme');
  assert.equal(created.role, 'Engineer');
  assert.equal(created.status, 'prospective');
  assert.ok(created.id, 'expected a generated id');

  const fetched = await store.get(created.id);
  assert.deepEqual(fetched, created);
});

test('get() throws for an unknown id', async () => {
  await assert.rejects(() => store.get('does-not-exist'), /No job found/);
});

test('update() changes only the given fields and bumps updatedAt', async () => {
  const created = await store.add({ company: 'Acme', role: 'Engineer' });
  await new Promise(r => setTimeout(r, 5)); // ensure updatedAt actually differs
  const updated = await store.update(created.id, { status: 'interview' });
  assert.equal(updated.status, 'interview');
  assert.equal(updated.company, 'Acme', 'unrelated fields should be untouched');
  assert.notEqual(updated.updatedAt, created.updatedAt);
});

test('update() rejects an invalid status', async () => {
  const created = await store.add({ company: 'Acme', role: 'Engineer' });
  await assert.rejects(() => store.update(created.id, { status: 'bogus' }), /Invalid status/);
});

test('delete() removes the job and returns it', async () => {
  const created = await store.add({ company: 'Acme', role: 'Engineer' });
  const deleted = await store.delete(created.id);
  assert.equal(deleted.id, created.id);
  await assert.rejects(() => store.get(created.id), /No job found/);
});

test('list() filters by status', async () => {
  await store.add({ company: 'A', role: 'X', status: 'applied' });
  await store.add({ company: 'B', role: 'Y', status: 'prospective' });
  await store.add({ company: 'C', role: 'Z', status: 'applied' });

  const applied = await store.list({ status: 'applied' });
  assert.equal(applied.length, 2);
  assert.ok(applied.every(j => j.status === 'applied'));
});

test('data survives across separate FileJobStore instances pointed at the same path', async () => {
  const dataPath = path.join(tmpDir, 'shared.json');
  const storeA = new FileJobStore({ dataPath });
  const created = await storeA.add({ company: 'Persisted Co', role: 'Tester' });

  const storeB = new FileJobStore({ dataPath });
  const fetched = await storeB.get(created.id);
  assert.equal(fetched.company, 'Persisted Co');
});
