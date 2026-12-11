import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from fund_testnet_usdc import payment_args
from testnet_support import load_deployment

class FundingTest(unittest.TestCase):
    def test_funding_is_capped_and_testnet_only(self):
        args = payment_args('ana', 'DEMO', 20_000_000, 50_000_000)
        self.assertEqual(args[args.index('--network') + 1], 'testnet')
        for actor, units, maximum in [('host', 1, 1), ('ana', 20_000_001, 1), ('ana', 1, 50_000_001), ('ana', 0, 1)]:
            with self.assertRaises(ValueError):
                payment_args(actor, 'DEMO', units, maximum)

    def test_public_metadata_cannot_select_mainnet_or_a_different_usdc(self):
        source = json.loads((Path(__file__).resolve().parents[1] / 'deployments/testnet-usdc.json').read_text())
        with TemporaryDirectory() as directory:
            path = Path(directory) / 'deployment.json'
            for key, value in [('network', 'mainnet'), ('asset_issuer', 'someone_else'), ('asset_decimals', 6)]:
                path.write_text(json.dumps({**source, key: value}))
                with self.assertRaises(ValueError):
                    load_deployment(path)
