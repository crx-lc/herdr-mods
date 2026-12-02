// The installed version in the Details dialog's footer: from stamp.js, or "dev" in a checkout.
import test from "node:test";
import assert from "node:assert/strict";
import { versionLabel } from "../installed.js";
import PLACEHOLDER from "../stamp.js";
import { views, walk, element, theme, stampStub } from "./helpers/view-harness.mjs";

const STAMP = { name: "quotr", version: "1.0.6", commit: "1d42372".padEnd(40, "0"), short: "1d42372",
  digest: `sha256:${"0".repeat(64)}`, installedAt: "2026-12-02T16:05:09.000Z" };

test("a stamp reads as name, version and short commit; the tooltip has the full commit and the install time", () => {
  assert.deepEqual(versionLabel(STAMP, "Quotr"), {
    text: "Quotr 1.0.6 (1d42372)",
    tip: `Quotr 1.0.6, commit ${STAMP.commit}, installed 2026-12-02 16:05 UTC`,
  });
  assert.equal(versionLabel({ ...STAMP, installedAt: undefined }, "Quotr").tip, `Quotr 1.0.6, commit ${STAMP.commit}`);
});

test("no stamp, the repository's placeholder, or a damaged one says dev", () => {
  assert.equal(PLACEHOLDER, null, "the repository's stamp.js is the placeholder");
  for (const bad of [null, undefined, "1.0.6", [], {}, { ...STAMP, version: "one" }, { ...STAMP, version: 106 },
    { ...STAMP, commit: "not a commit" }, { ...STAMP, commit: null }, { ...STAMP, version: "1.0.6; drop" }]) {
    assert.equal(versionLabel(bad, "Quotr").text, "Quotr dev", JSON.stringify(bad));
  }
});

async function footer(stamp) {
  stampStub.value = stamp;
  try {
    const { DialogParts, ChartParts } = await views();
    const v = Object.create(DialogParts.prototype);
    for (const name of Object.getOwnPropertyNames(ChartParts.prototype)) if (name !== "constructor") v[name] = ChartParts.prototype[name];
    const credit = element("row").child("Logo by Sample ↗");
    Object.assign(v, { detail: { symbol: "SAMPLE", name: "Sample Inc.", price: 10, previousClose: 9, changePercent: 1, currency: "USD", timestamp: Date.now(), points: [], series: [] },
      range: "1D", hover: null, pending: new Set(), historyErrors: {}, extPending: false,
      assetIcon: () => element(), logoChoice: () => [credit], extendedParts: () => [], rangeTabs: () => element() });
    const dialog = v.detailView(theme);
    const row = walk(dialog).find((n) => n?.calls?.some?.(([k, id]) => k === "id" && id === "quotr-detail-footer"));
    return { dialog, row };
  } finally { stampStub.value = null; }
}

test("the dialog's last line is the logo credit with the version at its right end, small and dim", async () => {
  const { dialog, row } = await footer(STAMP);
  assert.ok(row, "the footer row exists");
  assert.equal(dialog.nodes.at(-1), row, "it is the dialog's last line");
  const [credit, version] = row.nodes;
  assert.ok(walk(credit).includes("Logo by Sample ↗"));
  assert.deepEqual(version.nodes, ["Quotr 1.0.6 (1d42372)"]);
  const calls = Object.fromEntries(version.calls.map(([k, ...a]) => [k, a]));
  assert.deepEqual(calls.text_size, [10.5]);
  assert.deepEqual(calls.text_color, ["dim"]);
  assert.ok("flex_none" in calls, "the version never squeezes the credit's line");
  assert.match(calls.tooltip[0], /commit 1d42372/);
});

test("a copy with no stamp shows Quotr dev in the same place", async () => {
  const { row } = await footer(null);
  assert.deepEqual(row.nodes[1].nodes, ["Quotr dev"]);
});
