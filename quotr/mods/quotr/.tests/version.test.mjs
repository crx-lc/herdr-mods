// The installed version in the Details dialog's footer: stamp.json read as data, or "dev".
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { InstalledVersion, STAMP_FILE, STAMP_MAX_CHARS, parseStamp, versionLabel } from "../installed.js";
import { views, walk, element, theme, installedStub } from "./helpers/view-harness.mjs";

const STAMP = { name: "quotr", version: "1.0.6", commit: "1d42372".padEnd(40, "0"), short: "1d42372",
  digest: `sha256:${"0".repeat(64)}`, installedAt: "2026-12-02T16:05:09.000Z" };
const MOD = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

// Herdr's readTextFile on a real folder: the text, or null when the file is absent.
function modFolder(text) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "quotr-stamp-"));
  if (text !== undefined) fs.writeFileSync(path.join(dir, STAMP_FILE), text);
  const readTextFile = async (p) => { try { return fs.readFileSync(p, "utf8"); } catch (e) { if (e.code === "ENOENT") return null; throw e; } };
  return new InstalledVersion({ name: "Quotr", read: () => readTextFile(path.join(dir, STAMP_FILE)) });
}

test("a stamp reads as name, version and short commit; the tooltip has the full commit and the install time", () => {
  assert.deepEqual(versionLabel(STAMP, "Quotr"), {
    text: "Quotr 1.0.6 (1d42372)",
    tip: `Quotr 1.0.6, commit ${STAMP.commit}, installed 2026-12-02 16:05 UTC`,
  });
  assert.equal(versionLabel({ ...STAMP, installedAt: undefined }, "Quotr").tip, `Quotr 1.0.6, commit ${STAMP.commit}`);
  assert.equal(versionLabel(null, "Quotr").text, "Quotr dev");
});

test("parseStamp takes only a JSON stamp of sane size and shape, and never throws", () => {
  assert.deepEqual(parseStamp(JSON.stringify(STAMP)), STAMP);
  for (const bad of [null, undefined, 42, "", "null", "[]", "{}", "{broken", "export default null;", JSON.stringify("1.0.6"),
    JSON.stringify({ ...STAMP, version: "one" }), JSON.stringify({ ...STAMP, version: 106 }), JSON.stringify({ ...STAMP, commit: "nope" }),
    JSON.stringify({ ...STAMP, version: "1.0.6; drop" }), JSON.stringify({ ...STAMP, pad: "x".repeat(STAMP_MAX_CHARS) })]) {
    assert.equal(parseStamp(bad), null, String(bad).slice(0, 40));
  }
});

test("the loading boundary: real files that are absent, not data, executable or oversized all read as dev", async () => {
  delete globalThis.QUOTR_STAMP_RAN;
  const cases = [
    [undefined, "absent"],
    ["{ not json", "not valid data"],
    ["globalThis.QUOTR_STAMP_RAN = true; throw new Error('ran'); export default null;", "would throw if executed"],
    [`export default ${JSON.stringify(STAMP)};`, "the old module format"],
    [JSON.stringify({ ...STAMP, pad: "x".repeat(10_000) }), "oversized"],
    ["\u0000\u0001binary", "binary"],
  ];
  for (const [text, what] of cases) assert.equal((await modFolder(text).load()).text, "Quotr dev", what);
  assert.equal(globalThis.QUOTR_STAMP_RAN, undefined, "nothing in the file ran");
  assert.equal((await modFolder(JSON.stringify(STAMP)).load()).text, "Quotr 1.0.6 (1d42372)");
});

test("a read that fails or never answers reads as dev, and the next load tries again; an answer is kept", async () => {
  let calls = 0, answer = () => Promise.reject(new Error("EACCES"));
  const v = new InstalledVersion({ name: "Quotr", read: () => { calls++; return answer(); } });
  assert.equal(v.label, null, "nothing to show until it has been read");
  assert.equal((await v.load()).text, "Quotr dev");
  answer = () => new Promise(() => {});
  let expire;
  const pending = v.load((p) => Promise.race([p, new Promise((_, reject) => { expire = () => reject(new Error("timeout")); })]));
  await new Promise((r) => setTimeout(r, 0));
  expire();
  assert.equal((await pending).text, "Quotr dev");
  answer = () => Promise.resolve(JSON.stringify(STAMP));
  assert.equal((await v.load()).text, "Quotr 1.0.6 (1d42372)");
  answer = () => { throw new Error("read again"); };
  assert.equal((await v.load()).text, "Quotr 1.0.6 (1d42372)");
  assert.equal(calls, 3, "once answered, never read again");
  assert.equal((await new InstalledVersion({ name: "Quotr", read: () => { throw new Error("sync throw"); } }).load()).text, "Quotr dev");
});

