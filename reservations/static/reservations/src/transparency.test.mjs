import test from "node:test";
import assert from "node:assert/strict";
import { Asset, Contract, Networks, nativeToScVal, scValToNative } from "@stellar/stellar-sdk";
import { testnetAsset, USDC_CONTRACT, USDC_ISSUER, XLM_CONTRACT } from "./assets.mjs";
import { ApartaReader } from "./chain-reader.mjs";
import { createHistory, decodeMovement, mergeMovements, movementFilters, nextHistoryPage } from "./movements.mjs";

const escrow = "CBANUFHV2ALZQPB3QYIAYLEBHMEQIZ4GEQDBOP5XSEFYTUU3AOUL766D";
const account = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const config = { network: "TESTNET", networkPassphrase: Networks.TESTNET, rpcUrl: "https://soroban-testnet.stellar.org", contractId: escrow, organizerAddress: account };
function transfer(overrides = {}) {
  return {
    id: "0000000000000000001-0000000001", type: "contract", ledger: 100, ledgerClosedAt: "2026-12-10T23:00:00Z",
    contractId: new Contract(USDC_CONTRACT), txHash: "a".repeat(64),
    topic: [nativeToScVal("transfer", { type: "symbol" }), nativeToScVal(account, { type: "address" }), nativeToScVal(escrow, { type: "address" }), nativeToScVal("USDC", { type: "string" })],
    value: nativeToScVal(10000000n, { type: "i128" }), ...overrides,
  };
}
test("USDC provenance is the Circle Testnet issuer, never a matching token name", () => {
  assert.equal(USDC_CONTRACT, "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA");
  assert.equal(testnetAsset(USDC_CONTRACT).symbol, "USDC");
  assert.equal(testnetAsset(XLM_CONTRACT).symbol, "XLM");
  assert.throws(() => testnetAsset(new Asset("USDC", account).contractId(Networks.TESTNET)));
  assert.throws(() => new ApartaReader({ ...config, networkPassphrase: Networks.PUBLIC }));
});
test("balance reads target the event token instead of silently querying native XLM", async () => {
  const reader = new ApartaReader(config);
  reader.read = async (method, args, contract) => {
    if (method === "event") return { organizer: account, asset: USDC_CONTRACT, deposit: 10000000n, capacity: 1, starts_at: 100n, closes_at: 200n, cancelled: false, pending: 1 };
    assert.equal(method, "balance");
    assert.equal(contract.contractId(), USDC_CONTRACT);
    assert.equal(scValToNative(args[0]), escrow);
    return 10000000n;
  };
  await assert.rejects(reader.balance(escrow));
  await reader.event();
  assert.equal(reader.asset.issuer, USDC_ISSUER);
  assert.equal(await reader.balance(escrow), 10000000n);
});
test("history filters cover both incoming and outgoing transfers of the exact asset", () => {
  const [filter] = movementFilters(USDC_CONTRACT, escrow);
  assert.deepEqual(filter.contractIds, [USDC_CONTRACT]);
  assert.equal(filter.topics.length, 4);
  assert.equal(filter.topics[0][1], nativeToScVal(escrow, { type: "address" }).toXDR("base64"));
  assert.equal(filter.topics[2][2], filter.topics[0][1]);
});
test("only successful escrow transfers become receipts, including map-valued amounts", () => {
  const incoming = decodeMovement(transfer(), USDC_CONTRACT, escrow);
  assert.equal(incoming.direction, "in");
  assert.equal(incoming.amount, 10000000n);
  const outgoing = transfer();
  [outgoing.topic[1], outgoing.topic[2]] = [outgoing.topic[2], outgoing.topic[1]];
  outgoing.value = nativeToScVal({ amount: 1n });
  assert.equal(decodeMovement(outgoing, USDC_CONTRACT, escrow).direction, "out");
  assert.equal(decodeMovement(outgoing, USDC_CONTRACT, escrow).amount, 1n);
  assert.equal(decodeMovement(transfer({ inSuccessfulContractCall: false }), USDC_CONTRACT, escrow), null);
  assert.equal(decodeMovement(transfer({ contractId: new Contract(XLM_CONTRACT) }), USDC_CONTRACT, escrow), null);
  assert.throws(() => decodeMovement(transfer({ txHash: "invalid" }), USDC_CONTRACT, escrow));
  assert.throws(() => decodeMovement(transfer({ value: nativeToScVal(-1n, { type: "i128" }) }), USDC_CONTRACT, escrow));
});
test("pagination preserves event identity and the original ledger boundary", async () => {
  const reader = new ApartaReader(config);
  reader.asset = testnetAsset(USDC_CONTRACT);
  let request;
  reader.server = { getEvents: async (value) => { request = value; return { events: [transfer(), transfer({ ledger: 201 })], cursor: "next" }; } };
  const first = await reader.movementPage({ startLedger: 90, endLedger: 201, throughLedger: 200 });
  assert.equal(first.movements.length, 1);
  assert.equal(first.more, false);
  await reader.movementPage({ cursor: "next", startLedger: 90, endLedger: 201, throughLedger: 200 });
  assert.equal(request.cursor, "next");
  assert.equal("startLedger" in request, false);
  assert.equal("endLedger" in request, false);
  const movement = first.movements[0];
  const merged = mergeMovements([movement], [movement, { ...movement, id: "second", ledger: 101 }]);
  assert.equal(merged.length, 2); // Two transfers in one transaction remain distinct.
  assert.equal(merged[0].ledger, 101);
});
test("history scans use bounded ranges and follow cursors before loading older ranges", async () => {
  let history = createHistory({ oldestLedger: 100, latestLedger: 10000 });
  let calls = [];
  const reader = { movementPage: async (request) => { calls.push(request); return { movements: [], more: calls.length === 1, cursor: "continue" }; } };
  history = (await nextHistoryPage(reader, history)).history;
  assert.equal(calls[0].endLedger - calls[0].startLedger, 4096);
  history = (await nextHistoryPage(reader, history)).history;
  assert.equal(calls[1].cursor, "continue");
  assert.equal(calls[1].throughLedger, calls[0].throughLedger);
  history = (await nextHistoryPage(reader, history)).history;
  assert.equal(calls[2].endLedger, calls[0].startLedger);
  history = (await nextHistoryPage(reader, history)).history;
  assert.equal(calls[3].startLedger, 100);
  assert.equal(history.more, false);
  assert.throws(() => createHistory({ oldestLedger: 200, latestLedger: 100 }));
});
test("RPC processing limits shrink a range without skipping its older half", async () => {
  const calls = [];
  const reader = { movementPage: async (request) => {
    calls.push(request);
    if (calls.length === 1) throw { code: -32001, message: "request exceeded processing limit threshold" };
    return { movements: [], more: false };
  } };
  let history = createHistory({ oldestLedger: 1, latestLedger: 10000 });
  history = (await nextHistoryPage(reader, history)).history;
  assert.equal(calls[1].endLedger - calls[1].startLedger, 2048);
  assert.equal(calls[1].endLedger, calls[0].endLedger);
  await nextHistoryPage(reader, history);
  assert.equal(calls[2].endLedger, calls[1].startLedger);
});
test("history never scans before deployment or pretends an unavailable future ledger is empty", async () => {
  const health = { oldestLedger: 100, latestLedger: 10000 };
  const history = createHistory(health, 8500);
  assert.equal(history.oldestLedger, 8500);
  assert.equal(history.startLedger, 8500);
  const page = await nextHistoryPage({ movementPage: async () => ({ movements: [], more: false }) }, history);
  assert.equal(page.history.more, false);
  assert.equal(createHistory(health, 50).oldestLedger, 100);
  assert.throws(() => createHistory(health, 10001));
  assert.throws(() => createHistory(health, -1));
});
test("corrupt receipts and out-of-range pages fail instead of becoming verified empty history", async () => {
  for (const overrides of [{ id: "invalid" }, { ledger: 0 }, { topic: null }]) {
    assert.throws(() => decodeMovement(transfer(overrides), USDC_CONTRACT, escrow));
  }
  const reader = new ApartaReader(config);
  reader.asset = testnetAsset(USDC_CONTRACT);
  reader.server = { getEvents: async () => ({ events: [transfer({ ledger: 89 })] }) };
  await assert.rejects(reader.movementPage({ startLedger: 90, endLedger: 201, throughLedger: 200 }));
  await assert.rejects(reader.movementPage({ startLedger: 90, endLedger: 200, throughLedger: 200 }));
});
test("a failed network request leaves the previous history position retryable", async () => {
  const history = createHistory({ oldestLedger: 100, latestLedger: 10000 });
  const before = { ...history };
  await assert.rejects(nextHistoryPage({ movementPage: async () => { throw new Error("Network unavailable"); } }, history));
  assert.deepEqual(history, before);
});
