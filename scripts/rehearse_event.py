"""Verify a real 1 USDC reservation and refund on an existing Testnet event."""
import argparse
import json
from pathlib import Path
import secrets
from testnet_rehearsal import ledger_time
from testnet_support import Testnet, USDC_CONTRACT, load_deployment

def check_event(event, deployment, now):
    if (event['asset'] != USDC_CONTRACT or event['organizer'] != deployment['accounts']['host']
            or int(event['deposit']) != deployment['deposit_units'] or event['cancelled']
            or int(event['starts_at']) <= now or int(event['pending']) != 0):
        raise ValueError('The event must match the deployment, be open, and have no pending deposits')

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('deployment', type=Path)
    parser.add_argument('--config-directory', type=Path, required=True)
    parser.add_argument('--fund-second-account', action='store_true')
    args = parser.parse_args()
    data = load_deployment(args.deployment)
    chain = Testnet(args.config_directory, data)
    for actor in ('host', 'ana', 'luis'):
        chain.verify_account(actor)
    contract, accounts, deposit = data['contract_id'], data['accounts'], data['deposit_units']
    event = json.loads(chain.invoke(contract, 'host', 'event').stdout)
    check_event(event, data, ledger_time())
    starting = chain.balance(accounts['ana'])
    if starting < deposit or chain.balance(contract) != 0:
        raise RuntimeError('The demo needs funded Ana and an empty escrow')
    print(f'Ana: {starting} USDC units; escrow: 0', flush=True)

    def record(label, result):
        receipt = chain.receipt(result)
        data['transactions'][label] = receipt['hash']
        data.setdefault('transaction_ledgers', {})[label] = receipt['ledger']
        args.deployment.write_text(json.dumps(data, indent=2) + '\n')
        print(f'{label}: https://stellar.expert/explorer/testnet/tx/{receipt["hash"]}', flush=True)

    record('ana_reserves', chain.invoke(contract, 'ana', 'reserve_named', '--attendee', accounts['ana'], '--registration_tag', secrets.token_hex(32), send='yes'))
    if chain.balance(contract) != deposit or chain.balance(accounts['ana']) != starting - deposit:
        raise RuntimeError('Reservation balances did not match the deposit')
    record('ana_cancels_and_refunds', chain.invoke(contract, 'ana', 'cancel', '--attendee', accounts['ana'], send='yes'))
    if chain.balance(contract) != 0 or chain.balance(accounts['ana']) != starting:
        raise RuntimeError('The original USDC balance was not restored')
    if int(json.loads(chain.invoke(contract, 'host', 'event').stdout)['pending']) != 0:
        raise RuntimeError('The cancelled reservation is still pending')
    data['reserve_refund_rehearsal'] = {'attendee': accounts['ana'], 'starting_units': starting, 'after_reservation_units': starting - deposit, 'after_refund_units': starting, 'escrow_final_units': 0}
    if args.fund_second_account and chain.balance(accounts['luis']) < deposit:
        receipt = chain.receipt(chain.invoke(USDC_CONTRACT, 'ana', 'transfer', '--from', accounts['ana'], '--to', accounts['luis'], '--amount', str(deposit), send='yes'))
        data.setdefault('funding_receipts', []).append({**receipt, 'account': accounts['luis'], 'received_units': deposit})
    args.deployment.write_text(json.dumps(data, indent=2) + '\n')
    print('Reserve/refund rehearsal passed. Escrow: 0; pending deposits: 0.', flush=True)

if __name__ == '__main__':
    main()
