#!/usr/bin/env node
// The version of each deliverable of a repository, computed from git: nobody types a version (coordinator/COMMON.md,
// The delivery rules, 10; the owner's decisions of 2026-11-28).
//   node version.mjs [--repo <checkout>] [--manifest <project.json>] [--deliverable <name>] [--at <commit>] [--json]
//
// The counting rule, for one deliverable (`name`, `folders`, `tagPrefix`, from the manifest's `deliverables`):
//   1. The commit is HEAD of the checkout, or --at <commit>.
//   2. Its milestone is the highest X.Y.Z among the tags named exactly <tagPrefix><X>.<Y>.<Z> (whole numbers, no
//      leading zero, nothing after) that are reachable from the commit. A tag of another prefix never counts.
//   3. The count is what `git rev-list --count <commit> ^<milestone tag> -- <folders>` prints: the commits reachable
//      from the commit and not from the milestone that change a file in one of the deliverable's folders, under git's
//      default history simplification (a merge counts only when it differs, in those folders, from every parent).
//      Folders are repository-relative and literal; "." is the whole repository.
//   4. The version is X.Y.<Z + count>: milestone 1.0.0 and 21 commits read 1.0.21. With no milestone tag reachable,
//      the count runs from the beginning of the history and the version is 0.0.<count>.
//   5. It is always shown with the short commit id: `herdr-agents 0.0.412 (6e1539c)`.
// What is said beside it, never hidden:
//   - clean or dirty: `git status` of the working tree, limited to the deliverable's folders, untracked files included
//     and ignored ones not. With --at the working tree is not read.
//   - a shallow checkout whose cut lies between the milestone (or the beginning) and the commit: the count misses what
//     was cut, so the version is a lower bound (`complete: false`). `git fetch --unshallow` makes it exact.
// Nothing is written: git runs with GIT_OPTIONAL_LOCKS=0, so `git status` does not even refresh the index.
//
// This file is meant to be copied unchanged into another repository: it imports nothing but Node and needs only git.
// It reads `deliverables` from the manifest with its own few lines, and refuses a manifest without them.
// Exit codes: 0 printed; 1 git failed (not a checkout, unknown commit); 2 usage; 3 the manifest has no usable
// deliverables, or none of that name.
import { spawnSync } from 'node:child_process';
import { readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

export const EXIT = Object.freeze({ OK: 0, GIT: 1, USAGE: 2, MANIFEST: 3 });
const USAGE = 'usage: node version.mjs [--repo <checkout>] [--manifest <project.json>] [--deliverable <name>] [--at <commit>] [--json]';
const MILESTONE = /^(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})$/;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,39}$/;

export class VersionError extends Error {
  constructor(message, code) { super(message); this.exitCode = code; }
}

// Git's own environment, minus whatever could point it at another repository, with no prompt and no optional lock.
export function gitEnv(env = process.env) {
  const out = {};
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined || /^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|ALTERNATE_OBJECT_DIRECTORIES|COMMON_DIR|NAMESPACE|CEILING_DIRECTORIES|DISCOVERY_ACROSS_FILESYSTEM|LITERAL_PATHSPECS|GLOB_PATHSPECS|NOGLOB_PATHSPECS|ICASE_PATHSPECS)$/i.test(key)) continue;
    out[key] = value;
  }
  out.GIT_OPTIONAL_LOCKS = '0';
  out.GIT_TERMINAL_PROMPT = '0';
  return out;
}

export function gitRunner(env = process.env) {
  const clean = gitEnv(env);
  return (cwd, args) => {
    const result = spawnSync('git', ['--literal-pathspecs', ...args], { cwd, env: clean, encoding: 'utf8', windowsHide: true, maxBuffer: 64 * 1024 * 1024, timeout: 60_000 });
    return { status: result.status ?? 1, stdout: result.stdout ?? '', stderr: result.stderr || (result.error ? String(result.error.message) : '') };
  };
}

function must(run, cwd, args, what) {
  const result = run(cwd, args);
  if (result.status !== 0) throw new VersionError(`${what}: git ${args.join(' ')} failed: ${result.stderr.trim().split(/\r?\n/)[0] || `exit ${result.status}`}`, EXIT.GIT);
  return result.stdout;
}