test("no file of the mod imports the stamp: it is only ever read as data", () => {
  for (const file of fs.readdirSync(MOD).filter((f) => f.endsWith(".js"))) {
    const source = fs.readFileSync(path.join(MOD, file), "utf8");
    assert.doesNotMatch(source, /import\s*(\(|[^;]*from\s*)["'][^"']*stamp/, file);
  }
  assert.equal(fs.existsSync(path.join(MOD, "stamp.js")), false);
  assert.equal(fs.existsSync(path.join(MOD, STAMP_FILE)), false, "the repository carries no stamp: a checkout says dev");
});

async function dialog(label) {
  installedStub.label = label;
  try {
    const { DialogParts, ChartParts } = await views();
    const v = Object.create(DialogParts.prototype);
    for (const name of Object.getOwnPropertyNames(ChartParts.prototype)) if (name !== "constructor") v[name] = ChartParts.prototype[name];
    const credit = element("row").child("Logo by Sample ↗");
    Object.assign(v, { detail: { symbol: "SAMPLE", name: "Sample Inc.", price: 10, previousClose: 9, changePercent: 1, currency: "USD", timestamp: Date.now(), points: [], series: [] },
      range: "1D", hover: null, pending: new Set(), historyErrors: {}, extPending: false,
      assetIcon: () => element(), logoChoice: () => [credit], extendedParts: () => [], rangeTabs: () => element() });
    const tree = v.detailView(theme);
    const row = walk(tree).find((n) => n?.calls?.some?.(([k, id]) => k === "id" && id === "quotr-detail-footer"));
    return { v, tree, row };
  } finally { installedStub.label = null; }
}

test("the dialog's last line is the logo credit with the version at its right end, small and dim", async () => {
  const { tree, row } = await dialog(versionLabel(STAMP, "Quotr"));
  assert.equal(tree.nodes.at(-1), row, "it is the dialog's last line");
  const [credit, version] = row.nodes;
  assert.ok(walk(credit).includes("Logo by Sample ↗"));
  assert.deepEqual(version.nodes, ["Quotr 1.0.6 (1d42372)"]);
  const calls = Object.fromEntries(version.calls.map(([k, ...a]) => [k, a]));
  assert.deepEqual(calls.text_size, [10.5]);
  assert.deepEqual(calls.text_color, ["dim"]);
  assert.ok("flex_none" in calls, "the version never squeezes the credit's line");
  assert.match(calls.tooltip[0], /commit 1d42372/);
  assert.deepEqual((await dialog(versionLabel(null, "Quotr"))).row.nodes[1].nodes, ["Quotr dev"]);
});

test("until the stamp has been read the footer shows the credit alone", async () => {
  const { row } = await dialog(null);
  assert.equal(row.nodes.length, 1);
});

test("loadVersion: one task that awaits before it notifies, raced against GPUI's timer", async () => {
  const { v } = await dialog(null);
  const events = [], timers = [];
  const cx = { phase: null, spawn: (fn) => { events.push("spawn"); fn(cx); }, notify: () => events.push("notify"),
    timer: { after: (ms, fn) => { timers.push([ms, fn]); } } };
  installedStub.label = null;
  installedStub.load = (deadline) => deadline(new Promise(() => {})).catch(() => { installedStub.label = versionLabel(null, "Quotr"); });
  try {
    v.loadVersion(cx);
    assert.deepEqual(events, ["spawn"], "nothing notified inside the spawn's synchronous start");
    await new Promise((r) => setTimeout(r, 0));
    assert.equal(timers.length, 1);
    assert.equal(timers[0][0], 2000);
    timers[0][1]();
    await new Promise((r) => setTimeout(r, 0));
    assert.deepEqual(events, ["spawn", "notify"]);
    assert.equal(installedStub.label.text, "Quotr dev");
    events.length = 0;
    v.loadVersion(cx);
    assert.deepEqual(events, [], "already read: no task");
  } finally { installedStub.label = null; delete installedStub.load; }
});
