// What this copy says about its version (no Herdr imports, so it can be tested). The repository's
// scripts/sync.mjs install writes stamp.json into the installed mod: { name, version, commit, short,
// digest, installedAt }. It is read as text and parsed as JSON, never imported or run: a missing,
// unreadable, oversized or malformed file reads as "dev", and the mod works as it does without one.
export const STAMP_FILE = "stamp.json";
// A real stamp is about 250 characters; anything far larger is not one.
export const STAMP_MAX_CHARS = 4096;
const VERSION = /^\d{1,9}\.\d{1,9}\.\d{1,10}$/;
const COMMIT = /^[0-9a-f]{7,64}$/;

/** The stamp in `text`, or null for anything that isn't one. Never throws. */
export function parseStamp(text) {
  if (typeof text !== "string" || text.length > STAMP_MAX_CHARS) return null;
  let value;
  try { value = JSON.parse(text); } catch { return null; }
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  if (typeof value.version !== "string" || !VERSION.test(value.version)) return null;
  if (typeof value.commit !== "string" || !COMMIT.test(value.commit)) return null;
  return value;
}

/** { text, tip }: "Roster 0.0.15 (1d42372)" and when it was installed, or "Roster dev" without a stamp. */
export function versionLabel(stamp, name) {
  if (!stamp) return { text: `${name} dev`, tip: `${name} not installed by the repository's sync script: a checkout or a copy, so no version` };
  const at = typeof stamp.installedAt === "string" && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(stamp.installedAt)
    ? `, installed ${stamp.installedAt.slice(0, 10)} ${stamp.installedAt.slice(11, 16)} UTC` : "";
  return { text: `${name} ${stamp.version} (${stamp.commit.slice(0, 7)})`, tip: `${name} ${stamp.version}, commit ${stamp.commit}${at}` };
}

/**
 * The installed version, read once and shared by every copy (module scope in the view).
 * `read()` gives the stamp file's text or null (Herdr's readTextFile); `label` is null until it has
 * answered, then { text, tip }. `load(deadline)` races the read against the caller's timer: a read
 * that fails or times out reads as "dev" now and is tried again by the next load.
 */
export class InstalledVersion {
  constructor({ name, read }) {
    this.name = name;
    this.read = read;
    this.label = null;
    this.answered = false;
    this.pending = null;
  }

  load(deadline = (promise) => promise) {
    if (this.answered) return Promise.resolve(this.label);
    if (this.pending) return this.pending;
    this.pending = Promise.resolve()
      .then(() => deadline(Promise.resolve().then(() => this.read())))
      .then((text) => { this.answered = true; return parseStamp(text); }, () => null)
      .then((stamp) => { this.label = versionLabel(stamp, this.name); this.pending = null; return this.label; });
    return this.pending;
  }
}
