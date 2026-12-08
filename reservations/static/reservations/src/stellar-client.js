import { Account, Asset, BASE_FEE, Contract, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { getAddress, getNetworkDetails, isConnected, requestAccess, signTransaction } from "@stellar/varial-sdk";
import { errorMessage, hex, integer, normalizeBooking, normalizeEvent } from "./helpers.mjs";
import { reservationMatches } from "./reservation-proof.mjs";
const addressValue = (a) => nativeToScVal(a, { type: "address" });
const unwrap = (r) => {
  if (r.error) throw new Error(errorMessage(r.error));
  return r;
};
export class ApartaClient {
  constructor(config) {
    if (config.network !== "TESTNET" || config.networkPassphrase !== Networks.TESTNET) throw new Error("Esta demo funciona únicamente en Stellar Testnet.");
    this.config = config;
    this.server = new rpc.Server(config.rpcUrl);
    this.contract = config.contractId ? new Contract(config.contractId) : null;
    this.nativeAsset = Asset.native().contractId(Networks.TESTNET);
  }
  async connect() {
    if (!unwrap(await isConnected()).isConnected) throw new Error("Abrí esta página en el navegador donde tenés instalada Varial. La extensión no está disponible en esta pestaña.");
    const r = unwrap(await requestAccess());
    if (!r.address) throw new Error("Varial no compartió una dirección.");
    await this.verifyWallet(r.address);
    if (this.config.mode === "organizer" && r.address !== this.config.organizerAddress) throw new Error("Esta billetera no es la del organizador. Cambiá de cuenta en Varial y volvé a conectar.");
    return r.address;
  }
  async verifyWallet(expected) {
    const a = unwrap(await getAddress()), n = unwrap(await getNetworkDetails());
    if (a.address !== expected) throw new Error("Cambió la cuenta activa. Volvé a conectar tu billetera.");
    if (n.networkPassphrase !== Networks.TESTNET) throw new Error("Cambiá Varial a Testnet y volvé a conectar.");
  }
  async account(address) {
    try {
      return await this.server.getAccount(address);
    } catch (e) {
      if (/account.*not found|could not find account/i.test(errorMessage(e))) {
        const x = new Error("Tu billetera necesita XLM de prueba. Usá el enlace de financiación y volvé a conectar.");
        x.code = "UNFUNDED";
        throw x;
      }
      throw e;
    }
  }
  async read(method, args = [], contract = this.contract) {
    if (!contract || !this.config.organizerAddress) throw new Error("Este evento todavía no tiene un contrato configurado.");
    const tx = new TransactionBuilder(new Account(this.config.organizerAddress, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(contract.call(method, ...args)).setTimeout(60).build();
    const r = await this.server.simulateTransaction(tx);
    if (r.error || !r.result) throw new Error("No se pudieron consultar los datos del contrato. Actualizá para volver a intentar.");
    return scValToNative(r.result.retval);
  }
  async event() {
    const e = normalizeEvent(await this.read("event"));
    if (e.organizer !== this.config.organizerAddress) throw new Error("El organizador configurado no coincide con el contrato. Las operaciones están deshabilitadas.");
    if (e.asset !== this.nativeAsset) throw new Error("Este evento no usa XLM de Testnet. No podemos mostrar sus montos con seguridad.");
    return e;
  }
  async booking(a) {
    return normalizeBooking(await this.read("booking", [addressValue(a)]));
  }
  async reservationTag(a) {
    const value = await this.read("reservation_tag", [addressValue(a)]);
    return value == null ? null : hex(value);
  }
  async balance(a) {
    return integer(await this.read("balance", [addressValue(a)], new Contract(this.nativeAsset)), "saldo");
  }
  async prepare(signer, action, target, memo = null) {
    if (!["reserve", "cancel", "check_in"].includes(action)) throw new Error("Operación no permitida.");
    await this.verifyWallet(signer);
    if (action === "check_in" ? signer !== this.config.organizerAddress : signer !== target) throw new Error("La cuenta no puede autorizar esta operación.");
    const args = [addressValue(target)];
    if (action === "reserve") {
      if (typeof memo !== "string" || !/^[0-9a-f]{64}$/.test(memo)) throw new Error("La inscripción no devolvió un comprobante válido.");
      args.push(nativeToScVal(Uint8Array.from(memo.match(/../g), (v) => parseInt(v, 16)), { type: "bytes" }));
    }
    const builder = new TransactionBuilder(await this.account(signer), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(this.contract.call(action === "reserve" ? "reserve_named" : action, ...args)).setTimeout(180);
    const tx = builder.build(), simulation = await this.server.simulateTransaction(tx);
    if (simulation.error || !simulation.result) throw new Error("El contrato no permite esta operación. Revisá el horario, el cupo, el saldo y el estado de la reserva; luego actualizá los datos.");
    if (simulation.restorePreamble) throw new Error("Los datos necesitan restauración antes de continuar. Tu depósito no se considera perdido ni reembolsado.");
    const transaction = rpc.assembleTransaction(tx, simulation).build();
    return { transaction, fee: transaction.fee, submissionLedger: simulation.latestLedger, expiresAt: Number(transaction.timeBounds.maxTime) };
  }
  async sign(signer, prepared) {
    await this.verifyWallet(signer);
    const r = unwrap(await signTransaction(prepared.transaction.toXDR(), { address: signer, networkPassphrase: Networks.TESTNET }));
    if (!r.signedTxXdr) throw new Error("La billetera no devolvió una transacción firmada.");
    const tx = TransactionBuilder.fromXDR(r.signedTxXdr, Networks.TESTNET), hash = hex(tx.hash());
    if (hash !== hex(prepared.transaction.hash())) throw new Error("La transacción firmada cambió. No se envió.");
    await this.verifyWallet(signer);
    return { transaction: tx, hash };
  }
  async send(signer, tx) {
    await this.verifyWallet(signer);
    return this.server.sendTransaction(tx);
  }
  lookup(hash) {
    return this.server.getTransaction(hash);
  }
  async verifyReservation(guest) {
    if (!/^[a-f0-9]{64}$/i.test(guest.reservationHash || "")) return { valid: false, reason: "Sin comprobante" };
    const r = await this.lookup(guest.reservationHash);
    if (r.status !== "SUCCESS") return { valid: false, reason: r.status === "FAILED" ? "Reserva rechazada" : "Por verificar" };
    const matches = reservationMatches(r, guest, this.config);
    if (!matches) return { valid: false, reason: "Comprobante no coincide" };
    const activeTag = await this.reservationTag(guest.wallet);
    return { valid: activeTag === guest.memo, reason: activeTag === null ? "Reserva cancelada" : "Inscripción anterior" };
  }
}
