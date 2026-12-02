// The installed version: only the Options button's tooltip gains a second line; nothing else in the sidebar changes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { versionLabel } from '../installed.js';
import PLACEHOLDER from '../stamp.js';
import { createRosterView } from '../view.js';
import { fakeHost, terminal, kit, context, appOf, flatten, layoutHostUnused, expanded } from './sidebar-fixtures.mjs';

const STAMP = { name: 'roster', version: '0.0.15', commit: '1d42372'.padEnd(40, '0'), short: '1d42372',
  digest: 'sha256:' + '0'.repeat(64), installedAt: '2026-12-02T16:05:09.000Z' };
const byId = (tree, id) => flatten(tree).find(e => e.attributes.id?.[0] === id);

function render(stamp, open = false) {
  const f = fakeHost([terminal('t1', 'blocked', { name: 'Sample' }), terminal('t2', 'working', { name: 'Sample' })]);
  const Type = createRosterView(kit, appOf(f.host), { host: f.host, layoutHost: layoutHostUnused, ...expanded, ...(stamp === undefined ? {} : { stamp }) });
  const view = new Type(), c = context(); view.init({}, c.cx);
  let tree = view.render(c.cx);
  if (open) { byId(tree, 'tools:toggle').attributes.on_click[0]({}, c.cx); tree = view.render(c.cx); }
  return tree;
}
// Every element's attributes, functions left out, in order: what the sidebar draws.
const drawn = tree => JSON.stringify(flatten(tree).map(e => e.attributes ?? e), (k, v) => typeof v === 'function' ? undefined : v);

test('a stamp reads as Roster, version and short commit; no stamp, the placeholder or a damaged one is dev', () => {
  assert.equal(versionLabel(STAMP, 'Roster').text, 'Roster 0.0.15 (1d42372)');
  assert.equal(PLACEHOLDER, null, "the repository's stamp.js is the placeholder");
  for (const bad of [null, undefined, {}, { ...STAMP, version: 'x' }, { ...STAMP, commit: 'nope' }]) assert.equal(versionLabel(bad, 'Roster').text, 'Roster dev');
});

test("the Options button's tooltip ends with the version; its label and accessible name stay as they were", () => {
  for (const open of [false, true]) {
    const options = byId(render(STAMP, open), 'tools:toggle');
    const label = (open ? 'Hide' : 'Show') + ' filters and Agents slot controls';
    assert.deepEqual(options.attributes.tooltip, [label + '\nRoster 0.0.15 (1d42372)']);
    assert.deepEqual(options.attributes.accessibility_label, [label]);
  }
  assert.deepEqual(byId(render(null), 'tools:toggle').attributes.tooltip, ['Show filters and Agents slot controls\nRoster dev']);
});

test('nothing else changes: with or without a stamp the sidebar draws the same, but for that one tooltip', () => {
  for (const open of [false, true]) {
    const withStamp = render(STAMP, open), without = render(null, open);
    for (const tree of [withStamp, without]) byId(tree, 'tools:toggle').attributes.tooltip = ['(tooltip)'];
    assert.equal(drawn(withStamp), drawn(without));
    assert.equal(flatten(withStamp).length, flatten(without).length, 'no new element');
  }
});

test('without a stamp option the view reads its own stamp.js (the placeholder here): dev', () => {
  assert.deepEqual(byId(render(undefined), 'tools:toggle').attributes.tooltip, ['Show filters and Agents slot controls\nRoster dev']);
});
