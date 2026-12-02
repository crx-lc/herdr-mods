// The installed version: stamp.json read as data; only the Options button's tooltip gains a second line.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { InstalledVersion, STAMP_FILE, parseStamp, versionLabel } from '../installed.js';
import { createRosterView } from '../view.js';
import { fakeHost, terminal, kit, context, appOf, flatten, layoutHostUnused, expanded } from './sidebar-fixtures.mjs';

const STAMP = { name: 'roster', version: '0.0.15', commit: '1d42372'.padEnd(40, '0'), short: '1d42372',
  digest: 'sha256:' + '0'.repeat(64), installedAt: '2026-12-02T16:05:09.000Z' };
const MOD = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const byId = (tree, id) => flatten(tree).find(e => e.attributes.id?.[0] === id);
const tick = () => new Promise(r => setTimeout(r, 0));

// A reader over a real folder, the way Herdr's readTextFile answers: the text, or null when absent.
function folderReader(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'roster-stamp-'));
  if (text !== undefined) fs.writeFileSync(path.join(dir, STAMP_FILE), text);
  return new InstalledVersion({ name: 'Roster', read: async () => { try { return fs.readFileSync(path.join(dir, STAMP_FILE), 'utf8'); } catch (e) { if (e.code === 'ENOENT') return null; throw e; } } });
}

async function render(installed, open = false) {
  const f = fakeHost([terminal('t1', 'blocked', { name: 'Sample' }), terminal('t2', 'working', { name: 'Sample' })]);
  const Type = createRosterView(kit, appOf(f.host), { host: f.host, layoutHost: layoutHostUnused, ...expanded, ...(installed ? { installed } : {}) });
  const view = new Type(), c = context(); view.init({}, c.cx);
  await tick(); await tick();
  let tree = view.render(c.cx);
  if (open) { byId(tree, 'tools:toggle').attributes.on_click[0]({}, c.cx); tree = view.render(c.cx); }
  return { tree, c };
}
const drawn = tree => JSON.stringify(flatten(tree).map(e => e.attributes ?? e), (k, v) => typeof v === 'function' ? undefined : v);

test('a stamp reads as Roster, version and short commit; anything else is dev', () => {
  assert.equal(versionLabel(STAMP, 'Roster').text, 'Roster 0.0.15 (1d42372)');
  assert.equal(versionLabel(parseStamp('{broken'), 'Roster').text, 'Roster dev');
  assert.equal(versionLabel(parseStamp(JSON.stringify({ ...STAMP, commit: 'nope' })), 'Roster').text, 'Roster dev');
});

test('the loading boundary: real files that are absent, not data or executable all read as dev; nothing runs', async () => {
  delete globalThis.ROSTER_STAMP_RAN;
  for (const [text, what] of [[undefined, 'absent'], ['{ not json', 'not valid data'],
    ["globalThis.ROSTER_STAMP_RAN = true; throw new Error('ran'); export default null;", 'would throw if executed'],
    [JSON.stringify({ ...STAMP, pad: 'x'.repeat(10_000) }), 'oversized']]) {
    assert.equal((await folderReader(text).load()).text, 'Roster dev', what);
  }
  assert.equal(globalThis.ROSTER_STAMP_RAN, undefined);
  assert.equal((await folderReader(JSON.stringify(STAMP)).load()).text, 'Roster 0.0.15 (1d42372)');
});

test('no file of the mod imports the stamp, and the repository carries none', () => {
  for (const file of fs.readdirSync(MOD).filter(f => f.endsWith('.js'))) {
    assert.doesNotMatch(fs.readFileSync(path.join(MOD, file), 'utf8'), /import\s*(\(|[^;]*from\s*)['"][^'"]*stamp/, file);
  }
  assert.equal(fs.existsSync(path.join(MOD, 'stamp.js')), false);
  assert.equal(fs.existsSync(path.join(MOD, STAMP_FILE)), false);
});

test("the Options button's tooltip ends with the version once read; its label and accessible name stay as they were", async () => {
  for (const open of [false, true]) {
    const options = byId((await render(folderReader(JSON.stringify(STAMP)), open)).tree, 'tools:toggle');
    const label = (open ? 'Hide' : 'Show') + ' filters and Agents slot controls';
    assert.deepEqual(options.attributes.tooltip, [label + '\nRoster 0.0.15 (1d42372)']);
    assert.deepEqual(options.attributes.accessibility_label, [label]);
  }
  for (const text of [undefined, '{broken', 'throw 1;']) {
    assert.deepEqual(byId((await render(folderReader(text))).tree, 'tools:toggle').attributes.tooltip, ['Show filters and Agents slot controls\nRoster dev']);
  }
});

test('a read that never answers: the 2s timer ends it as dev, and the view redraws', async () => {
  const installed = new InstalledVersion({ name: 'Roster', read: () => new Promise(() => {}) });
  const f = fakeHost([terminal('t1', 'working', { name: 'Sample' })]);
  const Type = createRosterView(kit, appOf(f.host), { host: f.host, layoutHost: layoutHostUnused, ...expanded, installed });
  const view = new Type(), c = context(); view.init({}, c.cx);
  await tick();
  assert.equal(byId(view.render(c.cx), 'tools:toggle').attributes.tooltip[0], 'Show filters and Agents slot controls', 'nothing until read');
  const notified = c.stats.notify;
  for (const fire of c.timers.splice(0)) fire(c.cx);
  await tick(); await tick();
  assert.ok(c.stats.notify > notified);
  assert.equal(byId(view.render(c.cx), 'tools:toggle').attributes.tooltip[0], 'Show filters and Agents slot controls\nRoster dev');
});

test('nothing else changes: with or without a version the sidebar draws the same, but for that one tooltip', async () => {
  for (const open of [false, true]) {
    const withStamp = (await render(folderReader(JSON.stringify(STAMP)), open)).tree, without = (await render(null, open)).tree;
    for (const tree of [withStamp, without]) byId(tree, 'tools:toggle').attributes.tooltip = ['(tooltip)'];
    assert.equal(drawn(withStamp), drawn(without));
    assert.equal(flatten(withStamp).length, flatten(without).length, 'no new element');
  }
});
