import { ApartaClient } from "./stellar-client.js";
import { pendingMatches } from "./transaction-proof.mjs";
import { dateText, errorMessage, expiredWithoutInclusion, explorer, formatAmount, parsePending, pendingKey, permissions, shortAddress } from "./helpers.mjs";
const config = JSON.parse(document.querySelector("#aparta-config").textContent);
const $ = (id) => document.getElementById(id);
let client, wallet = null, event = null, booking = null, balance = null, needsTrustline = false, busy = false, pending = null, pendingBroken = false, roster = [];
const organizer = config.mode === "organizer";
function status(message, kind = "info") {
  $("controls-status").textContent = message;
  $("controls-status").dataset.kind = kind;
}
function show(id, text) {
  if ($(id)) $(id).textContent = text;
}
function setBusy(value) {
  busy = value;
  renderControls();
}
function can() {
  return permissions(event, booking, Date.now() / 1e3);
}
function renderControls() {
  const ok = !!client?.contract && !!event && !!wallet && !busy && !pending && !pendingBroken;
  $("connect").disabled = busy || !client?.contract;
  $("refresh").disabled = busy;
  $("check-pending").hidden = !pending;
  $("check-pending").disabled = busy;
  $("trust-usdc").hidden = !needsTrustline;
  $("trust-usdc").disabled = !ok;
  if (!organizer) {
    $("reserve").disabled = !ok || needsTrustline || !can().reserve || balance === null || balance < event.deposit || !$("guest-name").value.trim();
    $("cancel").hidden = booking !== "Reserved";
    $("cancel").disabled = !ok || !can().cancel;
    $("guest-name").disabled = busy || !!pending || booking === "Reserved" || booking === "Attended";
  } else {
    $("cancel-event").disabled = !ok || wallet !== event.organizer || !can().cancelEvent;
    for (const button of document.querySelectorAll("[data-check-in]")) {
      button.hidden = can().claimNoShow && button.dataset.eligible === "true";
      button.disabled = !ok || wallet !== event.organizer || !can().checkIn || button.dataset.eligible !== "true";
    }
    for (const button of document.querySelectorAll("[data-no-show]")) {
      button.hidden = !can().claimNoShow || button.dataset.eligible !== "true";
      button.disabled = !ok || wallet !== event.organizer || !can().claimNoShow || button.dataset.eligible !== "true";
    }
  }
}
function renderEvent() {
  show("event-date", dateText(event.starts_at));
  show("event-close", `El registro de llegadas cierra el ${dateText(event.closes_at)} (Costa Rica).`);
  show("deposit", formatAmount(event.deposit));
  for (const label of document.querySelectorAll("[data-asset-symbol]")) label.textContent = client.asset.symbol;
  $("usdc-funding").hidden = client.asset.symbol !== "USDC";
  const now = BigInt(Math.floor(Date.now() / 1e3));
  show("event-phase", event.cancelled ? "Cancelado" : now < event.starts_at ? "Reservas abiertas" : now < event.closes_at ? "En curso" : "Finalizado");
  if (!organizer) {
    const remaining = event.capacity - event.pending;
    show("availability", event.cancelled ? "Evento cancelado" : now >= event.starts_at ? "Las reservas cerraron" : `${remaining} ${remaining === 1n ? "lugar disponible" : "lugares disponibles"}`);
    show("capacity-detail", `${event.capacity} en total`);
    $("capacity-fill").style.width = `${Number(event.pending * 100n / event.capacity)}%`;
    $("booking-state").hidden = !wallet;
    show("booking-state", booking === "Reserved" ? "Tu cupo está reservado. Te esperamos." : booking === "Attended" ? "Llegada registrada. Depósito reembolsado." : booking === "Forfeited" ? "Depósito cobrado por inasistencia." : wallet ? "No tenés una reserva activa." : "");
    $("balance").hidden = balance === null;
    if (balance !== null) show("balance", `Saldo: ${formatAmount(balance)} ${client.asset.symbol} de prueba`);
  }
  renderControls();
}
function receiptLink(hash) {
  $("verify-transaction").href = explorer(hash);
  $("verify-transaction").hidden = false;
}
function remember(value) {
  localStorage.setItem(pendingKey(config, wallet), JSON.stringify(value));
  pending = value;
  renderControls();
}
function clearPending() {
  localStorage.removeItem(pendingKey(config, wallet));
  pending = null;
  renderControls();
}
function csrf() {
  return document.cookie.split(";").map((s) => s.trim()).find((s) => s.startsWith("csrftoken="))?.slice(10) || "";
}
async function post(url, body) {
  if (!url || new URL(url, location.href).origin !== location.origin) throw new Error("No está disponible el registro de inscripción.");
  const response = await fetch(url, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json", "X-CSRFToken": decodeURIComponent(csrf()) }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "No pudimos guardar la inscripción. No se envió la transacción.");
  return data;
}
async function reloadGuestConfig() {
  const r = await fetch(location.href, { credentials: "same-origin", cache: "no-store" });
  const doc = new DOMParser().parseFromString(await r.text(), "text/html");
  const script = doc.getElementById("aparta-config");
  if (!r.ok || !script) throw new Error("No pudimos actualizar la lista privada. Volvé a ingresar si tu sesión venció.");
  const fresh = JSON.parse(script.textContent);
  if (fresh.mode !== "organizer" || fresh.contractId !== config.contractId) throw new Error("Cambió la configuración del evento. Recargá la página.");
  config.guests = fresh.guests || [];
}
async function loadRoster() {
  roster = [];
  for (const guest of config.guests || []) {
    try {
      const proof = await client.verifyReservation(guest);
      const state = proof.valid ? await client.booking(guest.wallet) : null;
      roster.push({ guest, proof, state });
    } catch {
      roster.push({ guest, proof: { valid: false, reason: "Consulta no disponible" }, state: null });
    }
  }
  renderRoster();
}
function renderRoster() {
  const body = $("guest-list");
  body.replaceChildren();
  if (!roster.length) {
    const tr = document.createElement("tr"), td = document.createElement("td");
    td.colSpan = 3;
    td.className = "empty-state";
    td.textContent = "Todavía no hay inscripciones. Compartí el enlace del evento para comenzar.";
    tr.append(td);
    body.append(tr);
    return;
  }
  for (const { guest, proof, state } of roster) {
    const tr = document.createElement("tr"), person = document.createElement("td"), reserve = document.createElement("td"), arrival = document.createElement("td");
    const name = document.createElement("span");
    name.className = "guest-name";
    name.textContent = proof.valid ? guest.displayName : "Inscripción por verificar";
    const address = document.createElement("span");
    address.className = "guest-wallet";
    address.textContent = shortAddress(guest.wallet);
    address.title = guest.wallet;
    person.append(name, address);
    const badge = document.createElement("span");
    badge.className = "guest-state";
    badge.textContent = !proof.valid ? proof.reason : state === "Reserved" ? "Reserva confirmada" : state === "Attended" ? "Reembolsado" : state === "Forfeited" ? "Inasistencia cobrada" : "Sin reserva activa";
    badge.dataset.kind = !proof.valid ? "error" : state === "Attended" ? "success" : "info";
    reserve.append(badge);
    if (proof.valid) {
      const a = document.createElement("a");
      a.className = "inline-link";
      a.href = explorer(guest.reservationHash);
      a.textContent = "Ver reserva ↗";
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      reserve.append(document.createElement("br"), a);
    }
    const button = document.createElement("button");
    button.type = "button";
    button.className = "button button-secondary";
    button.dataset.checkIn = guest.wallet;
    button.dataset.eligible = String(proof.valid && state === "Reserved");
    button.textContent = state === "Attended" ? "Ya llegó ✓" : state === "Forfeited" ? "Inasistencia cobrada" : "Marcar llegada";
    button.addEventListener("click", () => act("check_in", guest.wallet, proof.valid ? guest.displayName : null));
    arrival.append(button);
    const claim = document.createElement("button");
    claim.type = "button";
    claim.className = "button button-secondary";
    claim.dataset.noShow = guest.wallet;
    claim.dataset.eligible = String(proof.valid && state === "Reserved");
    claim.textContent = "Cobrar por inasistencia";
    claim.hidden = true;
    claim.addEventListener("click", () => act("claim_no_show", guest.wallet, proof.valid ? guest.displayName : null));
    arrival.append(claim);
    tr.append(person, reserve, arrival);
    body.append(tr);
  }
  renderControls();
}
async function refresh({ reloadGuests = false } = {}) {
  try {
    const fresh = await client.event();
    let b = null, funds = { balance: null, needsTrustline: false };
    if (wallet) [b, funds] = await Promise.all([organizer ? null : client.booking(wallet), client.walletFunds(wallet)]);
    event = fresh;
    booking = b;
    balance = funds.balance;
    needsTrustline = funds.needsTrustline;
    if (organizer) {
      if (reloadGuests) await reloadGuestConfig();
      await loadRoster();
    }
    renderEvent();
  } catch (e) {
    event = null;
    booking = null;
    balance = null;
    needsTrustline = false;
    show("event-phase", "Sin conexión");
    if (!organizer) {
      show("availability", "Disponibilidad sin verificar");
      show("booking-state", "No se pudo verificar el estado actual.");
    }
    renderControls();
    throw e;
  }
}
async function reconcile() {
  if (!pending) return "none";
  const saved = pending, r = await client.lookup(saved.hash);
  if (r.status === "SUCCESS") {
    if (!pendingMatches(r, saved, wallet, config)) {
      status("El comprobante confirmado no coincide con esta operación. Revisá la transacción en Stellar antes de volver a operar.", "error");
      return "mismatch";
    }
    receiptLink(saved.hash);
    clearPending();
    try {
      await refresh();
    } catch (e) {
      status(`Transacción confirmada. No pudimos actualizar el estado actual: ${errorMessage(e)}`, "error");
      return "confirmed";
    }
    status(saved.action === "claim_no_show" ? "Inasistencia liquidada. El contrato pagó el depósito al organizador." : saved.action === "cancel_event" ? "Evento cancelado. Cada asistente puede solicitar su reembolso desde la página del evento." : saved.action === "trust_usdc" ? "USDC agregado a tu billetera. Obtené USDC de prueba en Circle y actualizá los datos para reservar." : saved.action === "reserve" ? "Tu reserva está confirmada en Stellar. ¡Nos vemos ahí!" : saved.action === "cancel" ? "Cancelación confirmada. El contrato devolvió tu depósito." : "Llegada confirmada. El contrato devolvió el depósito a la persona que reservó.", "success");
    return "confirmed";
  }
  if (r.status === "FAILED") {
    clearPending();
    status("Stellar rechazó la operación. No se aplicó este cambio; actualizá los datos antes de intentar de nuevo.", "error");
    await refresh();
    return "failed";
  }
  if (expiredWithoutInclusion(saved, r)) {
    clearPending();
    status("La transacción venció sin aparecer en el historial disponible. Podés intentar nuevamente.");
    await refresh();
    return "expired";
  }
  status("La transacción sigue pendiente o su estado es incierto. Consultá su resultado antes de intentar otra operación.");
  return "pending";
}
async function poll() {
  for (let n = 0; n < 15 && pending; n++) {
    if (await reconcile() === "mismatch") return;
    if (pending) await new Promise((r) => setTimeout(r, 1500));
  }
}
async function connect() {
  if (busy || !client) return;
  wallet = null;
  pending = null;
  pendingBroken = false;
  balance = null;
  needsTrustline = false;
  booking = null;
  setBusy(true);
  $("fund-wallet").hidden = true;
  try {
    wallet = await client.connect();
    show("wallet", `${organizer ? "Organizador" : "Tu billetera"}: ${shortAddress(wallet)} · Testnet`);
    show("connect", "Cambiar o reconectar billetera ↗");
    try {
      pending = parsePending(localStorage.getItem(pendingKey(config, wallet)));
    } catch (e) {
      pendingBroken = true;
      throw e;
    }
    await client.account(wallet);
    if (pending) await reconcile();
    else {
      await refresh();
      status(needsTrustline ? "Agregá USDC a tu billetera con el botón de abajo. Después podés obtener USDC de prueba en Circle." : organizer ? "Billetera del organizador conectada. Confirmá cada llegada en persona." : booking === "Reserved" ? "Tu cupo ya está reservado. Podés cancelar antes del inicio." : balance < event.deposit ? `Necesitás ${formatAmount(event.deposit)} ${client.asset.symbol} de prueba para reservar. Tu saldo todavía no alcanza.` : "Billetera conectada. Revisá tu nombre y apartá tu cupo.");
    }
  } catch (e) {
    if (e.code === "UNFUNDED" && wallet) {
      $("fund-wallet").href = `https://friendbot.stellar.org/?addr=${encodeURIComponent(wallet)}`;
      $("fund-wallet").hidden = false;
    }
    status(errorMessage(e), "error");
  } finally {
    setBusy(false);
  }
}
async function act(action, target = wallet, displayName = null) {
  if (!wallet || busy || pendingBroken || !event) return;
  setBusy(true);
  try {
    if (pending) {
      await reconcile();
      return;
    }
    if (action === "check_in" && !window.confirm(`¿${displayName || "Esta persona"} ya llegó? Al confirmar en Varial, se devolverá su depósito.`)) return;
    if (action === "cancel" && !window.confirm("¿Querés cancelar tu reserva y recuperar el depósito? Tu lugar quedará disponible.")) return;
    if (action === "cancel_event" && !window.confirm("¿Cancelar el evento? Se cerrarán las reservas y cada asistente podrá solicitar su reembolso. Esta cancelación no se puede deshacer.")) return;
    if (action === "claim_no_show" && !window.confirm(`¿Cobrar el depósito de ${displayName || "esta reserva"} por inasistencia? El contrato lo enviará al organizador y la reserva quedará liquidada.`)) return;
    let memo = null;
    if (action === "reserve") {
      const name = $("guest-name").value.trim();
      if (!name) throw new Error("Escribí tu nombre para la lista.");
      status("Guardando tu inscripción privada…");
      ({ memo } = await post(config.guestIntentUrl, { wallet, name }));
    }
    status("Preparando la operación en Stellar Testnet…");
    const prepared = await client.prepare(wallet, action, target, memo);
    status(`Revisá y autorizá en Varial. Comisión máxima estimada: ${formatAmount(prepared.fee)} XLM de prueba.`);
    const signed = await client.sign(wallet, prepared);
    if (action === "reserve") await post(config.guestReceiptUrl, { wallet, hash: signed.hash });
    remember({ hash: signed.hash, action, target, expiresAt: prepared.expiresAt, submissionLedger: prepared.submissionLedger });
    receiptLink(signed.hash);
    status("Enviando la transacción firmada…");
    await client.send(wallet, signed.transaction);
    status("Esperando la confirmación de Stellar…");
    await poll();
  } catch (e) {
    status(pending ? `El resultado todavía no está confirmado. ${errorMessage(e)} Consultá la transacción pendiente.` : errorMessage(e), "error");
  } finally {
    setBusy(false);
  }
}
$("connect").addEventListener("click", connect);
$("trust-usdc").addEventListener("click", () => act("trust_usdc"));
$("refresh").addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    if (pending) await reconcile();
    else {
      await refresh({ reloadGuests: organizer });
      status("Datos actualizados desde Stellar.");
    }
  } catch (e) {
    status(errorMessage(e), "error");
  } finally {
    setBusy(false);
  }
});
$("check-pending").addEventListener("click", async () => {
  if (busy) return;
  setBusy(true);
  try {
    await reconcile();
  } catch (e) {
    status(errorMessage(e), "error");
  } finally {
    setBusy(false);
  }
});
if (organizer) {
  $("cancel-event").addEventListener("click", () => act("cancel_event"));
} else {
  $("reserve").addEventListener("click", () => act("reserve"));
  $("cancel").addEventListener("click", () => act("cancel"));
  $("guest-name").addEventListener("input", renderControls);
}
try {
  client = new ApartaClient(config);
  if (!client.contract) throw new Error("Este evento está en preparación. Las reservas estarán disponibles cuando se configure su contrato.");
  setBusy(true);
  await refresh();
  status(organizer ? "La lista se verifica con los comprobantes de Stellar. Conectá la billetera del organizador para registrar llegadas." : "Datos del evento verificados. Conectá tu billetera para reservar.");
} catch (e) {
  status(errorMessage(e), "error");
} finally {
  setBusy(false);
}
setInterval(() => {
  if (event && !busy) {
    renderEvent();
  }
}, 15e3);
