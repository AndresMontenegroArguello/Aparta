import { Address, TransactionBuilder, scValToNative } from "@stellar/stellar-sdk";
import { USDC_ISSUER } from "./assets.mjs";
import { hex } from "./helpers.mjs";

export function pendingMatches(response, pending, wallet, config) {
  try {
    if (response.status !== "SUCCESS" || !response.envelopeXdr) return false;
    const envelope = typeof response.envelopeXdr === "string" ? response.envelopeXdr : response.envelopeXdr.toXDR("base64");
    const tx = TransactionBuilder.fromXDR(envelope, config.networkPassphrase);
    if (tx.innerTransaction || hex(tx.hash()) !== pending.hash || tx.source !== wallet || tx.operations.length !== 1) return false;
    const [operation] = tx.operations;
    if (operation.source && operation.source !== wallet) return false;
    if (pending.action === "trust_usdc") return pending.target === wallet && operation.type === "changeTrust" && operation.line.code === "USDC" && operation.line.issuer === USDC_ISSUER && Number(operation.limit) > 0;
    if (!["reserve", "cancel", "check_in", "cancel_event", "claim_no_show"].includes(pending.action)) return false;
    if (["check_in", "cancel_event", "claim_no_show"].includes(pending.action) ? wallet !== config.organizerAddress : wallet !== pending.target) return false;
    if (operation.type !== "invokeHostFunction" || operation.func.type !== "hostFunctionTypeInvokeContract") return false;
    const call = operation.func.invokeContract;
    if (Address.fromScAddress(call.contractAddress).toString() !== config.contractId || call.functionName.toString() !== (pending.action === "reserve" ? "reserve_named" : pending.action)) return false;
    if (pending.action === "cancel_event") return call.args.length === 0 && pending.target === wallet;
    return call.args.length === (pending.action === "reserve" ? 2 : 1) && scValToNative(call.args[0]) === pending.target && (pending.action !== "reserve" || hex(scValToNative(call.args[1])).length === 64);
  } catch {
    return false;
  }
}
