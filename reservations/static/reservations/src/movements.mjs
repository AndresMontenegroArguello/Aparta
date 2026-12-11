import { nativeToScVal, scValToNative, StrKey } from "@stellar/stellar-sdk";
import { field, integer } from "./helpers.mjs";

export function movementFilters(asset, escrow) {
  const transfer = nativeToScVal("transfer", { type: "symbol" }).toXDR("base64");
  const address = nativeToScVal(escrow, { type: "address" }).toXDR("base64");
  return [{ type: "contract", contractIds: [asset], topics: [
    [transfer, address, "*"], [transfer, address, "*", "*"],
    [transfer, "*", address], [transfer, "*", address, "*"],
  ] }];
}

export function decodeMovement(event, asset, escrow) {
  const contractId = typeof event.contractId === "string" ? event.contractId : event.contractId?.contractId();
  if (event.type !== "contract" || contractId !== asset || event.inSuccessfulContractCall === false) return null;
  if (!Array.isArray(event.topic)) throw new Error("Stellar devolvió un movimiento sin temas verificables.");
  const topics = event.topic.map((value) => scValToNative(value));
  const [method, from, to] = topics;
  if (method !== "transfer" || ![3, 4].includes(topics.length) || from === to || (from !== escrow && to !== escrow)) return null;
  const validAddress = (address) => typeof address === "string" && (StrKey.isValidEd25519PublicKey(address) || StrKey.isValidContract(address));
  if (!validAddress(from) || !validAddress(to) || !/^[0-9a-f]{64}$/i.test(event.txHash) || !/^\d{19}-\d{10}$/.test(event.id) || !Number.isSafeInteger(event.ledger) || event.ledger <= 0 || !Number.isFinite(Date.parse(event.ledgerClosedAt))) throw new Error("Stellar devolvió un movimiento que no podemos verificar.");
  const data = scValToNative(event.value);
  const amount = integer(typeof data === "bigint" ? data : field(data, "amount"), "monto");
  if (amount === 0n) return null;
  return { id: event.id, hash: event.txHash, ledger: event.ledger, at: event.ledgerClosedAt, from, to, amount, direction: to === escrow ? "in" : "out" };
}

export function mergeMovements(previous, next) {
  const unique = new Map(previous.map((movement) => [movement.id, movement]));
  for (const movement of next) unique.set(movement.id, movement);
  return [...unique.values()].sort((a, b) => b.ledger - a.ledger || b.id.localeCompare(a.id));
}

// Keep scans bounded: public RPC can reject a single query over its full history.
const LEDGERS_PER_PAGE = 4096;
export function createHistory(health, deployedLedger = 0) {
  const { latestLedger, oldestLedgerCloseTime } = health;
  let { oldestLedger } = health;
  if (!Number.isSafeInteger(oldestLedger) || oldestLedger <= 0 || !Number.isSafeInteger(latestLedger) || latestLedger < oldestLedger) throw new Error("No se pudo verificar el período de historial disponible.");
  if (!Number.isSafeInteger(deployedLedger) || deployedLedger < 0 || deployedLedger > latestLedger) throw new Error("El ledger de despliegue no coincide con el historial disponible.");
  oldestLedger = Math.max(oldestLedger, deployedLedger);
  return { oldestLedger, latestLedger, oldestLedgerCloseTime, startLedger: Math.max(oldestLedger, latestLedger + 1 - LEDGERS_PER_PAGE), endLedger: latestLedger + 1, cursor: undefined, started: false, more: true };
}
export async function nextHistoryPage(reader, history) {
  let { startLedger, endLedger, cursor } = history;
  if (history.started && !cursor) {
    endLedger = startLedger;
    startLedger = Math.max(history.oldestLedger, endLedger - LEDGERS_PER_PAGE);
  }
  let page;
  for (;;) {
    try {
      page = await reader.movementPage({ cursor, startLedger, endLedger, throughLedger: endLedger - 1 });
      break;
    } catch (error) {
      if (cursor || endLedger - startLedger <= 64 || !/processing limit threshold/i.test(error?.message || "")) throw error;
      // Retry the newer half. The next page resumes immediately before it.
      startLedger = endLedger - Math.ceil((endLedger - startLedger) / 2);
    }
  }
  return {
    movements: page.movements,
    history: { ...history, startLedger, endLedger, cursor: page.more ? page.cursor : undefined, started: true, more: page.more || startLedger > history.oldestLedger },
  };
}
