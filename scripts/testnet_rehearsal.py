"""Deploy and rehearse Aparta with Circle USDC on Stellar Testnet."""

import argparse
import json
from pathlib import Path
import re
import secrets
import subprocess
import time

RPC = "https://soroban-testnet.stellar.org/"
EXPLORER = "https://stellar.expert/explorer/testnet"
DEPOSIT = 10_000_000
USDC_ISSUER = "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5"


def rpc(method, params=None):
    body = json.dumps({"jsonrpc": "2.0", "id": 1, "method": method, "params": params or {}})
    response = subprocess.run(
        ["curl", "--fail", "--silent", "--show-error", "--max-time", "15",
         "-H", "Content-Type: application/json", "--data-binary", body, RPC],
        text=True, capture_output=True, check=True,
    )
    result = json.loads(response.stdout)
    if "error" in result:
        raise RuntimeError(f"{method}: {result['error']}")
    return result["result"]


def ledger_time():
    return int(rpc("getHealth")["latestLedgerCloseTime"])


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("wasm", type=Path)
    parser.add_argument("run_directory", type=Path, help="Empty private directory for demo credentials and public evidence.")
    parser.add_argument("--reuse-funded-accounts", action="store_true")
    parser.add_argument("--config-directory", type=Path, help="Existing private Stellar CLI configuration.")
    parser.add_argument("--review-event", action="store_true", help="Deploy a three-day demo booking window and stop.")
    parser.add_argument("--asset", choices=("usdc", "native"), default="usdc", help="Circle Testnet USDC by default; native preserves the previous XLM rehearsal.")
    parser.add_argument("--prepare-only", action="store_true", help="Prepare accounts and USDC trustlines, then print faucet instructions without deploying.")
    args = parser.parse_args()
    args.run_directory.mkdir(mode=0o700, parents=True, exist_ok=True)
    config = args.config_directory or args.run_directory / "stellar"
    config.mkdir(mode=0o700, exist_ok=args.reuse_funded_accounts)
    network = ["--network", "testnet"]

    def stellar(*argv, check=True):
        process = subprocess.run(
            ["stellar", "--config-dir", str(config), "--no-cache", *argv],
            text=True, capture_output=True, timeout=75, check=False,
        )
        if process.returncode and check:
            raise RuntimeError(process.stderr.strip() or f"Stellar CLI exited {process.returncode}")
        return process

    def tx_hash(process):
        lines = [line for line in process.stderr.splitlines() if "hash" in line.lower() or "/tx/" in line]
        for line in reversed(lines):
            match = re.search(r"\b[0-9a-f]{64}\b", line, re.I)
            if match:
                value = match[0].lower()
                if rpc("getTransaction", {"hash": value})["status"] == "SUCCESS":
                    return value
        raise RuntimeError("Could not verify the transaction hash from the Stellar CLI")

    accounts = {}
    print("Preparing three Testnet identities", flush=True)
    for alias in ("host", "ana", "luis"):
        if not args.reuse_funded_accounts:
            stellar("keys", "generate", alias, *network, "--fund")
        accounts[alias] = stellar("keys", "address", alias).stdout.strip()
    asset_spec = f"USDC:{USDC_ISSUER}" if args.asset == "usdc" else "native"
    asset = stellar("contract", "id", "asset", *network, "--asset", asset_spec).stdout.strip()
    if not re.fullmatch(r"C[A-Z2-7]{55}", asset):
        raise RuntimeError("Could not derive the Testnet asset contract")

    def invoke(contract, actor, *function, send="no", check=True):
        return stellar("contract", "invoke", *network, "--id", contract, "--source", actor,
                       "--send", send, "--", *function, check=check)

    if args.asset == "usdc":
        print("Preparing Circle Testnet USDC trustlines", flush=True)
        for alias in accounts:
            stellar("tx", "new", "change-trust", *network, "--source", alias, "--line", asset_spec)
    probe = invoke(asset, "host", "balance", "--id", accounts["host"], check=False)
    if probe.returncode and ("not found" in probe.stderr.lower() or "missing" in probe.stderr.lower()):
        stellar("contract", "asset", "deploy", *network, "--source", "host", "--asset", asset_spec)
        invoke(asset, "host", "balance", "--id", accounts["host"])
    elif probe.returncode:
        raise RuntimeError(probe.stderr.strip())

    if args.prepare_only:
        print(json.dumps({"network": "testnet", "asset_contract": asset, "accounts": accounts}, indent=2), flush=True)
        print("Choose Stellar Testnet at https://faucet.circle.com/ and fund Ana and Luis before running the rehearsal with --reuse-funded-accounts.", flush=True)
        return
    if args.asset == "usdc" and not args.review_event:
        for alias in ("ana", "luis"):
            amount = int(invoke(asset, "host", "balance", "--id", accounts[alias]).stdout.strip().strip('"'))
            if amount < DEPOSIT:
                raise RuntimeError(f"{alias} needs at least 1 Circle Testnet USDC. Request tokens at https://faucet.circle.com/ for {accounts[alias]}, then rerun with --reuse-funded-accounts.")

    starts = ledger_time() + (3 * 24 * 3600 if args.review_event else 120)
    closes = starts + (4 * 3600 if args.review_event else 240)
    deploy = stellar(
        "contract", "deploy", *network, "--source", "host", "--wasm", str(args.wasm.resolve()),
        "--", "--organizer", accounts["host"], "--asset", asset, "--deposit", str(DEPOSIT),
        "--capacity", "1", "--starts_at", str(starts), "--closes_at", str(closes),
    )
    contract = deploy.stdout.strip()
    if not re.fullmatch(r"C[A-Z2-7]{55}", contract):
        raise RuntimeError(f"Unexpected CLI deployment result: {contract!r}")
    print(f"Deployed {contract}; reservations close at ledger time {starts}", flush=True)

    evidence = {
        "network": "testnet", "contract_id": contract, "asset_contract": asset,
        "asset_symbol": "USDC" if args.asset == "usdc" else "XLM",
        "asset_issuer": USDC_ISSUER if args.asset == "usdc" else None,
        "deposit_units": DEPOSIT, "asset_decimals": 7,
        "accounts": accounts, "starts_at": starts, "closes_at": closes, "transactions": {},
    }
    evidence_file = args.run_directory / "evidence.json"

    def record(label, process):
        evidence["transactions"][label] = tx_hash(process)
        evidence_file.write_text(json.dumps(evidence, indent=2) + "\n")
        print(f"{label}: {EXPLORER}/tx/{evidence['transactions'][label]}", flush=True)

    def assert_held(expected):
        balance = invoke(asset, "host", "balance", "--id", contract).stdout.strip().strip('"')
        if int(balance) != expected:
            raise RuntimeError(f"Expected {expected} token units in escrow; observed {balance}")

    record("deploy", deploy)
    if args.review_event:
        print(f"Review event is ready. Public configuration path: {evidence_file}", flush=True)
        return

    def reserve(alias):
        tag = secrets.token_hex(32)
        return invoke(contract, alias, "reserve_named", "--attendee", accounts[alias],
                      "--registration_tag", tag, send="yes")

    record("ana_reserves", reserve("ana"))
    assert_held(DEPOSIT)
    record("ana_cancels_and_refunds", invoke(contract, "ana", "cancel", "--attendee", accounts["ana"], send="yes"))
    assert_held(0)
    record("luis_takes_released_seat", reserve("luis"))
    assert_held(DEPOSIT)
    print("Waiting for the ledger to open check-in", flush=True)
    while ledger_time() < starts:
        time.sleep(3)
    record("luis_checks_in_and_refunds", invoke(contract, "host", "check_in", "--attendee", accounts["luis"], send="yes"))
    assert_held(0)
    booking = invoke(contract, "host", "booking", "--attendee", accounts["luis"]).stdout.strip()
    if "Attended" not in booking:
        raise RuntimeError(f"Expected the Attended booking state; got {booking!r}")
    evidence["escrow_final_units"] = 0
    evidence["luis_booking"] = "Attended"
    evidence_file.write_text(json.dumps(evidence, indent=2) + "\n")
    print(f"Rehearsal passed. Public evidence path: {evidence_file}", flush=True)


if __name__ == "__main__":
    main()
