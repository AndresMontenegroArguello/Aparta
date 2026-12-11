import test from "node:test";
import assert from "node:assert/strict";
import { Account, Contract, Keypair, Networks, Operation, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk";
import { USDC, USDC_CONTRACT } from "./assets.mjs";
import { hex } from "./helpers.mjs";
import { pendingMatches } from "./transaction-proof.mjs";
const signer = Keypair.random(), other = Keypair.random();
const contract = "CCRJJY5YPLWBFLGH5GE5T2I54IHQPT3BFWVVZAJDKWEE6PACMHICPRUJ";
const config = { networkPassphrase: Networks.TESTNET, contractId: contract, organizerAddress: signer.publicKey() };
function fixture(action = "cancel", target = signer.publicKey(), method = action, contractId = contract) {
  const operation = action === "trust_usdc" ? Operation.changeTrust({ asset: USDC }) : new Contract(contractId).call(method, ...(method === "cancel_event" ? [] : [nativeToScVal(target, { type: "address" })]));
  const tx = new TransactionBuilder(new Account(signer.publicKey(), "0"), { fee: "100", networkPassphrase: Networks.TESTNET }).addOperation(operation).setTimeout(180).build();
  return { response: { status: "SUCCESS", envelopeXdr: tx.toXDR() }, pending: { action, target, hash: hex(tx.hash()) } };
}
test("confirmed transactions must match the stored action, target, signer and contract", () => {
  const { response, pending } = fixture();
  assert.equal(pendingMatches(response, pending, signer.publicKey(), config), true);
  for (const bad of [{ ...pending, hash: "f".repeat(64) }, { ...pending, action: "check_in" }, { ...pending, target: other.publicKey() }]) assert.equal(pendingMatches(response, bad, signer.publicKey(), config), false);
  assert.equal(pendingMatches(response, pending, other.publicKey(), config), false);
  const otherContract = fixture("cancel", signer.publicKey(), "cancel", USDC_CONTRACT);
  assert.equal(pendingMatches(otherContract.response, otherContract.pending, signer.publicKey(), config), false);
});
test("USDC trustline confirmations cannot be confused with a fund movement", () => {
  const { response, pending } = fixture("trust_usdc");
  assert.equal(pendingMatches(response, pending, signer.publicKey(), config), true);
  assert.equal(pendingMatches(response, { ...pending, action: "reserve" }, signer.publicKey(), config), false);
  assert.equal(pendingMatches({ ...response, status: "FAILED" }, pending, signer.publicKey(), config), false);
});
test("event cancellation receipts require the organizer and a call with no attendee argument", () => {
  const { response, pending } = fixture("cancel_event");
  assert.equal(pendingMatches(response, pending, signer.publicKey(), config), true);
  assert.equal(pendingMatches(response, pending, signer.publicKey(), { ...config, organizerAddress: other.publicKey() }), false);
  assert.equal(pendingMatches(response, { ...pending, target: other.publicKey() }, signer.publicKey(), config), false);
});
test("no-show payouts require the organizer and the exact attendee target", () => {
  const { response, pending } = fixture("claim_no_show", other.publicKey());
  assert.equal(pendingMatches(response, pending, signer.publicKey(), config), true);
  assert.equal(pendingMatches(response, { ...pending, target: signer.publicKey() }, signer.publicKey(), config), false);
  assert.equal(pendingMatches(response, pending, signer.publicKey(), { ...config, organizerAddress: other.publicKey() }), false);
});
