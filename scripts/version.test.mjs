// Tests for scripts/version.mjs (the factory's version script, copied unchanged) on scratch git repositories,
// and for this repository's own deliverables in project.json.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { EXIT, main, readDeliverables, versions } from "./version.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DELIVERABLES = [
  { name: "quotr", folders: ["quotr"], tagPrefix: "quotr-v" },
  { name: "roster", folders: ["roster"], tagPrefix: "roster-v" },
];

// A scratch repository with this repository's deliverables, neutral author, no global hooks or signing.
function scratchRepo(deliverables = DELIVERABLES) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-version-"));
  const git = (...args) => {
    const r = spawnSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", "-c", "commit.gpgsign=false",
      "-c", "tag.gpgsign=false", "-c", "core.hooksPath=", "-c", "core.autocrlf=false", ...args], { cwd: dir, encoding: "utf8" });
    if (r.status !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
    return r.stdout.trim();
  };
  git("init", "-q", "-b", "main");
  const write = (file, text) => { fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true }); fs.writeFileSync(path.join(dir, file), text); };
  const commit = (file, text) => { write(file, text); git("add", "-A"); git("commit", "-q", "-m", `change ${file}`); return git("rev-parse", "HEAD"); };
  write("project.json", JSON.stringify({ id: "sample", deliverables }, null, 2));
  return { dir, git, write, commit };
}

const byName = (result) => Object.fromEntries(result.deliverables.map((d) => [d.name, d]));

test("with no milestone the version counts every commit that touched the folders: 0.0.<count>", () => {
  const r = scratchRepo();
  r.commit("quotr/a.txt", "1");
  r.commit("quotr/a.txt", "2");
  r.commit("roster/b.txt", "1");
  r.commit("README.md", "elsewhere");
  const v = byName(versions({ repo: r.dir }));
  assert.equal(v.quotr.version, "0.0.2");
  assert.equal(v.roster.version, "0.0.1");
  assert.equal(v.quotr.milestone, null);
  assert.equal(v.quotr.clean, true);
  assert.equal(v.quotr.short, r.git("rev-parse", "--short", "HEAD"));
});

test("a milestone tag of the prefix starts the count; another prefix's tag never counts", () => {
  const r = scratchRepo();
  r.commit("quotr/a.txt", "1");
  r.commit("roster/b.txt", "1");
  r.git("tag", "quotr-v1.0.0");
  r.git("tag", "roster-vbad");
  r.git("tag", "other-v9.0.0");
  r.commit("quotr/a.txt", "2");
  r.commit("quotr/a.txt", "3");
  r.commit("roster/b.txt", "2");
  const v = byName(versions({ repo: r.dir }));
  assert.equal(v.quotr.version, "1.0.2");
  assert.equal(v.quotr.milestone, "quotr-v1.0.0");
  assert.equal(v.roster.version, "0.0.2", "roster-vbad is not a milestone");
  r.git("tag", "quotr-v1.1.0");
  assert.equal(byName(versions({ repo: r.dir })).quotr.version, "1.1.0", "the highest milestone wins");
});

test("an uncommitted or untracked file in the folders makes it dirty; elsewhere it does not", () => {
  const r = scratchRepo();
  r.commit("quotr/a.txt", "1");
  r.commit("roster/b.txt", "1");
  r.write("README.md", "outside");
  r.write("quotr/new.txt", "untracked");
  const v = byName(versions({ repo: r.dir }));
  assert.equal(v.quotr.clean, false);
  assert.equal(v.quotr.changes, 1);
  assert.equal(v.roster.clean, true);
});

test("--at reads an earlier commit and does not read the working tree", () => {
  const r = scratchRepo();
  const first = r.commit("quotr/a.txt", "1");
  r.commit("quotr/a.txt", "2");
  r.write("quotr/a.txt", "dirty");
  const v = byName(versions({ repo: r.dir, at: first }));
  assert.equal(v.quotr.version, "0.0.1");
  assert.equal(v.quotr.clean, null);
});

test("the command prints one line per deliverable, or names one; bad input gets its exit code", () => {
  const r = scratchRepo();
  r.commit("quotr/a.txt", "1");
  const out = [], err = [];
  const io = { out: (l) => out.push(l), err: (l) => err.push(l) };
  assert.equal(main(["--repo", r.dir], io), EXIT.OK);
  assert.equal(out.length, 2);
  assert.match(out[0], /^quotr 0\.0\.1 \([0-9a-f]{7,}\) clean$/);
  assert.match(out[1], /^roster 0\.0\.0 \([0-9a-f]{7,}\) clean$/);
  assert.equal(main(["--repo", r.dir, "--deliverable", "nope"], io), EXIT.MANIFEST);
  assert.equal(main(["--bogus"], io), EXIT.USAGE);
  const none = scratchRepo([]);
  none.commit("x.txt", "1");
  assert.equal(main(["--repo", none.dir], io), EXIT.MANIFEST, "a manifest without deliverables is refused");
  const notRepo = fs.mkdtempSync(path.join(os.tmpdir(), "herdr-mods-norepo-"));
  assert.equal(main(["--repo", notRepo, "--manifest", path.join(r.dir, "project.json")], io), EXIT.GIT);
});

test("this repository declares quotr and roster, and keeps its other manifest fields", () => {
  const text = fs.readFileSync(path.join(REPO, "project.json"), "utf8");
  assert.deepEqual(readDeliverables(text), DELIVERABLES);
  const manifest = JSON.parse(text);
  for (const key of ["schema", "version", "id", "displayName", "primary", "board", "repos", "herdr", "presentation"]) assert.ok(key in manifest, key);
});
