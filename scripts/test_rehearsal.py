import unittest
from rehearse_event import check_event
from testnet_support import USDC_CONTRACT

class EventPreflightTest(unittest.TestCase):
    def test_occupied_closed_or_mismatched_events_are_never_rehearsed(self):
        deployment = {'accounts': {'host': 'organizer'}, 'deposit_units': 10_000_000}
        event = {'asset': USDC_CONTRACT, 'organizer': 'organizer', 'deposit': '10000000', 'starts_at': 100, 'cancelled': False, 'pending': 0}
        check_event(event, deployment, 99)
        for key, value in [('asset', 'different'), ('organizer', 'different'), ('deposit', 1), ('starts_at', 99), ('cancelled', True), ('pending', 1)]:
            with self.assertRaises(ValueError):
                check_event({**event, key: value}, deployment, 99)
