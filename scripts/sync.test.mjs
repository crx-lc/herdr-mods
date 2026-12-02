// Tests for scripts/sync.mjs: what it compares, copies and leaves alone.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { LEDGER, STAMP, STAMP_TEMP, compare, copyOver, digestOf, listFiles, liveHome, readLedger, readStamp, repoVersion, run } from "./sync.mjs";

function tree(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-sync-"));
  for (const [f, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    fs.writeFileSync(path.join(dir, f), text);
  }
  return dir;
}

test("Herdr's runtime files and the cache are never listed", () => {
  const d = tree({ "main.js": "a", "gpui-kit.d.ts": "x", "jsconfig.json": "{}", ".cache/logos/index.json": "{}", ".tests/a.test.mjs": "t", "assets/b.svg": "<svg/>" });
  assert.deepEqual(listFiles(d), [".tests/a.test.mjs", "assets/b.svg", "main.js"]);
});

test("compare: changed, one-sided and equal files", () => {
  const repo = tree({ "main.js": "new", "same.js": "s", "added.js": "a" });
  const live = tree({ "main.js": "old", "same.js": "s", "local.js": "l", ".cache/x": "c" });
  assert.deepEqual(compare(repo, live), { changed: ["main.js"], onlyFrom: ["added.js"], onlyTo: ["local.js"], same: ["same.js"] });
});

test("copy writes only what it is given and deletes nothing", () => {
  const repo = tree({ "main.js": "new", "added/deep.js": "a" });
  const live = tree({ "main.js": "old", "local.js": "l" });
  copyOver(repo, live, ["main.js", "added/deep.js"]);
  assert.equal(fs.readFileSync(path.join(live, "main.js"), "utf8"), "new");
  assert.equal(fs.readFileSync(path.join(live, "added/deep.js"), "utf8"), "a");
  assert.equal(fs.readFileSync(path.join(live, "local.js"), "utf8"), "l", "the live-only file stays");
});

test("the live home follows HERDR_APP_HOME, else ~/.config/herdr-app", () => {
  assert.equal(liveHome({ HERDR_APP_HOME: "/x/home" }), "/x/home");
  assert.equal(liveHome({}), path.join(os.homedir(), ".config", "herdr-app"));
});

// --- run(): the commands end to end, on temporary folders ---
function setup(repoFiles, liveFiles) {
  const out = [];
  const base = {
    mod: "demo", repoDir: tree(repoFiles),
    liveDir: liveFiles ? tree(liveFiles) : path.join(os.tmpdir(), `herdr-mods-missing-${process.pid}-${Math.random().toString(36).slice(2)}`),
    backupRoot: fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-backup-")),
    log: (line) => out.push(line), fail: (line) => out.push(`ERR ${line}`), now: new Date("2026-11-17T19:00:05Z"),
    version: () => ({ ...CLEAN }),
  };
  return { base, out, read: (dir, f) => fs.readFileSync(path.join(dir, f), "utf8"), has: (dir, f) => fs.existsSync(path.join(dir, f)) };
}
const BACKUP = "demo-install-20261117-190005";
const CLEAN = { name: "demo", version: "1.0.3", commit: "a".repeat(40), short: "aaaaaaa", clean: true, changes: 0, complete: true };

test("an unknown command or a bad mod name fails before anything is printed or touched", () => {
  const s = setup({ "main.js": "new" }, { "main.js": "old" });
  assert.equal(run({ ...s.base, command: "bogus" }), 2);
  assert.equal(s.out.length, 1);
  assert.match(s.out[0], /^ERR unknown command: bogus/);
  assert.equal(run({ ...s.base, command: "install", mod: "../x" }), 2);
  assert.equal(s.read(s.base.liveDir, "main.js"), "old");
});

test("status changes nothing and makes no backup", () => {
  const s = setup({ "main.js": "new" }, { "main.js": "old", "local.js": "l" });
  assert.equal(run({ ...s.base, command: "status" }), 0);
  assert.equal(s.read(s.base.liveDir, "main.js"), "old");
  assert.deepEqual(fs.readdirSync(s.base.backupRoot), []);
});

test("install backs up what it overwrites and leaves live-only files, saying so", () => {
  const s = setup({ "main.js": "new", "added.js": "a" }, { "main.js": "old", "old/gone.js": "g", ".cache/x": "c", "gpui-kit.d.ts": "t" });
  assert.equal(run({ ...s.base, command: "install" }), 0);
  assert.equal(s.read(s.base.liveDir, "main.js"), "new");
  assert.equal(s.read(s.base.liveDir, "added.js"), "a");
  assert.equal(s.read(s.base.liveDir, "old/gone.js"), "g", "left alone without --prune");
  const backup = path.join(s.base.backupRoot, BACKUP);
  assert.equal(s.read(backup, "main.js"), "old");
  assert.deepEqual(listFiles(backup), ["main.js"], "only what was overwritten");
  assert.ok(s.out.some((l) => /1 file\(s\) exist only live .* --prune/.test(l)));
});

test("install --prune removes live-only files after backing them up; runtime files stay", () => {
  const s = setup({ "main.js": "same" }, { "main.js": "same", "old/gone.js": "g", ".cache/x": "c", "gpui-kit.d.ts": "t", "jsconfig.json": "{}" });
  assert.equal(run({ ...s.base, command: "install", prune: true }), 0);
  assert.equal(s.has(s.base.liveDir, "old/gone.js"), false);
  assert.equal(s.has(s.base.liveDir, "old"), false, "the emptied folder goes too");
  for (const kept of [".cache/x", "gpui-kit.d.ts", "jsconfig.json", "main.js"]) assert.equal(s.has(s.base.liveDir, kept), true, kept);
  assert.equal(s.read(path.join(s.base.backupRoot, BACKUP), "old/gone.js"), "g");
});

test("install into a Herdr home without the mod creates it; nothing to back up", () => {
  const s = setup({ "main.js": "new", ".tests/a.test.mjs": "t" }, null);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  assert.equal(s.read(s.base.liveDir, ".tests/a.test.mjs"), "t");
  assert.deepEqual(fs.readdirSync(s.base.backupRoot), [LEDGER], "no backup folder: only the ledger");
});

test("pull brings live changes back, backing up the repo's versions; refuses when not installed", () => {
  const s = setup({ "main.js": "repo", "repo-only.js": "r" }, { "main.js": "live", "new.js": "n" });
  assert.equal(run({ ...s.base, command: "pull" }), 0);
  assert.equal(s.read(s.base.repoDir, "main.js"), "live");
  assert.equal(s.read(s.base.repoDir, "new.js"), "n");
  assert.equal(s.read(s.base.repoDir, "repo-only.js"), "r");
  assert.equal(s.read(path.join(s.base.backupRoot, "demo-pull-20261117-190005"), "main.js"), "repo");
  const none = setup({ "main.js": "repo" }, null);
  assert.equal(run({ ...none.base, command: "pull" }), 2);
});

// --- versions: the stamp, the refusal of a dirty tree, the ledger ---
const ledgerOf = (s) => readLedger(path.join(s.base.backupRoot, LEDGER));

test("install stamps the live mod: name, version, commit, digest of the installed files, time", () => {
  const s = setup({ "main.js": "new", "lib/a.js": "a", [STAMP]: "{\"version\":\"9.9.9\",\"commit\":\"fffffff\"}" }, { "main.js": "old", ".cache/x": "c" });
  assert.equal(run({ ...s.base, command: "install" }), 0);
  const stamp = readStamp(s.base.liveDir);
  assert.deepEqual(stamp, { name: "demo", version: "1.0.3", commit: CLEAN.commit, short: "aaaaaaa", digest: digestOf(s.base.liveDir), installedAt: "2026-11-17T19:00:05.000Z" });
  assert.match(stamp.digest, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(JSON.parse(s.read(s.base.liveDir, STAMP)), stamp, "plain JSON data");
  assert.equal(s.has(s.base.liveDir, STAMP_TEMP), false, "no temporary file left");
  assert.equal(readStamp(s.base.repoDir).version, "9.9.9", "a stamp in the repo is never copied over the live one");
  assert.ok(s.out.some((l) => /^stamped demo 1\.0\.3 \(aaaaaaa\);/.test(l)));
  const { entries } = ledgerOf(s);
  assert.deepEqual(entries, [{ time: "2026-11-17T19:00:05.000Z", mod: "demo", version: "1.0.3", commit: CLEAN.commit, digest: stamp.digest,
    previousVersion: null, previousCommit: null, backup: path.join(s.base.backupRoot, BACKUP) }]);
});

test("status ignores the stamp when comparing, shows both versions, and says when the installed files changed", () => {
  const s = setup({ "main.js": "new" }, null);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  s.out.length = 0;
  assert.equal(run({ ...s.base, command: "status", version: () => ({ ...CLEAN, version: "1.0.4", short: "bbbbbbb" }) }), 0);
  assert.ok(s.out.includes("repo version:      demo 1.0.4 (bbbbbbb), clean"), s.out.join("\n"));
  assert.ok(s.out.includes("installed version: demo 1.0.3 (aaaaaaa), installed 2026-11-17T19:00:05.000Z"));
  assert.ok(s.out.includes("same 1, changed 0, only in repo 0, only live 0"), "the stamp is not a difference");
  assert.ok(!s.out.some((l) => /no longer match/.test(l)));
  fs.writeFileSync(path.join(s.base.liveDir, "main.js"), "edited live");
  s.out.length = 0;
  run({ ...s.base, command: "status" });
  assert.ok(s.out.some((l) => /installed files no longer match the stamp's digest/.test(l)));
  fs.writeFileSync(path.join(s.base.liveDir, "main.js"), "new");
  fs.mkdirSync(path.join(s.base.liveDir, ".cache"), { recursive: true });
  fs.writeFileSync(path.join(s.base.liveDir, ".cache", "logo.png"), "runtime");
  s.out.length = 0;
  run({ ...s.base, command: "status" });
  assert.ok(!s.out.some((l) => /no longer match/.test(l)), "runtime files don't count");
});

test("status of a mod with no stamp, a damaged stamp, or a version that can't be counted says so", () => {
  const s = setup({ "main.js": "x" }, { "main.js": "x" });
  assert.equal(run({ ...s.base, command: "status", version: () => { throw new Error("no deliverable demo"); } }), 0);
  assert.ok(s.out.includes("repo version:      unknown (no deliverable demo)"));
  assert.ok(s.out.some((l) => /^installed version: none \(no stamp/.test(l)));
  fs.writeFileSync(path.join(s.base.liveDir, STAMP), "{broken");
  s.out.length = 0;
  run({ ...s.base, command: "status" });
  assert.ok(s.out.some((l) => /^installed version: unreadable/.test(l)));
  assert.equal(run({ ...s.base, command: "install" }), 0, "a damaged stamp is replaced");
  assert.equal(ledgerOf(s).entries[0].previousVersion, null);
  assert.equal(readStamp(s.base.liveDir).version, "1.0.3");
});

test("a later install replaces the stamp and records the previous version and the backup", () => {
  const s = setup({ "main.js": "v1" }, null);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  fs.writeFileSync(path.join(s.base.repoDir, "main.js"), "v2");
  const later = { ...s.base, now: new Date("2026-11-18T08:00:00Z"), version: () => ({ ...CLEAN, version: "1.0.4", commit: "b".repeat(40), short: "bbbbbbb" }) };
  assert.equal(run({ ...later, command: "install" }), 0);
  assert.equal(readStamp(s.base.liveDir).version, "1.0.4");
  assert.equal(readStamp(s.base.liveDir).commit, "b".repeat(40));
  const { entries } = ledgerOf(s);
  assert.equal(entries.length, 2);
  assert.equal(entries[1].previousVersion, "1.0.3");
  assert.equal(entries[1].previousCommit, CLEAN.commit);
  assert.equal(entries[0].backup, null, "the first install replaced nothing");
  const backup = path.join(s.base.backupRoot, "demo-install-20261118-080000");
  assert.equal(entries[1].backup, backup);
  assert.equal(s.read(backup, "main.js"), "v1");
  assert.equal(s.has(backup, STAMP), false, "the backup holds the replaced files, as before");
  assert.ok(s.out.some((l) => /stamped demo 1\.0\.4 \(bbbbbbb\), replacing 1\.0\.3 \(aaaaaaa\)/.test(l)));
});

test("install refuses a dirty tree, a version it can't count and a shallow clone, changing nothing", () => {
  const cases = [
    [() => ({ ...CLEAN, clean: false, changes: 2 }), /demo has 2 uncommitted change\(s\).*never stamped as a clean version/],
    [() => { throw new Error("not a git checkout"); }, /can't be counted \(not a git checkout\)/],
    [() => ({ ...CLEAN, complete: false }), /shallow clone/],
  ];
  for (const [version, message] of cases) {
    const s = setup({ "main.js": "new", "added.js": "a" }, { "main.js": "old" });
    assert.equal(run({ ...s.base, command: "install", prune: true, version }), 2);
    assert.match(s.out.at(-1), new RegExp(`^ERR not installed: .*${message.source}`));
    assert.equal(s.read(s.base.liveDir, "main.js"), "old");
    assert.equal(s.has(s.base.liveDir, "added.js"), false);
    assert.equal(s.has(s.base.liveDir, STAMP), false);
    assert.deepEqual(fs.readdirSync(s.base.backupRoot), [], "no backup, no ledger");
  }
});

test("pull and --prune never touch the stamp on either side", () => {
  const s = setup({ "main.js": "repo", [STAMP]: "{\"version\":\"9.9.9\",\"commit\":\"fffffff\"}" }, null);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  const stamped = s.read(s.base.liveDir, STAMP);
  fs.writeFileSync(path.join(s.base.liveDir, "main.js"), "live");
  assert.equal(run({ ...s.base, command: "pull", prune: true }), 0);
  assert.equal(readStamp(s.base.repoDir).version, "9.9.9");
  assert.equal(s.read(s.base.repoDir, "main.js"), "live");
  fs.rmSync(path.join(s.base.repoDir, STAMP));
  assert.equal(run({ ...s.base, command: "install", prune: true }), 0);
  assert.equal(s.has(s.base.liveDir, STAMP), true, "a stamp only in the live mod is not pruned");
  assert.notEqual(s.read(s.base.liveDir, STAMP), stamped, "it is replaced by the new install's");
});

test("ledger prints the history newest first, for one mod or all, skipping lines that aren't entries", () => {
  const s = setup({ "main.js": "1" }, null);
  run({ ...s.base, command: "install" });
  fs.writeFileSync(path.join(s.base.repoDir, "main.js"), "2");
  run({ ...s.base, command: "install", now: new Date("2026-11-18T08:00:00Z"), version: () => ({ ...CLEAN, version: "1.0.4", commit: "b".repeat(40), short: "bbbbbbb" }) });
  assert.equal(run({ ...s.base, mod: "other", command: "install" }), 0, s.out.join("\n"));
  fs.appendFileSync(path.join(s.base.backupRoot, LEDGER), "not json\n");
  s.out.length = 0;
  assert.equal(run({ ...s.base, mod: undefined, command: "ledger" }), 0);
  const lines = s.out.filter((l) => /^ {2}2026-/.test(l));
  assert.equal(lines.length, 3, s.out.join("\n"));
  assert.match(lines[0], /other 1\.0\.3 \(aaaaaaa\) {2}was 1\.0\.4 \(bbbbbbb\)/, "same live folder in this fixture: its stamp was demo's");
  assert.match(lines[1], /^ {2}2026-11-18T08:00:00\.000Z {2}demo 1\.0\.4 \(bbbbbbb\) {2}was 1\.0\.3 \(aaaaaaa\) {2}backup: .*demo-install-20261118-080000$/);
  assert.match(lines[2], /demo 1\.0\.3 \(aaaaaaa\) {2}was no stamp {2}backup: none/);
  assert.ok(s.out.includes("  1 line(s) that are not entries were skipped"));
  s.out.length = 0;
  assert.equal(run({ ...s.base, command: "ledger", mod: "demo" }), 0);
  assert.equal(s.out.filter((l) => /^ {2}2026-/.test(l)).length, 2);
  const empty = setup({ "main.js": "1" }, null);
  assert.equal(run({ ...empty.base, mod: undefined, command: "ledger" }), 0);
  assert.ok(empty.out.includes("  no installs recorded"));
});

test("the command line: ledger follows HERDR_MODS_BACKUPS, and never reads the real Herdr home", () => {
  const backups = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-ledger-"));
  fs.writeFileSync(path.join(backups, LEDGER), `${JSON.stringify({ time: "2026-11-17T19:00:05.000Z", mod: "demo", version: "1.0.3", commit: CLEAN.commit, digest: "sha256:0", previousVersion: null, previousCommit: null, backup: null })}\n`);
  const script = fileURLToPath(new URL("./sync.mjs", import.meta.url));
  const env = { ...process.env, HERDR_MODS_BACKUPS: backups, HERDR_APP_HOME: path.join(backups, "no-home") };
  const r = spawnSync(process.execPath, [script, "ledger", "demo"], { env, encoding: "utf8" });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, new RegExp(`ledger: ${path.join(backups, LEDGER).replace(/[\\.]/g, "\\$&")}`));
  assert.match(r.stdout, /demo 1\.0\.3 \(aaaaaaa\)/);
  const bad = spawnSync(process.execPath, [script, "ledger", "--prune"], { env, encoding: "utf8" });
  assert.equal(bad.status, 2);
});

test("end to end on a scratch git repository: the counted version is stamped; an edit blocks the next install", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-e2e-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false", "-c", "tag.gpgsign=false",
      "-c", "core.hooksPath=", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8" });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout.trim();
  };
  const write = (f, text) => { fs.mkdirSync(path.dirname(path.join(dir, f)), { recursive: true }); fs.writeFileSync(path.join(dir, f), text); };
  git("init", "-q", "-b", "main");
  write("project.json", JSON.stringify({ deliverables: [{ name: "demo", folders: ["demo"], tagPrefix: "demo-v" }] }));
  write("demo/mods/demo/main.js", "1");
  git("add", "-A"); git("commit", "-q", "-m", "one");
  git("tag", "demo-v2.1.0");
  write("demo/mods/demo/main.js", "2");
  git("add", "-A"); git("commit", "-q", "-m", "two");
  const head = git("rev-parse", "HEAD");
  const s = setup({ "unused.js": "" }, null);
  const base = { ...s.base, repoDir: path.join(dir, "demo", "mods", "demo"), version: (mod) => repoVersion(mod, dir) };
  assert.equal(run({ ...base, command: "install" }), 0, s.out.join("\n"));
  const stamp = readStamp(base.liveDir);
  assert.equal(stamp.version, "2.1.1");
  assert.equal(stamp.commit, head);
  assert.equal(s.read(base.liveDir, "main.js"), "2");
  write("demo/mods/demo/main.js", "3, not committed");
  assert.equal(run({ ...base, command: "install" }), 2);
  assert.equal(s.read(base.liveDir, "main.js"), "2");
  assert.equal(readStamp(base.liveDir).version, "2.1.1");
});

test("the stamp an install writes is the data both mods read: their own parser gives its label", async () => {
  const s = setup({ "main.js": "x" }, null);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  const text = s.read(s.base.liveDir, STAMP);
  for (const [mod, name] of [["quotr", "Quotr"], ["roster", "Roster"]]) {
    const { parseStamp, versionLabel, STAMP_FILE } = await import(`../${mod}/mods/${mod}/installed.js`);
    assert.equal(STAMP_FILE, STAMP);
    assert.equal(versionLabel(parseStamp(text), name).text, `${name} 1.0.3 (aaaaaaa)`);
  }
});

// --- a failed install: nothing half-done, nothing unrecorded ---
// What a folder holds, file by file (hidden files too), to compare before and after.
function snapshot(dir) {
  const out = {};
  const walk = (rel) => {
    const abs = path.join(dir, rel);
    if (!fs.existsSync(abs)) return;
    for (const e of fs.readdirSync(abs, { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) { out[`${r}/`] = "dir"; walk(r); } else out[r] = fs.readFileSync(path.join(dir, r), "utf8");
    }
  };
  walk("");
  return out;
}
const failAt = (step, file = null) => (at, f) => {
  if (at === step && (file === null || f === file)) throw Object.assign(new Error(`EACCES: permission denied (${at})`), { code: "EACCES" });
};
const PREVIOUS = JSON.stringify({ name: "demo", version: "1.0.2", commit: "c".repeat(40), short: "ccccccc", digest: "sha256:old", installedAt: "2026-11-01T00:00:00.000Z" });

test("a failure at any step after the live mod starts to change puts every file and the stamp back, and records nothing", () => {
  const steps = [["backups-root"], ["ledger-open"], ["stamp-temp"], ["backup"], ["copy", "main.js"], ["copy", "lib/new.js"],
    ["prune", "old/gone.js"], ["stamp-rename"], ["ledger-append"]];
  for (const [step, file] of steps) {
    const s = setup({ "main.js": "new", "lib/new.js": "n" },
      { "main.js": "old", "old/gone.js": "g", [STAMP]: PREVIOUS, ".cache/x": "c", "gpui-kit.d.ts": "t" });
    fs.writeFileSync(path.join(s.base.backupRoot, LEDGER), "{\"mod\":\"demo\",\"version\":\"1.0.2\"}\n");
    const live = snapshot(s.base.liveDir), ledger = s.read(s.base.backupRoot, LEDGER);
    const what = `${step}${file ? ` ${file}` : ""}`;
    assert.equal(run({ ...s.base, command: "install", prune: true, fault: failAt(step, file) }), 1, what);
    assert.deepEqual(snapshot(s.base.liveDir), live, `${what}: the live mod is as it was, stamp included`);
    assert.equal(s.read(s.base.backupRoot, LEDGER), ledger, `${what}: no ledger line`);
    assert.ok(s.out.some((l) => l.startsWith(`ERR install failed at`) && l.includes("EACCES")), what);
    assert.ok(s.out.some((l) => /^ERR the live mod is back as it was \(1\.0\.2, ccccccc\); nothing was recorded$/.test(l)), `${what}: ${s.out.join(" | ")}`);
    assert.ok(!s.out.some((l) => /^stamped/.test(l)), what);
  }
});

test("a first install with only added files that fails comes back to no mod, no ledger, no backups folder", () => {
  for (const [step, file] of [["live-root"], ["stamp-temp"], ["copy", "b.js"], ["stamp-rename"], ["ledger-append"]]) {
    const s = setup({ "a.js": "a", "b.js": "b", "deep/c.js": "c" }, null);
    const backupRoot = path.join(s.base.backupRoot, "not-yet");
    assert.equal(run({ ...s.base, backupRoot, command: "install", fault: failAt(step, file) }), 1, step);
    assert.equal(fs.existsSync(s.base.liveDir), false, `${step}: the live folder it created is gone`);
    assert.equal(fs.existsSync(backupRoot), false, `${step}: so is the backups folder and its empty ledger`);
  }
  // An existing live mod, only added files, no backup made: they are removed again.
  const s = setup({ "main.js": "same", "new.js": "n", "sub/new2.js": "n2" }, { "main.js": "same" });
  const live = snapshot(s.base.liveDir);
  assert.equal(run({ ...s.base, command: "install", fault: failAt("ledger-append") }), 1);
  assert.deepEqual(snapshot(s.base.liveDir), live);
  assert.deepEqual(fs.readdirSync(s.base.backupRoot), [], "the empty ledger it created is gone too");
});

test("real failures, not injected: an unwritable ledger, a blocked stamp destination, a backups root that is a file", () => {
  // The ledger is a folder: it can't be opened for append, so nothing in the live mod changes.
  let s = setup({ "main.js": "new" }, { "main.js": "old", [STAMP]: PREVIOUS });
  fs.mkdirSync(path.join(s.base.backupRoot, LEDGER));
  let live = snapshot(s.base.liveDir);
  assert.equal(run({ ...s.base, command: "install" }), 1);
  assert.deepEqual(snapshot(s.base.liveDir), live);
  // stamp.json is a folder: the rename fails after the copy; the copy is undone.
  s = setup({ "main.js": "new", "added.js": "a" }, { "main.js": "old" });
  fs.mkdirSync(path.join(s.base.liveDir, STAMP));
  fs.writeFileSync(path.join(s.base.liveDir, STAMP, "x"), "blocker");
  live = snapshot(s.base.liveDir);
  assert.equal(run({ ...s.base, command: "install" }), 1);
  assert.deepEqual(snapshot(s.base.liveDir), live);
  assert.equal(readLedger(path.join(s.base.backupRoot, LEDGER)).entries.length, 0);
  // The backups root is a file.
  s = setup({ "main.js": "new" }, { "main.js": "old" });
  const blocked = path.join(s.base.backupRoot, "file");
  fs.writeFileSync(blocked, "not a folder");
  live = snapshot(s.base.liveDir);
  assert.equal(run({ ...s.base, backupRoot: blocked, command: "install" }), 1);
  assert.deepEqual(snapshot(s.base.liveDir), live);
});

// --- the ledger line: whole, or not at all ---
const OLD_LEDGER = `${JSON.stringify({ time: "2026-11-01T00:00:00.000Z", mod: "demo", version: "1.0.2", commit: "c".repeat(40) })}\n`;
// fs.writeSync's shape, misbehaving on purpose: it really writes, then stops or throws.
const partialThenThrow = (bytes) => (fd, buf, off, len, pos) => {
  fs.writeSync(fd, buf, off, Math.min(len, bytes), pos);
  throw Object.assign(new Error("EIO: i/o error, write"), { code: "EIO" });
};
const shortWrites = (chunk) => (fd, buf, off, len, pos) => fs.writeSync(fd, buf, off, Math.min(len, chunk), pos);
const stallsAfter = (bytes) => { let calls = 0; return (fd, buf, off, len, pos) => (calls++ ? 0 : fs.writeSync(fd, buf, off, Math.min(len, bytes), pos)); };

test("a ledger write that puts some characters and then fails is cut back: the ledger is byte for byte as it was", () => {
  for (const existing of [true, false]) {
    for (const [what, writeSync] of [["partial, then throws", partialThenThrow(19)], ["stops making progress", stallsAfter(19)]]) {
      const s = setup({ "main.js": "new", "added.js": "a" }, { "main.js": "old", [STAMP]: PREVIOUS });
      const ledgerFile = path.join(s.base.backupRoot, LEDGER);
      if (existing) fs.writeFileSync(ledgerFile, OLD_LEDGER);
      const live = snapshot(s.base.liveDir);
      const label = `${existing ? "existing" : "new"} ledger, ${what}`;
      assert.equal(run({ ...s.base, command: "install", writeSync }), 1, label);
      if (existing) assert.equal(fs.readFileSync(ledgerFile, "utf8"), OLD_LEDGER, `${label}: byte for byte`);
      else assert.equal(fs.existsSync(ledgerFile), false, `${label}: the ledger it created is gone`);
      assert.deepEqual(snapshot(s.base.liveDir), live, `${label}: live mod as it was`);
      assert.ok(s.out.some((l) => /^ERR install failed at "append to the ledger"/.test(l)), label);
      assert.ok(s.out.some((l) => /^ERR the live mod is back as it was/.test(l)), `${label}: ${s.out.join(" | ")}`);
      assert.ok(!s.out.some((l) => /^stamped/.test(l)), `${label}: never reported as recorded`);
    }
  }
});

test("short writes go on until the whole line is written, and only then is the install reported", () => {
  for (const existing of [true, false]) {
    const s = setup({ "main.js": "new" }, { "main.js": "old" });
    const ledgerFile = path.join(s.base.backupRoot, LEDGER);
    if (existing) fs.writeFileSync(ledgerFile, OLD_LEDGER);
    let calls = 0;
    const seven = shortWrites(7);
    assert.equal(run({ ...s.base, command: "install", writeSync: (...a) => { calls++; return seven(...a); } }), 0);
    assert.ok(calls > 10, "it took many short writes");
    const text = fs.readFileSync(ledgerFile, "utf8");
    if (existing) assert.ok(text.startsWith(OLD_LEDGER), "the old lines are untouched");
    const { entries, bad } = readLedger(ledgerFile);
    assert.equal(bad, 0);
    assert.equal(entries.at(-1).version, "1.0.3");
    assert.equal(entries.at(-1).digest, readStamp(s.base.liveDir).digest);
    assert.ok(text.endsWith("\n"));
    assert.ok(s.out.some((l) => /^stamped demo 1\.0\.3/.test(l)));
  }
});

test("an old damaged ledger never blocks an install: a cut-off last line is skipped with a note, the new one starts its own line", () => {
  const s = setup({ "main.js": "new" }, { "main.js": "old" });
  const ledgerFile = path.join(s.base.backupRoot, LEDGER);
  fs.writeFileSync(ledgerFile, `${OLD_LEDGER}{"time":"2026-11-02T00:00:00.000Z","mod":"de`);
  assert.equal(run({ ...s.base, command: "install" }), 0);
  const { entries, bad } = readLedger(ledgerFile);
  assert.equal(bad, 1, "the fragment");
  assert.deepEqual(entries.map((e) => e.version), ["1.0.2", "1.0.3"]);
  s.out.length = 0;
  assert.equal(run({ ...s.base, command: "ledger" }), 0);
  assert.ok(s.out.includes("  1 line(s) that are not entries were skipped"));
  assert.ok(s.out.some((l) => /demo 1\.0\.3 \(aaaaaaa\)/.test(l)));
  // A rollback on such a ledger also leaves it exactly as it was.
  const before = fs.readFileSync(ledgerFile, "utf8") + "{\"cut";
  fs.writeFileSync(ledgerFile, before);
  fs.writeFileSync(path.join(s.base.repoDir, "main.js"), "newer");
  assert.equal(run({ ...s.base, command: "install", writeSync: partialThenThrow(5) }), 1);
  assert.equal(fs.readFileSync(ledgerFile, "utf8"), before);
});

test("the stamp is computed before the copy and matches what the install leaves; the temporary file never shows", () => {
  const s = setup({ "main.js": "new", "lib/a.js": "a" }, { "main.js": "old", "local.js": "kept", "gone.js": "g" });
  assert.equal(run({ ...s.base, command: "install" }), 0);
  assert.equal(readStamp(s.base.liveDir).digest, digestOf(s.base.liveDir), "without --prune, live-only files count");
  fs.writeFileSync(path.join(s.base.liveDir, STAMP_TEMP), "left over by a crash");
  s.out.length = 0;
  assert.equal(run({ ...s.base, command: "status" }), 0);
  assert.ok(!s.out.some((l) => l.includes(STAMP_TEMP)), "status ignores it");
  assert.equal(run({ ...s.base, command: "install", prune: true }), 0);
  assert.equal(readStamp(s.base.liveDir).digest, digestOf(s.base.liveDir), "with --prune");
  assert.equal(s.has(s.base.liveDir, STAMP_TEMP), false, "an install replaces a leftover");
});

// --- scripts/typecheck.mjs: which TypeScript diagnostics count ---
import { realErrors } from "./typecheck.mjs";

test("typecheck keeps real mistakes and drops what is noise in plain JavaScript", () => {
  const output = [
    "marketclock.js(54,5): error TS1117: An object literal cannot have multiple properties with the same name.",
    "dialog.js(12,3): error TS2304: Cannot find name 'SESSION_LABELS'.",
    "main.js(9,10): error TS2305: Module '\"./quotes.js\"' has no exported member 'formatPrize'.",
    "main.js(40,7): error TS7006: Parameter 'cx' implicitly has an 'any' type.",
    "clockview.js(67,33): error TS2345: Argument of type 'string' is not assignable to parameter of type '`#${string}`'.",
    "main.js(165,35): error TS2339: Property 'assetIcon' does not exist on type 'Quotr'.",
    "",
  ].join("\n");
  assert.deepEqual(realErrors(output).map((l) => /TS\d+/.exec(l)[0]), ["TS1117", "TS2304", "TS2305"]);
  assert.deepEqual(realErrors(""), []);
});
