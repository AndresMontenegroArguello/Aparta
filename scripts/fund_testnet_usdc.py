"""Obtain at most 2 Circle Testnet USDC with at most 5 free Testnet XLM."""
import argparse
from decimal import Decimal
import json
from pathlib import Path
from urllib.parse import urlencode
from urllib.request import urlopen

from testnet_support import Testnet, USDC_ISSUER, load_deployment

def payment_args(actor, address, units, maximum):
    if actor not in {'ana', 'luis'} or not 0 < units <= 20_000_000 or not 0 < maximum <= 50_000_000:
        raise ValueError('Demo funding is capped at 2 USDC and 5 Testnet XLM')
    return ['tx', 'new', 'path-payment-strict-receive', '--network', 'testnet', '--source', actor,
            '--send-asset', 'native', '--send-max', str(maximum), '--destination', address,
            '--dest-asset', f'USDC:{USDC_ISSUER}', '--dest-amount', str(units)]

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('deployment', type=Path)
    parser.add_argument('--config-directory', type=Path, required=True)
    parser.add_argument('--account', choices=['ana', 'luis'], default='ana')
    args = parser.parse_args()
    data = load_deployment(args.deployment)
    chain = Testnet(args.config_directory, data)
    chain.verify_account(args.account)
    address = data['accounts'][args.account]
    if chain.balance(address) >= 20_000_000:
        print('Demo account already has at least 2 Testnet USDC; no funding transaction sent.')
        return
    query = urlencode({'source_assets': 'native', 'destination_asset_type': 'credit_alphanum4', 'destination_asset_code': 'USDC', 'destination_asset_issuer': USDC_ISSUER, 'destination_amount': '2'})
    with urlopen('https://horizon-testnet.stellar.org/paths/strict-receive?' + query, timeout=20) as response:
        paths = json.load(response)['_embedded']['records']
    direct = [p for p in paths if not p['path'] and Decimal(p['source_amount']) <= Decimal('5') and p['destination_asset_issuer'] == USDC_ISSUER]
    if not direct:
        raise SystemExit('No direct Testnet quote within the 5 XLM cap. No transaction sent.')
    before = chain.balance(address)
    receipt = chain.receipt(chain.run(*payment_args(args.account, address, 20_000_000, 50_000_000)))
    if chain.balance(address) != before + 20_000_000:
        raise RuntimeError('The expected Testnet USDC funding was not observed')
    data.setdefault('funding_receipts', []).append({**receipt, 'account': address, 'received_units': 20_000_000, 'maximum_testnet_xlm_units': 50_000_000})
    args.deployment.write_text(json.dumps(data, indent=2) + '\n')
    print(json.dumps(receipt), flush=True)

if __name__ == '__main__':
    main()
