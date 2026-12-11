import copy
import json
from pathlib import Path
import unittest
from check_submission import evidence_issues, history_issues

class SubmissionAuditTest(unittest.TestCase):
    def setUp(self):
        self.data = json.loads((Path(__file__).resolve().parents[1] / 'deployments/testnet-usdc.json').read_text())

    def test_commit_threshold_is_measured_without_accepting_24(self):
        self.assertTrue(history_issues(24))
        self.assertFalse(history_issues(25))

    def test_verified_evidence_is_consistent(self):
        self.assertEqual(evidence_issues(self.data), [])
        self.data['transactions']['ana_cancels_and_refunds'] = self.data['transactions']['ana_reserves']
        self.assertTrue(evidence_issues(self.data))

    def test_incorrect_currency_or_unreturned_money_fails_the_audit(self):
        for field, value in [('network', 'mainnet'), ('asset_issuer', 'wrong'), ('asset_decimals', 6)]:
            data = {**self.data, field: value}
            self.assertTrue(evidence_issues(data))
        data = copy.deepcopy(self.data)
        data['reserve_refund_rehearsal']['after_refund_units'] -= 1
        self.assertTrue(evidence_issues(data))
