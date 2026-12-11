"""Shared CLI and receipt checks. These helpers always select Stellar Testnet."""
import json
from pathlib import Path
import re
import subprocess

from testnet_rehearsal import rpc

USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5'
USDC_CONTRACT = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA'

def load_deployment(path):
    data = json.loads(Path(path).read_text())
    if data.get('network') != 'testnet' or data.get('asset_contract') != USDC_CONTRACT or data.get('asset_issuer') != USDC_ISSUER:
        raise ValueError('Only Circle USDC on Stellar Testnet is supported')
    if data.get('deposit_units') != 10_000_000 or data.get('asset_decimals') != 7:
        raise ValueError('The rehearsal expects a 1 USDC deposit with seven decimals')
    return data

class Testnet:
    def __init__(self, config_directory, deployment):
        self.config = str(Path(config_directory).resolve())
        self.deployment = deployment

    def run(self, *args, check=True):
        result = subprocess.run(['stellar', '--config-dir', self.config, '--no-cache', *args], capture_output=True, text=True, timeout=90)
        if check and result.returncode:
            raise RuntimeError(result.stderr.strip() or 'Stellar CLI failed')
        return result

    def verify_account(self, actor):
        if self.run('keys', 'address', actor).stdout.strip() != self.deployment['accounts'][actor]:
            raise ValueError('CLI account does not match the public deployment')

    def invoke(self, contract, actor, *args, send='no', check=True):
        return self.run('contract', 'invoke', '--network', 'testnet', '--id', contract, '--source', actor, '--send', send, '--', *args, check=check)

    def balance(self, address):
        return int(json.loads(self.invoke(USDC_CONTRACT, 'host', 'balance', '--id', address).stdout))

    def receipt(self, process):
        for line in reversed(process.stderr.splitlines()):
            if 'hash' not in line.lower() and '/tx/' not in line:
                continue
            match = re.search(r'\b[0-9a-f]{64}\b', line, re.I)
            if match:
                transaction = rpc('getTransaction', {'hash': match[0]})
                if transaction['status'] == 'SUCCESS':
                    return {'hash': match[0].lower(), 'ledger': transaction['ledger']}
        raise RuntimeError('No successful Testnet transaction receipt found')