// The deliverables of a manifest: [{ name, folders, tagPrefix }], or a VersionError that says what is missing.
export function readDeliverables(text, where = 'project.json') {
  let manifest;
  try { manifest = JSON.parse(text); } catch (error) { throw new VersionError(`${where} is not JSON (${error.message})`, EXIT.MANIFEST); }
  const list = manifest?.deliverables;
  if (!Array.isArray(list) || list.length === 0) throw new VersionError(`${where} declares no deliverables: a version is counted per deliverable, so add "deliverables": [{ "name", "folders", "tagPrefix" }] to it`, EXIT.MANIFEST);
  const seen = new Set();
  return list.map((entry, index) => {
    const at = `${where}: deliverables[${index}]`;
    if (entry === null || typeof entry !== 'object' || Array.isArray(entry)) throw new VersionError(`${at} is not an object`, EXIT.MANIFEST);
    const { name, folders, tagPrefix } = entry;
    if (typeof name !== 'string' || !NAME.test(name)) throw new VersionError(`${at}.name must be 1-40 of A-Z a-z 0-9 . _ - starting with a letter or digit`, EXIT.MANIFEST);
    if (seen.has(name.toLowerCase())) throw new VersionError(`${at}.name ${name} is declared twice`, EXIT.MANIFEST);
    seen.add(name.toLowerCase());
    const folderOk = folder => typeof folder === 'string' && folder.length > 0 && !folder.startsWith('/') && !folder.endsWith('/') && !folder.includes('\\') && !/^[A-Za-z]:/.test(folder) && folder.split('/').every(part => part !== '' && part !== '..' && (part !== '.' || folder === '.'));
    if (!Array.isArray(folders) || folders.length === 0 || !folders.every(folderOk)) throw new VersionError(`${at}.folders must be a list of repository-relative folders with / separators ("." is the whole repository)`, EXIT.MANIFEST);
    if (typeof tagPrefix !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9._/-]{0,39}$/.test(tagPrefix)) throw new VersionError(`${at}.tagPrefix must be 1-40 of A-Z a-z 0-9 . _ / - starting with a letter or digit`, EXIT.MANIFEST);
    return { name, folders: [...folders], tagPrefix };
  });
}

const compare = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];

// The highest milestone tag of the prefix among the tags reachable from the commit: { tag, base: [x, y, z] } or null.
export function milestoneOf(tags, prefix) {
  let best = null;
  for (const tag of tags) {
    if (!tag.startsWith(prefix)) continue;
    const found = MILESTONE.exec(tag.slice(prefix.length));
    if (!found) continue;
    const base = found.slice(1, 4).map(Number);
    if (!best || compare(base, best.base) > 0) best = { tag, base };
  }
  return best;
}

export const formatVersion = (base, count) => `${base[0]}.${base[1]}.${base[2] + count}`;

// One deliverable's version at a commit of the checkout at `top`.
export function deliverableVersion({ run, top, commit, deliverable, tags, shallow, tree }) {
  const milestone = milestoneOf(tags, deliverable.tagPrefix);
  const range = milestone ? [commit, `^refs/tags/${milestone.tag}`] : [commit];
  const count = Number(must(run, top, ['rev-list', '--count', ...range, '--', ...deliverable.folders], deliverable.name).trim());
  const base = milestone ? milestone.base : [0, 0, 0];
  let complete = true;
  if (shallow.length) {
    const below = milestone ? must(run, top, ['rev-parse', '--verify', `refs/tags/${milestone.tag}^{commit}`], deliverable.name).trim() : null;
    const ancestor = (a, b) => run(top, ['merge-base', '--is-ancestor', a, b]).status === 0;
    complete = !shallow.some(cut => ancestor(cut, commit) && !(below && ancestor(cut, below)));
  }
  let changes = null;
  if (tree) {
    const status = must(run, top, ['status', '--porcelain=v1', '--untracked-files=all', '--', ...deliverable.folders], deliverable.name);
    changes = status.split(/\r?\n/).filter(Boolean).length;
  }
  return {
    name: deliverable.name,
    version: formatVersion(base, count),
    milestone: milestone?.tag ?? null,
    count,
    commit,
    short: null,
    clean: tree ? changes === 0 : null,
    changes,
    complete,
  };
}

