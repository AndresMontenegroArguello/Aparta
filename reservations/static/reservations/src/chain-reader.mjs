import { Account, BASE_FEE, Contract, Networks, TransactionBuilder, nativeToScVal, rpc, scValToNative } from "@stellar/stellar-sdk";
import { testnetAsset } from "./assets.mjs";
import { hex, integer, normalizeBooking, normalizeEvent } from "./helpers.mjs";
import { decodeMovement, movementFilters } from "./movements.mjs";

const addressValue = (address) => nativeToScVal(address, { type: "address" });

export class ApartaReader {
  constructor(config) {
    if (config.network !== "TESTNET" || config.networkPassphrase !== Networks.TESTNET) throw new Error("Esta demo funciona únicamente en Stellar Testnet.");
    this.config = config;
    this.server = new rpc.Server(config.rpcUrl, { timeout: 15000 });
    this.contract = config.contractId ? new Contract(config.contractId) : null;
    this.asset = null;
  }

  async read(method, args = [], contract = this.contract) {
    if (!contract || !this.config.organizerAddress) throw new Error("Este evento todavía no tiene un contrato configurado.");
    const tx = new TransactionBuilder(new Account(this.config.organizerAddress, "0"), { fee: BASE_FEE, networkPassphrase: Networks.TESTNET }).addOperation(contract.call(method, ...args)).setTimeout(60).build();
    const response = await this.server.simulateTransaction(tx);
    if (response.error || !response.result) throw new Error("No se pudieron consultar los datos del contrato. Actualizá para volver a intentar.");
    return scValToNative(response.result.retval);
  }

  async event() {
    const event = normalizeEvent(await this.read("event"));
    if (event.organizer !== this.config.organizerAddress) throw new Error("El organizador configurado no coincide con el contrato. Las operaciones están deshabilitadas.");
    this.asset = testnetAsset(event.asset);
    return event;
  }

  async booking(address) {
    return normalizeBooking(await this.read("booking", [addressValue(address)]));
  }

  async reservationTag(address) {
    const value = await this.read("reservation_tag", [addressValue(address)]);
    return value == null ? null : hex(value);
  }

  async balance(address) {
    if (!this.asset) throw new Error("Consultá primero el activo del evento.");
    return integer(await this.read("balance", [addressValue(address)], new Contract(this.asset.contractId)), "saldo");
  }

  async movementPage({ cursor, startLedger, endLedger, throughLedger }) {
    if (!this.asset || !this.contract) throw new Error("Consultá primero el activo del evento.");
    if (!Number.isSafeInteger(startLedger) || startLedger <= 0 || !Number.isSafeInteger(throughLedger) || throughLedger < startLedger || (cursor ? typeof cursor !== "string" : endLedger !== throughLedger + 1)) throw new Error("El rango del historial no es válido.");
    const limit = 100;
    const range = cursor ? { cursor } : { startLedger, endLedger };
    const response = await this.server.getEvents({ ...range, limit, filters: movementFilters(this.asset.contractId, this.config.contractId) });
    if (!Array.isArray(response.events) || response.events.some((event) => !Number.isSafeInteger(event.ledger) || event.ledger < startLedger)) throw new Error("Stellar devolvió movimientos fuera del rango consultado.");
    const withinWindow = response.events.filter((event) => event.ledger <= throughLedger);
    const movements = withinWindow.map((event) => decodeMovement(event, this.asset.contractId, this.config.contractId)).filter(Boolean);
    const more = response.events.length === limit && withinWindow.length === response.events.length;
    if (more && (!response.cursor || response.cursor === cursor)) throw new Error("Stellar no devolvió una continuación válida del historial.");
    return { movements, cursor: response.cursor, more };
  }

  lookup(hash) {
    return this.server.getTransaction(hash);
  }
}
