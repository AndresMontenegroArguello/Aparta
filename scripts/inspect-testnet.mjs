import { Networks } from "@stellar/stellar-sdk";
import { ApartaReader } from "../reservations/static/reservations/src/chain-reader.mjs";
import { createHistory, mergeMovements, nextHistoryPage } from "../reservations/static/reservations/src/movements.mjs";

const [contractId, organizerAddress, pages = "1"] = process.argv.slice(2);
if (!contractId || !organizerAddress) throw new Error("Usage: node scripts/inspect-testnet.mjs CONTRACT_ID ORGANIZER_ADDRESS");
const reader = new ApartaReader({ network: "TESTNET", networkPassphrase: Networks.TESTNET, rpcUrl: "https://soroban-testnet.stellar.org", contractId, organizerAddress });
const event = await reader.event();
const balance = await reader.balance(contractId);
let history = createHistory(await reader.server.getHealth()), movements = [];
for (let index = 0; index < Number(pages) && history.more; index++) {
  const page = await nextHistoryPage(reader, history);
  history = page.history;
  movements = mergeMovements(movements, page.movements);
}
console.log(JSON.stringify({ event, asset: reader.asset, balance, history, movements }, (_, value) => typeof value === "bigint" ? String(value) : value, 2));
