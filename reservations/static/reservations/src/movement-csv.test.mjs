import test from "node:test";
import assert from "node:assert/strict";
import { movementCsv } from "./movement-csv.mjs";
const config = { contractId: "CONTRACT" }, asset = { symbol: "USDC", contractId: "ASSET" }, history = { startLedger: 100, latestLedger: 200, more: true };
const movement = { id: "id", ledger: 150, at: "2026-12-10T20:00:00Z", direction: "in", amount: 900719925474099300n, from: "FROM", to: "TO", hash: "a".repeat(64), displayName: "PRIVATE NAME" };
test("CSV preserves exact token units, public receipts and partial-history scope", () => {
  const csv = movementCsv([movement], config, asset, history);
  assert.ok(csv.includes('"900719925474099300","7"'));
  assert.ok(csv.includes('"100","200","false"'));
  assert.ok(csv.includes("https://stellar.expert/explorer/testnet/tx/" + movement.hash));
  assert.ok(!csv.includes("PRIVATE NAME"));
});
test("CSV safely quotes embedded fields and neutralizes spreadsheet formulas", () => {
  const csv = movementCsv([{ ...movement, from: '=HYPERLINK("bad")' }], config, asset, history);
  assert.ok(csv.includes(`"'=HYPERLINK(""bad"")"`));
  assert.throws(() => movementCsv([{ ...movement, amount: -1n }], config, asset, history));
});
