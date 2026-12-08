import test from "node:test";
import assert from "node:assert/strict";
import { Account, Contract, Keypair, Networks, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { reservationMatches } from "./reservation-proof.mjs";
import { hex } from "./helpers.mjs";
const signer = Keypair.random(), other = Keypair.random();
const contract = "CCR2BKZMZ7RIEI57DFVQF4BVFUMV32UNG66BP4MTKKR5Z72ZB657RCH3";
const config = { networkPassphrase: Networks.TESTNET, contractId: contract };
function fixture({ method = "reserve_named", target = signer.publicKey(), memo = "a".repeat(64), source = signer } = {}) {
  const tag = Uint8Array.from(memo.match(/../g), (v) => parseInt(v, 16));
  const tx = new TransactionBuilder(new Account(source.publicKey(), "0"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(new Contract(contract).call(method, nativeToScVal(target, { type: "address" }), nativeToScVal(tag, { type: "bytes" }))).setTimeout(180).build();
  tx.sign(source);
  const guest = { wallet: signer.publicKey(), memo: "a".repeat(64), reservationHash: hex(tx.hash()) };
  return { guest, response: { status: "SUCCESS", envelopeXdr: tx.toXDR() } };
}
test("private roster identity requires the exact successful reservation envelope", () => {
  const f = fixture();
  assert.equal(reservationMatches(f.response, f.guest, config), true);
  assert.equal(reservationMatches({ ...f.response, status: "FAILED" }, f.guest, config), false);
  assert.equal(reservationMatches(f.response, { ...f.guest, memo: "different-intent" }, config), false);
  assert.equal(reservationMatches(f.response, { ...f.guest, reservationHash: "f".repeat(64) }, config), false);
});
test("another method, attendee, or transaction source cannot verify a name", () => {
  for (const opts of [{ method: "cancel" }, { target: other.publicKey() }, { source: other }, { memo: "b".repeat(64) }]) {
    const f = fixture(opts);
    assert.equal(reservationMatches(f.response, f.guest, config), false);
  }
});
