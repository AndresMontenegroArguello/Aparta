import test from "node:test";
import assert from "node:assert/strict";
import { expiredWithoutInclusion, formatAmount, normalizeBooking, normalizeEvent, parsePending, permissions } from "./helpers.mjs";
const event = { organizer: "GABC", asset: "CABC", deposit: 10000000n, capacity: 2, pending: 1, starts_at: 1000n, closes_at: 2000n, cancelled: false };
test("Stellar USDC and XLM use seven decimals without rounding deposits", () => {
  assert.equal(formatAmount(1n), "0,0000001");
  assert.equal(formatAmount(10000000n), "1");
  assert.equal(formatAmount(900719925474099300n), "90071992547,40993");
  assert.throws(() => formatAmount(9007199254740992));
});
test("event and booking decoding rejects malformed financial state", () => {
  assert.equal(normalizeEvent(new Map(Object.entries(event))).deposit, 10000000n);
  assert.throws(() => normalizeEvent({ ...event, pending: 3 }));
  assert.equal(normalizeBooking(["Reserved"]), "Reserved");
  assert.equal(normalizeBooking(null), null);
  assert.throws(() => normalizeBooking(["Lost"]));
});
test("booking actions honor exact deadlines, cancellation and available capacity", () => {
  const e = normalizeEvent(event);
  assert.equal(permissions(e, null, 999).reserve, true);
  assert.equal(permissions(e, null, 1e3).reserve, false);
  assert.equal(permissions(e, "Reserved", 999).cancel, true);
  assert.equal(permissions(e, "Reserved", 1e3).cancel, false);
  assert.equal(permissions(e, null, 1e3).checkIn, true);
  assert.equal(permissions(e, null, 2e3).checkIn, false);
  assert.equal(permissions({ ...e, cancelled: true }, "Reserved", 3e3).cancel, true);
  assert.equal(permissions({ ...e, pending: 2n }, null, 999).reserve, false);
  assert.equal(permissions(e, null, 999).cancelEvent, true);
  assert.equal(permissions(e, null, 1000).cancelEvent, false);
  assert.equal(permissions({ ...e, cancelled: true }, null, 999).cancelEvent, false);
  assert.equal(permissions(e, "Reserved", 1999).claimNoShow, false);
  assert.equal(permissions(e, "Reserved", 2000).claimNoShow, true);
  assert.equal(permissions({ ...e, cancelled: true }, "Reserved", 2000).claimNoShow, false);
});
test("uncertain submissions cannot be replaced just because local time passed", () => {
  const p = { submissionLedger: 90, expiresAt: 1e3 };
  const r = { status: "NOT_FOUND", oldestLedger: 20, latestLedger: 120, latestLedgerCloseTime: 1016 };
  assert.equal(expiredWithoutInclusion(p, r), true);
  assert.equal(expiredWithoutInclusion(p, { ...r, oldestLedger: 91 }), false);
  assert.equal(expiredWithoutInclusion(p, { status: "NOT_FOUND" }), false);
  assert.equal(expiredWithoutInclusion(p, { ...r, latestLedgerCloseTime: 999 }), false);
});
test("persisted pending records keep action and target and reject corrupt data", () => {
  const p = { hash: "a".repeat(64), action: "check_in", target: "G" + "A".repeat(55), expiresAt: 1e3, submissionLedger: 90 };
  assert.deepEqual(parsePending(JSON.stringify(p)), p);
  assert.equal(parsePending(JSON.stringify({ ...p, action: "trust_usdc" })).action, "trust_usdc");
  assert.throws(() => parsePending(JSON.stringify({ ...p, action: "transfer" })));
  assert.throws(() => parsePending("{}"));
});
