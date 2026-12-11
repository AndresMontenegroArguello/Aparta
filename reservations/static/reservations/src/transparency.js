import { ApartaReader } from "./chain-reader.mjs";
import { dateText, errorMessage, explorer, formatAmount, shortAddress } from "./helpers.mjs";
import { createHistory, mergeMovements, nextHistoryPage } from "./movements.mjs";
import { movementCsv } from "./movement-csv.mjs";

const config = JSON.parse(document.getElementById("aparta-config").textContent);
const $ = (id) => document.getElementById(id);
let client, history, more = false, busy = false, movements = [];

function status(message, kind = "info") {
  $("transparency-status").textContent = message;
  $("transparency-status").dataset.kind = kind;
}
function setBusy(value) {
  busy = value;
  $("transparency").setAttribute("aria-busy", String(value));
  $("refresh-transparency").disabled = value;
  $("more-movements").disabled = value;
  $("export-movements").disabled = value || movements.length === 0;
}
function emptyRow(message) {
  const row = document.createElement("tr"), cell = document.createElement("td");
  cell.colSpan = 5;
  cell.className = "empty-state";
  cell.textContent = message;
  row.append(cell);
  $("movements").replaceChildren(row);
}
function renderMovements() {
  const rows = movements.map((movement) => {
    const row = document.createElement("tr");
    const values = [dateText(Date.parse(movement.at) / 1000), movement.direction === "in" ? "Entrada" : "Salida", `${movement.direction === "in" ? "+" : "−"}${formatAmount(movement.amount)} ${client.asset.symbol}`];
    for (const value of values) {
      const cell = document.createElement("td");
      cell.textContent = value;
      row.append(cell);
    }
    row.children[2].className = "movement-amount";
    row.children[2].dataset.direction = movement.direction;
    const counterparty = document.createElement("td"), address = document.createElement("abbr");
    address.textContent = shortAddress(movement.direction === "in" ? movement.from : movement.to);
    address.title = movement.direction === "in" ? movement.from : movement.to;
    counterparty.append(address);
    const proof = document.createElement("td"), link = document.createElement("a");
    link.textContent = "Ver transacción";
    link.href = explorer(movement.hash);
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    proof.append(link);
    row.append(counterparty, proof);
    return row;
  });
  if (rows.length) $("movements").replaceChildren(...rows);
  else emptyRow("No se encontraron transferencias de este activo en el período consultado.");
  $("movement-count").textContent = `${movements.length} ${movements.length === 1 ? "movimiento cargado" : "movimientos cargados"}${more ? " · Quedan páginas por consultar." : "."}`;
  $("more-movements").hidden = !more;
}
async function loadPage() {
  const page = await nextHistoryPage(client, history);
  movements = mergeMovements(movements, page.movements);
  history = page.history;
  more = history.more;
  $("history-window").textContent = `Movimientos consultados entre los ledgers ${history.startLedger} y ${history.latestLedger}. El historial disponible comienza el ${dateText(Number(history.oldestLedgerCloseTime))} (Costa Rica).`;
  renderMovements();
}
async function refresh() {
  if (busy) return;
  setBusy(true);
  movements = [];
  more = false;
  $("more-movements").hidden = true;
  for (const id of ["escrow-balance", "pending-deposits", "deposit-amount"]) $(id).textContent = "—";
  $("balance-observed").textContent = "Consultando el saldo…";
  $("event-phase").textContent = "Consultando…";
  $("history-window").textContent = "Consultando el período disponible…";
  $("movement-count").textContent = "";
  emptyRow("Cargando movimientos…");
  status("Actualizando los fondos y las transferencias desde Stellar…");
  try {
    client = new ApartaReader(config);
    const event = await client.event();
    const balance = await client.balance(config.contractId);
    for (const label of document.querySelectorAll("[data-asset-symbol]")) label.textContent = client.asset.symbol;
    $("escrow-balance").textContent = formatAmount(balance);
    $("pending-deposits").textContent = String(event.pending);
    $("deposit-amount").textContent = `${formatAmount(event.deposit)} ${client.asset.symbol} de prueba`;
    const now = BigInt(Math.floor(Date.now() / 1000));
    $("event-phase").textContent = event.cancelled ? "Cancelado" : now < event.starts_at ? "Reservas abiertas" : now < event.closes_at ? "En curso" : "Finalizado";
    $("balance-observed").textContent = `Saldo consultado el ${dateText(Date.now() / 1000)} (Costa Rica).`;
    $("asset-explorer").href = `https://stellar.expert/explorer/testnet/contract/${client.asset.contractId}`;
    $("asset-explorer").hidden = false;
    $("asset-identity").textContent = client.asset.issuer ? `USDC de Circle en Testnet · Emisor: ${client.asset.issuer}` : "Este despliegue anterior utiliza XLM de Testnet.";
    history = createHistory(await client.server.getHealth(), config.deployedLedger ?? 0);
    await loadPage();
    status(more ? "Saldo y movimientos recientes consultados. Podés cargar los períodos anteriores del historial disponible." : "Saldo y movimientos consultados directamente en Stellar Testnet.", "success");
  } catch (error) {
    status(`No pudimos completar la consulta. ${errorMessage(error)}`, "error");
    emptyRow("Historial sin verificar. Actualizá para volver a consultar.");
  } finally {
    setBusy(false);
  }
}
$("refresh-transparency").addEventListener("click", refresh);
$("export-movements").addEventListener("click", () => {
  if (busy || !history || !movements.length) return;
  const url = URL.createObjectURL(new Blob([movementCsv(movements, config, client.asset, history)], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = `aparta-${config.contractId.slice(0, 8)}.csv`;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
});
$("more-movements").addEventListener("click", async () => {
  if (busy || !more) return;
  setBusy(true);
  try {
    await loadPage();
    status(more ? "Página consultada. Todavía quedan movimientos por cargar." : "Período disponible consultado por completo.", "success");
  } catch (error) {
    status(`No pudimos cargar la siguiente página. ${errorMessage(error)} Actualizá si el período disponible cambió.`, "error");
  } finally {
    setBusy(false);
  }
});
await refresh();
