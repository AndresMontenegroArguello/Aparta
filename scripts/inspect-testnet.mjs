import { Networks } from "@stellar/stellar-sdk";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { ApartaReader } from "../reservations/static/reservations/src/chain-reader.mjs";
import { createHistory, mergeMovements, nextHistoryPage } from "../reservations/static/reservations/src/movements.mjs";

const { values, positionals } = parseArgs({ allowPositionals: true, options: { wasm: { type: "string" }, deployment: { type: "string" } } });
const [contractId, organizerAddress, pages = "1"] = positionals;
if (!contractId || !organizerAddress) throw new Error("Usage: node scripts/inspect-testnet.mjs CONTRACT_ID ORGANIZER_ADDRESS");
if (!/^\d+$/.test(pages) || Number(pages) < 1 || Number(pages) > 100) throw new Error("History pages must be between 1 and 100.");
const reader = new ApartaReader({ network: "TESTNET", networkPassphrase: Networks.TESTNET, rpcUrl: "https://soroban-testnet.stellar.org", contractId, organizerAddress });
const event = await reader.event();
const balance = await reader.balance(contractId);
const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
const wasmSha256 = digest(await reader.server.getContractWasmByContractId(contractId));
if (values.wasm && digest(await readFile(values.wasm)) !== wasmSha256) throw new Error("Deployed Wasm does not match the supplied local build.");
let deploymentLedger;
if (values.deployment) {
  const expected = JSON.parse(await readFile(values.deployment, "utf8"));
  if (expected.network !== "testnet" || expected.contract_id !== contractId || expected.accounts.host !== organizerAddress || expected.asset_contract !== event.asset) throw new Error("Deployment manifest does not match the live event.");
  const receipt = await reader.lookup(expected.transactions.deploy);
  if (receipt.status !== "SUCCESS") throw new Error("Deployment transaction is not verified.");
  deploymentLedger = receipt.ledger;
  if (expected.wasm_sha256 && expected.wasm_sha256 !== wasmSha256) throw new Error("Manifest Wasm hash does not match the deployed code.");
  if (expected.deployed_ledger && expected.deployed_ledger !== deploymentLedger) throw new Error("Manifest deployment ledger does not match its receipt.");
}
let history = createHistory(await reader.server.getHealth(), deploymentLedger ?? 0), movements = [];
for (let index = 0; index < Number(pages) && history.more; index++) {
  const page = await nextHistoryPage(reader, history);
  history = page.history;
  movements = mergeMovements(movements, page.movements);
}
console.log(JSON.stringify({ event, asset: reader.asset, wasmSha256, deploymentLedger, balance, history, movements }, (_, value) => typeof value === "bigint" ? String(value) : value, 2));
