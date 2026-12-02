#!/usr/bin/env node
// Compare or copy one mod between this repository and the live Herdr app.
//
//   node scripts/sync.mjs status  <mod>            what differs (default; changes nothing)
//   node scripts/sync.mjs install <mod> [--prune]  repo → live: copy new and changed files
//   node scripts/sync.mjs pull    <mod> [--prune]  live → repo: copy new and changed files
//   node scripts/sync.mjs ledger  [<mod>]          every stamped install, newest first
//
// Repo side: <repo>/<mod>/mods/<mod>/. Live side: $HERDR_APP_HOME/mods/<mod>/, else
// ~/.config/herdr-app/mods/<mod>/ (Herdr's home on every platform).
// Files that exist only at the destination are listed and left alone, unless --prune is given.
// Every file overwritten or pruned is first copied to .backups/<mod>-<command>-<time>/ in this
// repo (ignored by git), or under $HERDR_MODS_BACKUPS.
// Never touches Herdr's runtime files (gpui-kit.d.ts, jsconfig.json, .cache/) on either side.
// Herdr reloads a mod whenever a non-hidden file in its folder is saved, so `install` takes effect at once.
//
// Versions: `install` counts the mod's version at this checkout's HEAD with scripts/version.mjs and
// refuses when the mod's folders have uncommitted changes: a dirty tree is never stamped as a clean
// version. It writes STAMP (JSON: name, version, commit, a digest of the installed files, the time)
// into the live mod, replacing the one there, and appends one line to LEDGER beside the backups.
// Before the live mod changes it prepares all of that: the backups root and the ledger (opened to
// write at its end), the stamp computed and written whole to a temporary file beside it, the previous stamp
// kept. If any later step fails, it puts the previous files and stamp back and says so. No command
// compares, copies or prunes STAMP; the repository carries none, so a mod copied from it says "dev".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { versions } from "./version.mjs";

export const STAMP = "stamp.json";
// The stamp is written here first, then renamed over STAMP: it is replaced whole or not at all. Hidden, so
// Herdr doesn't reload the mod for it.
export const STAMP_TEMP = ".stamp.json.tmp";
export const LEDGER = "ledger.jsonl";
export const IGNORED = new Set(["gpui-kit.d.ts", "jsconfig.json", ".cache", STAMP, STAMP_TEMP]);
export const COMMANDS = ["status", "install", "pull", "ledger"];
const USAGE = "usage: node scripts/sync.mjs status|install|pull <mod> [--prune]  |  ledger [<mod>]";
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export function liveHome(env = process.env) {
  return env.HERDR_APP_HOME || path.join(os.homedir(), ".config", "herdr-app");
}

