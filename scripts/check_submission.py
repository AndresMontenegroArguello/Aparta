"""Audit local submission artifacts and real, non-empty commits. No network or keys needed."""
import json
from pathlib import Path
import re
import subprocess
import sys
from testnet_support import USDC_CONTRACT, USDC_ISSUER

ROOT = Path(__file__).resolve().parents[1]
REQUIRED = [
    'README.md', 'Cargo.lock', 'src/lib.rs', 'src/test.rs', 'package-lock.json',
    'reservations/templates/reservations/event.html', 'reservations/templates/reservations/transparency.html',
    'reservations/static/reservations/dist/aparta.js', 'reservations/static/reservations/dist/transparency.js',
    'deployments/testnet-usdc.json', 'deployments/testnet-usdc-rehearsal.json', 'docs/REVIEW.md',
]

def evidence_issues(data):
    issues = []
    if data.get('network') != 'testnet' or data.get('asset_contract') != USDC_CONTRACT or data.get('asset_issuer') != USDC_ISSUER or data.get('asset_decimals') != 7:
        issues.append('Deployment must use Circle USDC on Testnet with seven decimals.')
    deposit = data.get('deposit_units', 0)
    if deposit != 10_000_000:
        issues.append('Expected the documented 1 USDC deposit.')
    hashes = [data.get('transactions', {}).get(key, '') for key in ('deploy', 'ana_reserves', 'ana_cancels_and_refunds')]
    if any(not re.fullmatch('[0-9a-f]{64}', value) for value in hashes) or len(set(hashes)) != 3:
        issues.append('Distinct deployment, reserve and refund receipts are required.')
    sample = data.get('reserve_refund_rehearsal', {})
    before = sample.get('starting_units', -1)
    if not (before >= deposit > 0 and sample.get('after_reservation_units') == before - deposit and sample.get('after_refund_units') == before and sample.get('escrow_final_units') == 0):
        issues.append('Verified reserve/refund balances are missing or inconsistent.')
    if not re.fullmatch('[0-9a-f]{64}', data.get('wasm_sha256', '')) or data.get('deployed_ledger', 0) <= 0:
        issues.append('A verified deployed-code hash and ledger are required.')
    return issues

def history_issues(nonempty_count):
    return [] if nonempty_count >= 25 else [f'Need at least 25 non-empty commits; found {nonempty_count}.']

def git(*args):
    return subprocess.run(['git', *args], cwd=ROOT, check=True, capture_output=True, text=True).stdout.strip()

def main():
    issues = [f'Missing required artifact: {path}' for path in REQUIRED if not (ROOT / path).is_file()]
    commits = git('rev-list', 'HEAD').splitlines()
    nonempty = sum(bool(git('diff-tree', '--root', '--no-commit-id', '--name-only', '-r', commit)) for commit in commits)
    issues += history_issues(nonempty)
    manifest = ROOT / 'deployments/testnet-usdc.json'
    if manifest.is_file():
        issues += evidence_issues(json.loads(manifest.read_text()))
    if git('status', '--porcelain'):
        issues.append('Commit the remaining worktree changes before delivery.')
    print(f'Non-empty commits: {nonempty}; required repository artifacts: {len(REQUIRED)}')
    for issue in issues:
        print('FAIL:', issue)
    if issues:
        return 1
    print('PASS: repository submission audit. Use inspect-testnet.mjs for live receipt and Wasm verification.')
    return 0

if __name__ == '__main__':
    sys.exit(main())