// Every deliverable's version (or the one named) for the checkout at `repo`.
export function versions({ repo = process.cwd(), manifest = null, deliverable = null, at = null, env = process.env, run = gitRunner(env) } = {}) {
  const top = must(run, repo, ['rev-parse', '--show-toplevel'], `${repo} is not a git checkout`).trim();
  const file = manifest ? resolve(manifest) : join(top, 'project.json');
  let text;
  try { text = readFileSync(file, 'utf8'); } catch (error) { throw new VersionError(`cannot read the manifest ${file} (${error.code ?? error.message})`, EXIT.MANIFEST); }
  let list = readDeliverables(text, file);
  if (deliverable !== null) {
    const found = list.filter(item => item.name.toLowerCase() === deliverable.toLowerCase());
    if (!found.length) throw new VersionError(`${file} has no deliverable ${deliverable} (it has ${list.map(item => item.name).join(', ')})`, EXIT.MANIFEST);
    list = found;
  }
  const commit = must(run, top, ['rev-parse', '--verify', '--end-of-options', `${at ?? 'HEAD'}^{commit}`], at ? `no commit ${at}` : 'the checkout has no commit').trim();
  const short = must(run, top, ['rev-parse', '--short', commit], 'short id').trim();
  const tags = must(run, top, ['for-each-ref', '--merged', commit, '--format=%(refname:strip=2)', 'refs/tags/'], 'tags').split(/\r?\n/).filter(Boolean);
  let shallow = [];
  if (must(run, top, ['rev-parse', '--is-shallow-repository'], 'shallow').trim() === 'true') {
    const path = must(run, top, ['rev-parse', '--git-path', 'shallow'], 'shallow').trim();
    try { shallow = readFileSync(isAbsolute(path) ? path : join(top, path), 'utf8').split(/\r?\n/).filter(line => /^[0-9a-f]{40,64}$/.test(line)); } catch { shallow = []; }
  }
  const tree = at === null;
  return {
    repository: top,
    manifest: file,
    commit,
    short,
    shallow: shallow.length > 0,
    tree: tree ? 'read' : 'not read (--at)',
    deliverables: list.map(item => ({ ...deliverableVersion({ run, top, commit, deliverable: item, tags, shallow, tree }), short })),
  };
}

// One line per deliverable: `herdr-agents 0.0.412 (6e1539c) clean`.
export function formatLine(item) {
  const state = item.clean === null ? 'working tree not read (--at)' : item.clean ? 'clean' : `dirty: ${item.changes} changed file${item.changes === 1 ? '' : 's'} in its folders`;
  const cut = item.complete ? '' : ', shallow checkout: the count stops at the cut, so this is a lower bound';
  return `${item.name} ${item.version} (${item.short}) ${state}${cut}`;
}

export function main(argv = process.argv.slice(2), { out = line => process.stdout.write(`${line}\n`), err = line => process.stderr.write(`${line}\n`), env = process.env, run } = {}) {
  let values;
  try {
    ({ values } = parseArgs({ args: argv, strict: true, allowPositionals: false, options: {
      repo: { type: 'string' }, manifest: { type: 'string' }, deliverable: { type: 'string' }, at: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    } }));
  } catch (error) { err(`${error.message}\n${USAGE}`); return EXIT.USAGE; }
  if (values.help) { out(USAGE); return EXIT.OK; }
  for (const key of ['repo', 'manifest', 'deliverable', 'at']) if (values[key] === '') { err(`--${key} needs a value\n${USAGE}`); return EXIT.USAGE; }
  try {
    const result = versions({ repo: values.repo ?? process.cwd(), manifest: values.manifest ?? null, deliverable: values.deliverable ?? null, at: values.at ?? null, env, ...(run ? { run } : {}) });
    if (values.json) out(JSON.stringify(result, null, 2));
    else for (const item of result.deliverables) out(formatLine(item));
    return EXIT.OK;
  } catch (error) {
    if (!(error instanceof VersionError)) throw error;
    err(`version: ${error.message}`);
    return error.exitCode;
  }
}

// Run as a command, also through a link or a short name (realpath on both sides).
const self = fileURLToPath(import.meta.url);
const started = process.argv[1];
let direct = false;
if (started) {
  try { direct = realpathSync.native(started) === realpathSync.native(self); } catch { direct = import.meta.url === pathToFileURL(resolve(started)).href; }
}
if (direct) process.exitCode = main();