/** Relative paths of the files under `dir`, skipping Herdr's runtime files and the stamp at the top level. */
export function listFiles(dir) {
  const out = [];
  const walk = (rel) => {
    for (const entry of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      if (!rel && IGNORED.has(entry.name)) continue;
      const r = rel ? `${rel}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(r);
      else if (entry.isFile()) out.push(r);
    }
  };
  if (fs.existsSync(dir)) walk("");
  return out.sort();
}

const hash = (file) => crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");

/** { changed, onlyFrom, onlyTo, same } between two folders. */
export function compare(from, to) {
  const a = new Set(listFiles(from));
  const b = new Set(listFiles(to));
  const result = { changed: [], onlyFrom: [], onlyTo: [], same: [] };
  for (const f of a) {
    if (!b.has(f)) result.onlyFrom.push(f);
    else (hash(path.join(from, f)) === hash(path.join(to, f)) ? result.same : result.changed).push(f);
  }
  for (const f of b) if (!a.has(f)) result.onlyTo.push(f);
  return result;
}

/** "sha256:<hex>" over every file listFiles() sees in `dir`: never the stamp, the cache or Herdr's files. */
export function digestOf(dir) {
  const all = crypto.createHash("sha256");
  for (const f of listFiles(dir)) all.update(`${hash(path.join(dir, f))}  ${f}\n`);
  return `sha256:${all.digest("hex")}`;
}

/** The stamp's text: one JSON object, which the mod reads as data (never as code). */
export function stampText(record) {
  return `${JSON.stringify(record, null, 2)}\n`;
}

/** The stamp in `dir`: its object; null when there is none; { unreadable: true } when damaged. */
export function readStamp(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, STAMP), "utf8"); } catch { return null; }
  let value;
  try { value = JSON.parse(text); } catch { return { unreadable: true }; }
  if (!value || typeof value !== "object" || Array.isArray(value) || typeof value.version !== "string" || typeof value.commit !== "string") return { unreadable: true };
  return value;
}

/** The digest `liveDir` will have once the install is done (digestOf's format), computed before it changes. */
export function plannedDigest(repoDir, liveDir, diff, pruned) {
  const sources = new Map();
  for (const f of listFiles(repoDir)) sources.set(f, path.join(repoDir, f));
  for (const f of diff.onlyTo) if (!pruned.includes(f)) sources.set(f, path.join(liveDir, f));
  const all = crypto.createHash("sha256");
  for (const f of [...sources.keys()].sort()) all.update(`${hash(sources.get(f))}  ${f}\n`);
  return `sha256:${all.digest("hex")}`;
}

/** The ledger's entries, oldest first; lines that aren't entries are counted, not returned. */
export function readLedger(file) {
  let text = "";
  try { text = fs.readFileSync(file, "utf8"); } catch { return { entries: [], bad: 0 }; }
  const entries = [];
  let bad = 0;
  for (const line of text.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const entry = JSON.parse(line);
      if (entry && typeof entry.mod === "string" && typeof entry.version === "string") entries.push(entry); else bad++;
    } catch { bad++; }
  }
  return { entries, bad };
}

const short = (commit) => String(commit ?? "").slice(0, 7);

export function copyOver(from, to, files) {
  for (const f of files) {
    fs.mkdirSync(path.dirname(path.join(to, f)), { recursive: true });
    fs.copyFileSync(path.join(from, f), path.join(to, f));
  }
}

/** Removes `files` (relative paths) from `dir`, then any folders that left empty. */
export function removeFiles(dir, files) {
  for (const f of files) {
    fs.rmSync(path.join(dir, f), { force: true });
    for (let d = path.dirname(f); d && d !== "."; d = path.dirname(d)) {
      try { fs.rmdirSync(path.join(dir, d)); } catch { break; } // not empty: stop
    }
  }
}

/** "20261117-190005" (UTC), for a backup folder's name. */
const stamp = (date) => date.toISOString().slice(0, 19).replace(/[-:]/g, "").replace("T", "-");

/** The repo's and the live copy's versions, for status and install. Returns { repo, error }. */
function reportVersions({ mod, liveDir, live, version, log }) {
  let repo = null, error = null;
  try { repo = version(mod); } catch (e) { error = e?.message ?? String(e); }
  const state = !repo ? "" : !repo.clean ? `, dirty: ${repo.changes} uncommitted change(s) in its folders`
    : repo.complete === false ? ", shallow clone: a lower bound" : ", clean";
  log(`repo version:      ${repo ? `${mod} ${repo.version} (${repo.short})${state}` : `unknown (${error})`}`);
  const installed = readStamp(liveDir);
  if (!installed) log(`installed version: ${live ? "none (no stamp: installed before versions, or copied by hand)" : "none"}`);
  else if (installed.unreadable) log(`installed version: unreadable (${STAMP} is damaged)`);
  else {
    log(`installed version: ${mod} ${installed.version} (${short(installed.commit)}), installed ${installed.installedAt ?? "at an unknown time"}`);
    if (installed.digest !== digestOf(liveDir)) log("  the installed files no longer match the stamp's digest: they changed after that install");
  }
  return { repo, error };
}

/**
 * One command against a pair of folders. Returns the exit code; prints through `log` / `fail`.
 * install: repo → live. pull: live → repo. Whatever is about to be overwritten or pruned at the
 * destination is first copied to <backupRoot>/<mod>-<command>-<time>/.
 * `version(mod)` gives the mod's version at the checkout's HEAD ({ version, commit, short, clean,
 * changes, complete }, as scripts/version.mjs counts it) or throws.
 */
export function run({ command, mod, prune = false, repoDir, liveDir, backupRoot, version, log = console.log, fail = console.error, now = new Date(), fault = () => {}, writeSync = fs.writeSync }) {
  if (!COMMANDS.includes(command)) { fail(`unknown command: ${command}\n${USAGE}`); return 2; }
  if (command === "ledger" && !mod) return printLedger({ backupRoot, log });
  if (!mod || !/^[a-z0-9][a-z0-9-]{0,40}$/.test(mod)) { fail(USAGE); return 2; }
  if (command === "ledger") return printLedger({ backupRoot, mod, log });
  if (!fs.existsSync(repoDir)) { fail(`no such mod in this repo: ${repoDir}`); return 2; }
  const live = fs.existsSync(liveDir);
  const diff = compare(repoDir, liveDir);
  log(`repo: ${repoDir}\nlive: ${liveDir}${live ? "" : " (not installed)"}`);
  const counted = command === "pull" ? null : reportVersions({ mod, liveDir, live, version, log });
  log(`same ${diff.same.length}, changed ${diff.changed.length}, only in repo ${diff.onlyFrom.length}, only live ${diff.onlyTo.length}`);
  for (const f of diff.changed) log(`  changed    ${f}`);
  for (const f of diff.onlyFrom) log(`  repo only  ${f}`);
  for (const f of diff.onlyTo) log(`  live only  ${f}`);
  if (command === "status") return 0;
  if (command === "pull" && !live) { fail("not installed: nothing to pull"); return 2; }

  if (command === "install") {
    const v = counted.repo;
    if (!v) { fail(`not installed: the version of ${mod} can't be counted (${counted.error})`); return 2; }
    if (!v.clean) { fail(`not installed: ${mod} has ${v.changes} uncommitted change(s) in its folders; commit them first (a dirty tree is never stamped as a clean version)`); return 2; }
    if (v.complete === false) { fail(`not installed: this is a shallow clone, so ${v.version} is only a lower bound; run git fetch --unshallow first`); return 2; }
    return installMod({ mod, prune, repoDir, liveDir, backupRoot, live, diff, v, log, fail, now, fault, writeSync });
  }
  // pull: live → repo, as before.
  const added = diff.onlyTo; // new in the repo
  const extra = diff.onlyFrom; // in the repo only
  const pruned = prune ? extra : [];
  const replaced = [...diff.changed, ...pruned];
  if (replaced.length) {
    const backup = path.join(backupRoot, `${mod}-${command}-${stamp(now)}`);
    copyOver(repoDir, backup, replaced);
    log(`backup of ${replaced.length} file(s) from the repo: ${backup}`);
  }
  copyOver(liveDir, repoDir, [...diff.changed, ...added]);
  removeFiles(repoDir, pruned);
  log(`pulled ${diff.changed.length + added.length} file(s), removed ${pruned.length}`);
  if (extra.length && !prune) {
    log(`${extra.length} file(s) exist only in the repo and were left alone; add --prune to remove them (they are backed up first)`);
  }
  return 0;
}

/**
 * install, as one undoable step. Prepared before the live mod changes: the backups root, the ledger
 * opened read-write at its end, the live folder, the stamp computed and written whole to STAMP_TEMP, the previous
 * stamp's text kept. Then: back up what will be overwritten or pruned, copy, prune, rename the stamp into
 * place, append the ledger line. If any step fails, every change is undone (copied files removed or
 * restored from the backup, pruned files restored, the previous stamp put back, a ledger line cut off, a
 * folder this install created removed) and the exit code is 1. `fault(step, file?)` runs before each write
 * so tests can make it fail; `writeSync` (fs.writeSync's shape) writes the ledger line, so tests can make
 * that write partial.
 */
function installMod({ mod, prune, repoDir, liveDir, backupRoot, live, diff, v, log, fail, now, fault, writeSync }) {
  const ledgerFile = path.join(backupRoot, LEDGER);
  const stampFile = path.join(liveDir, STAMP), tempFile = path.join(liveDir, STAMP_TEMP);
  const pruned = prune ? diff.onlyTo : [];
  const replaced = [...diff.changed, ...pruned];
  const backup = replaced.length ? path.join(backupRoot, `${mod}-install-${stamp(now)}`) : null;
  const done = { backupRoot: false, ledgerCreated: false, fd: null, ledgerSize: 0, liveCreated: false, temp: false,
    copied: [], removed: [], stampMoved: false, ledgerWritten: false };
  let previousText = null;
  try { previousText = fs.readFileSync(stampFile, "utf8"); } catch { previousText = null; }
  const previous = readStamp(liveDir);
  const was = previous && !previous.unreadable ? previous : null;
  const record = { name: mod, version: v.version, commit: v.commit, short: v.short, digest: null, installedAt: now.toISOString() };
  let step = "prepare";
  try {
    step = "create the backups folder";
    fault("backups-root");
    if (!fs.existsSync(backupRoot)) { fs.mkdirSync(backupRoot, { recursive: true }); done.backupRoot = true; }
    step = "open the ledger";
    fault("ledger-open");
    // Opened read-write, not for append: Windows can't truncate a handle opened for append, and the undo
    // must be able to cut a partly written line back. Created empty first when missing.
    done.ledgerCreated = !fs.existsSync(ledgerFile);
    if (done.ledgerCreated) fs.closeSync(fs.openSync(ledgerFile, "wx"));
    done.fd = fs.openSync(ledgerFile, "r+");
    done.ledgerSize = fs.fstatSync(done.fd).size;
    step = "create the live mod's folder";
    fault("live-root");
    if (!live) { fs.mkdirSync(liveDir, { recursive: true }); done.liveCreated = true; }
    step = "write the new stamp";
    record.digest = plannedDigest(repoDir, liveDir, diff, pruned);
    fault("stamp-temp");
    done.temp = true;
    fs.writeFileSync(tempFile, stampText(record));
    // Everything is ready: from here on the live mod changes.
    if (backup) {
      step = "back up the files it replaces";
      fault("backup");
      copyOver(liveDir, backup, replaced);
      log(`backup of ${replaced.length} file(s) from the live mod: ${backup}`);
    }
    step = "copy";
    for (const f of [...diff.changed, ...diff.onlyFrom]) {
      fault("copy", f);
      done.copied.push(f);
      copyOver(repoDir, liveDir, [f]);
    }
    step = "prune";
    for (const f of pruned) {
      fault("prune", f);
      done.removed.push(f);
      removeFiles(liveDir, [f]);
    }
    step = "put the stamp in place";
    fault("stamp-rename");
    fs.renameSync(tempFile, stampFile);
    done.temp = false; done.stampMoved = true;
    step = "append to the ledger";
    const entry = { time: record.installedAt, mod, version: record.version, commit: record.commit, digest: record.digest,
      previousVersion: was?.version ?? null, previousCommit: was?.commit ?? null, backup };
    fault("ledger-append");
    done.ledgerWritten = true;
    appendLine(done.fd, done.ledgerSize, `${JSON.stringify(entry)}\n`, writeSync);
  } catch (error) {
    const problems = undoInstall({ liveDir, backupRoot, ledgerFile, stampFile, tempFile, backup, previousText, diff, done });
    fail(`install failed at "${step}": ${error?.message ?? error}`);
    if (problems.length) {
      fail(`and the live mod could NOT be fully restored: ${problems.join("; ")}`);
      if (backup) fail(`the files it replaced are in ${backup}`);
    } else {
      fail(`the live mod is back as it was${was ? ` (${was.version}, ${short(was.commit)})` : ""}; nothing was recorded`);
    }
    return 1;
  } finally {
    if (done.fd !== null) try { fs.closeSync(done.fd); } catch { /* the line, if written, is written */ }
  }
  log(`installed ${diff.changed.length + diff.onlyFrom.length} file(s), removed ${pruned.length}`);
  if (diff.onlyTo.length && !prune) {
    log(`${diff.onlyTo.length} file(s) exist only live and were left alone; add --prune to remove them (they are backed up first)`);
  }
  log(`stamped ${mod} ${record.version} (${record.short})${was ? `, replacing ${was.version} (${short(was.commit)})` : ""}; recorded in ${ledgerFile}`);
  return 0;
}

/**
 * Writes `line` at the ledger's end (`size`), whole: a short write goes on with the rest; a write that makes
 * no progress or throws is a failure (the undo then cuts the file back to `size`). An old ledger whose last
 * line was cut short gets a newline first, so the new line is never glued to a fragment.
 */
export function appendLine(fd, size, line, writeSync = fs.writeSync) {
  let text = line;
  if (size > 0) {
    const last = Buffer.alloc(1);
    if (fs.readSync(fd, last, 0, 1, size - 1) === 1 && last[0] !== 0x0a) text = `\n${line}`;
  }
  const bytes = Buffer.from(text, "utf8");
  let written = 0;
  while (written < bytes.length) {
    const n = writeSync(fd, bytes, written, bytes.length - written, size + written);
    if (!(n > 0)) throw new Error(`the ledger write stopped after ${written} of ${bytes.length} bytes`);
    written += n;
  }
}

/** Undoes what installMod did, newest first. Returns what could not be undone (empty when all was). */
function undoInstall({ liveDir, backupRoot, ledgerFile, stampFile, tempFile, backup, previousText, diff, done }) {
  const problems = [];
  const attempt = (what, fn) => { try { fn(); } catch (e) { problems.push(`${what}: ${e?.message ?? e}`); } };
  if (done.ledgerWritten) attempt("cut the ledger line", () => fs.ftruncateSync(done.fd, done.ledgerSize));
  if (done.stampMoved) {
    attempt("put the previous stamp back", () => {
      if (previousText === null) fs.rmSync(stampFile, { force: true });
      else { fs.writeFileSync(tempFile, previousText); fs.renameSync(tempFile, stampFile); }
    });
  }
  if (done.temp || done.stampMoved) attempt("remove the temporary stamp", () => fs.rmSync(tempFile, { force: true }));
  const changed = new Set(diff.changed);
  for (const f of [...done.removed].reverse()) attempt(`restore ${f}`, () => copyOver(backup, liveDir, [f]));
  for (const f of [...done.copied].reverse()) {
    if (changed.has(f)) attempt(`restore ${f}`, () => copyOver(backup, liveDir, [f]));
    else attempt(`remove ${f}`, () => removeFiles(liveDir, [f]));
  }
  if (done.liveCreated) attempt("remove the live folder it created", () => { if (fs.existsSync(liveDir)) fs.rmdirSync(liveDir); });
  if (done.fd !== null && done.ledgerCreated) {
    attempt("remove the empty ledger it created", () => { fs.closeSync(done.fd); done.fd = null; fs.rmSync(ledgerFile, { force: true }); });
  }
  if (done.backupRoot && !backup) attempt("remove the backups folder it created", () => { if (fs.existsSync(backupRoot) && !fs.readdirSync(backupRoot).length) fs.rmdirSync(backupRoot); });
  return problems;
}

/** `ledger [<mod>]`: the stamped installs, newest first. */
export function printLedger({ backupRoot, mod = null, log = console.log }) {
  const file = path.join(backupRoot, LEDGER);
  const { entries, bad } = readLedger(file);
  const shown = entries.filter((e) => !mod || e.mod === mod).reverse();
  log(`ledger: ${file}`);
  if (!shown.length) log(`  no installs recorded${mod ? ` for ${mod}` : ""}`);
  for (const e of shown) {
    const was = e.previousVersion ? `${e.previousVersion} (${short(e.previousCommit)})` : "no stamp";
    log(`  ${e.time}  ${e.mod} ${e.version} (${short(e.commit)})  was ${was}  backup: ${e.backup ?? "none (nothing replaced)"}`);
    log(`      commit ${e.commit}  ${e.digest}`);
  }
  if (bad) log(`  ${bad} line(s) that are not entries were skipped`);
  return 0;
}

/** The mod's version at the checkout's HEAD, counted by scripts/version.mjs. */
export function repoVersion(mod, repo = REPO) {
  return versions({ repo, deliverable: mod }).deliverables[0];
}

function main(argv) {
  const flags = argv.filter((a) => a.startsWith("--"));
  const [command = "status", mod] = argv.filter((a) => !a.startsWith("--"));
  const unknown = flags.filter((f) => f !== "--prune" || command === "ledger");
  if (unknown.length) { console.error(`unknown option: ${unknown.join(" ")}\n${USAGE}`); return 2; }
  return run({
    command, mod, prune: flags.includes("--prune"),
    repoDir: path.join(REPO, mod ?? "", "mods", mod ?? ""),
    liveDir: path.join(liveHome(), "mods", mod ?? ""),
    backupRoot: process.env.HERDR_MODS_BACKUPS || path.join(REPO, ".backups"),
    version: (name) => repoVersion(name),
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exitCode = main(process.argv.slice(2));
