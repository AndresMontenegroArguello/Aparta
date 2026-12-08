import { Address, TransactionBuilder, scValToNative } from '@stellar/stellar-sdk';
import { hex } from './helpers.mjs';

export function reservationMatches(response, guest, config) {
  try {
    if (response.status !== 'SUCCESS' || !response.envelopeXdr) return false;
    const envelope = typeof response.envelopeXdr === 'string'
      ? response.envelopeXdr
      : response.envelopeXdr.toXDR('base64');
    const transaction = TransactionBuilder.fromXDR(envelope, config.networkPassphrase);
    if (
      transaction.innerTransaction ||
      hex(transaction.hash()) !== guest.reservationHash.toLowerCase() ||
      transaction.source !== guest.wallet ||
      transaction.operations.length !== 1
    ) return false;

    const [operation] = transaction.operations;
    if (
      operation.type !== 'invokeHostFunction' ||
      (operation.source && operation.source !== guest.wallet) ||
      operation.func.type !== 'hostFunctionTypeInvokeContract'
    ) return false;

    const call = operation.func.invokeContract;
    const method = call.functionName.toString();
    return (
      Address.fromScAddress(call.contractAddress).toString() === config.contractId &&
      method === 'reserve_named' &&
      call.args.length === 2 &&
      scValToNative(call.args[0]) === guest.wallet &&
      hex(scValToNative(call.args[1])) === guest.memo
    );
  } catch {
    return false;
  }
}
