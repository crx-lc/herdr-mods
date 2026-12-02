// What this copy says about its version, from stamp.js (no Herdr imports, so it can be tested).
// A stamp is { name, version, commit, short, digest, installedAt }, written by the repository's
// scripts/sync.mjs install; anything else (null in a checkout, a damaged file) reads as "dev".
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,10}$/;
const COMMIT = /^[0-9a-f]{7,64}$/;

/** { text, tip }: "Roster 0.0.15 (1d42372)" and when it was installed, or "Roster dev". */
export function versionLabel(stamp, name) {
  const ok = stamp && typeof stamp === "object" && typeof stamp.version === "string" && VERSION.test(stamp.version)
    && typeof stamp.commit === "string" && COMMIT.test(stamp.commit);
  if (!ok) return { text: `${name} dev`, tip: `${name} not installed by the repository's sync script: a checkout or a copy, so no version` };
  const at = typeof stamp.installedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(stamp.installedAt)
    ? `, installed ${stamp.installedAt.slice(0, 10)} ${stamp.installedAt.slice(11, 16)} UTC` : "";
  return { text: `${name} ${stamp.version} (${stamp.commit.slice(0, 7)})`, tip: `${name} ${stamp.version}, commit ${stamp.commit}${at}` };
}
