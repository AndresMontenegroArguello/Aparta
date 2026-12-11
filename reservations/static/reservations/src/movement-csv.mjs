import { explorer, integer } from "./helpers.mjs";

const cell = (value) => {
  let text = String(value);
  if (/^[=+@\-\t\r]/.test(text)) text = "'" + text;
  return '"' + text.replaceAll('"', '""') + '"';
};
export function movementCsv(movements, config, asset, history) {
  const rows = [["network", "asset", "asset_contract", "event_contract", "from_ledger", "to_ledger", "available_history_complete", "event_id", "ledger", "ledger_closed_at_utc", "direction", "amount_units", "decimals", "from", "to", "transaction_hash", "stellar_expert"]];
  for (const movement of movements) rows.push([
    "testnet", asset.symbol, asset.contractId, config.contractId, history.startLedger, history.latestLedger, !history.more,
    movement.id, movement.ledger, movement.at, movement.direction, integer(movement.amount).toString(), 7,
    movement.from, movement.to, movement.hash, explorer(movement.hash),
  ]);
  return '\ufeff' + rows.map((row) => row.map(cell).join(",")).join("\r\n") + "\r\n";
}
