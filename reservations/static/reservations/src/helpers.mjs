export function field(value, key) {
  return value instanceof Map ? value.get(key) : value?.[key];
}
export function integer(value, name = "valor") {
  if (typeof value === "number" && !Number.isSafeInteger(value)) throw new Error(`El contrato devolvió un ${name} inválido.`);
  if (!/^\d+$/.test(String(value))) throw new Error(`El contrato devolvió un ${name} inválido.`);
  return BigInt(value);
}
export function normalizeEvent(value) {
  const e = Object.fromEntries(["organizer", "asset", "deposit", "capacity", "starts_at", "closes_at", "cancelled", "pending"].map((k) => [k, field(value, k)]));
  if (typeof e.organizer !== "string" || typeof e.asset !== "string" || typeof e.cancelled !== "boolean") throw new Error("Los datos del evento no tienen el formato esperado.");
  for (const k of ["deposit", "capacity", "starts_at", "closes_at", "pending"]) e[k] = integer(e[k], k);
  if (e.deposit <= 0n || e.capacity <= 0n || e.pending > e.capacity || e.starts_at >= e.closes_at || e.closes_at > 8640000000000n) throw new Error("Los datos del evento no son consistentes.");
  return e;
}
export function normalizeBooking(value) {
  if (value == null) return null;
  const name = Array.isArray(value) ? value[0] : value;
  if (!["Reserved", "Attended", "Forfeited"].includes(name)) throw new Error("La reserva tiene un estado desconocido.");
  return name;
}
// Stellar USDC and XLM both use seven decimal places. Keep amounts as integers.
export function formatAmount(value) {
  const n = integer(value, "monto");
  const part = (n % 10000000n).toString().padStart(7, "0").replace(/0+$/, "");
  return `${n / 10000000n}${part ? "," + part : ""}`;
}
export function dateText(seconds) {
  return new Intl.DateTimeFormat("es-CR", { timeZone: "America/Costa_Rica", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }).format(new Date(Number(seconds) * 1e3));
}
export function shortAddress(a) {
  return `${a.slice(0, 6)}…${a.slice(-5)}`;
}
export function errorMessage(e) {
  return String(typeof e === "string" ? e : e?.message || e?.detail || "No se pudo completar la consulta. Intentá de nuevo.").slice(0, 350);
}
export function hex(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length !== 32) throw new Error("Hash de transacción inválido.");
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}
export function pendingKey(c, w) {
  return `aparta:pending:v1:${c.networkPassphrase}:${c.contractId}:${w}`;
}
export function parsePending(text) {
  if (!text) return null;
  const v = JSON.parse(text);
  if (!v || !/^[0-9a-f]{64}$/.test(v.hash) || !["reserve", "cancel", "check_in", "trust_usdc", "cancel_event", "claim_no_show"].includes(v.action) || !/^G[A-Z2-7]{55}$/.test(v.target) || !Number.isSafeInteger(v.expiresAt) || v.expiresAt <= 0 || !Number.isSafeInteger(v.submissionLedger) || v.submissionLedger <= 0) throw new Error("No podemos leer la transacción guardada. Revisá los movimientos de tu billetera antes de volver a operar.");
  return v;
}
export function expiredWithoutInclusion(p, r) {
  const oldest = Number(r.oldestLedger), latest = Number(r.latestLedger), closed = Number(r.latestLedgerCloseTime);
  return r.status === "NOT_FOUND" && Number.isSafeInteger(oldest) && oldest > 0 && oldest <= p.submissionLedger && Number.isSafeInteger(latest) && latest >= p.submissionLedger && Number.isFinite(closed) && closed > p.expiresAt + 15;
}
export function explorer(hash) {
  if (!/^[a-f0-9]{64}$/i.test(hash)) throw new Error("Comprobante inválido.");
  return `https://stellar.expert/explorer/testnet/tx/${hash}`;
}
export function permissions(e, booking, now) {
  if (!e) return { reserve: false, cancel: false, checkIn: false, cancelEvent: false, claimNoShow: false };
  const t = BigInt(Math.floor(now));
  return {
    reserve: !e.cancelled && t < e.starts_at && e.pending < e.capacity && booking === null,
    cancel: booking === "Reserved" && (e.cancelled || t < e.starts_at),
    checkIn: !e.cancelled && t >= e.starts_at && t < e.closes_at,
    cancelEvent: !e.cancelled && t < e.starts_at,
    claimNoShow: !e.cancelled && t >= e.closes_at
  };
}
