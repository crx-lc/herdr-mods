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
// version. After copying, it writes STAMP into the live mod (name, version, commit, a digest of the
// installed files, the time), replacing the one there, and appends one line to LEDGER beside the
// backups. No command compares or copies STAMP; the repository's copy is a placeholder (null) that
// makes a mod run from a checkout say "dev".
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { versions } from "./version.mjs";

export const STAMP = "stamp.js";
export const LEDGER = "ledger.jsonl";
export const IGNORED = new Set(["gpui-kit.d.ts", "jsconfig.json", ".cache", STAMP]);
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

/** The stamp's text: a module the mod imports, holding one JSON object on its `export default` line. */
export function stampText(record) {
  return "// Written by scripts/sync.mjs install; the next install replaces it. The repository's copy is null (\"dev\").\n"
    + `export default ${JSON.stringify(record)};\n`;
}

/** The stamp in `dir`: its object; null when there is none (or the placeholder); { unreadable: true } when damaged. */
export function readStamp(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, STAMP), "utf8"); } catch { return null; }
  const found = /^export default (.*);\s*$/m.exec(text);
  if (!found) return { unreadable: true };
  let value;
  try { value = JSON.parse(found[1]); } catch { return { unreadable: true }; }
  if (value === null) return null;
  if (typeof value !== "object" || Array.isArray(value) || typeof value.version !== "string" || typeof value.commit !== "string") return { unreadable: true };
  return value;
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
export function run({ command, mod, prune = false, repoDir, liveDir, backupRoot, version, log = console.log, fail = console.error, now = new Date() }) {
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

  const install = command === "install";
  if (install) {
    const v = counted.repo;
    if (!v) { fail(`not installed: the version of ${mod} can't be counted (${counted.error})`); return 2; }
    if (!v.clean) { fail(`not installed: ${mod} has ${v.changes} uncommitted change(s) in its folders; commit them first (a dirty tree is never stamped as a clean version)`); return 2; }
    if (v.complete === false) { fail(`not installed: this is a shallow clone, so ${v.version} is only a lower bound; run git fetch --unshallow first`); return 2; }
  }
  const previous = install ? readStamp(liveDir) : null;
  const [from, to] = install ? [repoDir, liveDir] : [liveDir, repoDir];
  const added = install ? diff.onlyFrom : diff.onlyTo; // new at the destination
  const extra = install ? diff.onlyTo : diff.onlyFrom; // at the destination only
  const pruned = prune ? extra : [];
  const replaced = [...diff.changed, ...pruned];
  let backup = null;
  if (replaced.length) {
    backup = path.join(backupRoot, `${mod}-${command}-${stamp(now)}`);
    copyOver(to, backup, replaced);
    log(`backup of ${replaced.length} file(s) from the ${install ? "live mod" : "repo"}: ${backup}`);
  }
  copyOver(from, to, [...diff.changed, ...added]);
  removeFiles(to, pruned);
  log(`${install ? "installed" : "pulled"} ${diff.changed.length + added.length} file(s), removed ${pruned.length}`);
  if (extra.length && !prune) {
    log(`${extra.length} file(s) exist only ${install ? "live" : "in the repo"} and were left alone; add --prune to remove them (they are backed up first)`);
  }
  if (install) {
    const v = counted.repo;
    const record = { name: mod, version: v.version, commit: v.commit, short: v.short, digest: digestOf(liveDir), installedAt: now.toISOString() };
    fs.writeFileSync(path.join(liveDir, STAMP), stampText(record));
    const was = previous && !previous.unreadable ? previous : null;
    const entry = { time: record.installedAt, mod, version: record.version, commit: record.commit, digest: record.digest,
      previousVersion: was?.version ?? null, previousCommit: was?.commit ?? null, backup };
    fs.mkdirSync(backupRoot, { recursive: true });
    const ledger = path.join(backupRoot, LEDGER);
    fs.appendFileSync(ledger, `${JSON.stringify(entry)}\n`);
    log(`stamped ${mod} ${record.version} (${record.short})${was ? `, replacing ${was.version} (${short(was.commit)})` : ""}; recorded in ${ledger}`);
  }
  return 0;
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
