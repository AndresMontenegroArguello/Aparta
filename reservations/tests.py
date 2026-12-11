import re
from io import StringIO

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management import call_command, CommandError
from django.test import Client, TestCase
from django.urls import reverse

from .models import Event, Guest

WALLET = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF"
CONTRACT = "CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC"


class ReservationPagesTest(TestCase):
    @classmethod
    def setUpTestData(cls):
        cls.owner = get_user_model().objects.create_user(username="organizer")
        cls.other = get_user_model().objects.create_user(username="other")
        cls.event = Event.objects.create(
            title="Sesión acústica", slug="acustica", venue="San José",
            owner=cls.owner, contract_id=CONTRACT, organizer_address=WALLET,
        )
        cls.event.full_clean()

    def path(self, name):
        return reverse(name, args=[self.event.slug])

    def register(self, client, name="Ana"):
        return client.post(
            self.path("guest_intent"), {"wallet": WALLET, "name": name},
            content_type="application/json",
        )

    def receipt(self, client, value="a" * 64):
        return client.post(
            self.path("guest_receipt"), {"wallet": WALLET, "hash": value},
            content_type="application/json",
        )

    def test_public_registers_a_private_and_session_bound_candidate(self):
        self.assertRedirects(self.client.get("/"), self.path("event"))
        first_response = self.register(self.client)
        self.assertEqual(first_response.status_code, 200)
        first_tag = first_response.json()["memo"]
        self.assertRegex(first_tag, re.compile("[a-f0-9]{64}"))
        self.assertEqual(self.register(self.client).json()["memo"], first_tag)
        self.assertEqual(self.receipt(self.client).status_code, 200)
        other = Client()
        self.assertEqual(self.receipt(other).status_code, 404)
        self.assertNotEqual(self.register(other, "Other").json()["memo"], first_tag)
        self.assertEqual(Guest.objects.get(display_name="Ana").reservation_hash, "a" * 64)
        self.assertNotContains(self.client.get(self.path("event")), "Ana")
        self.assertNotContains(self.client.get(self.path("event")), first_tag)

    def test_only_event_owner_can_see_submitted_receipts(self):
        self.register(self.client, "Ana Confirmada")
        self.receipt(self.client)
        self.register(Client(), "Luis Sin Comprobante")
        self.assertEqual(self.client.get(self.path("organizer")).status_code, 302)
        self.client.force_login(self.other)
        self.assertEqual(self.client.get(self.path("organizer")).status_code, 404)
        self.client.force_login(self.owner)
        roster = self.client.get(self.path("organizer"))
        self.assertContains(roster, "Ana Confirmada")
        self.assertNotContains(roster, "Luis Sin Comprobante")
        self.assertIn("no-store", roster["Cache-Control"])

    def test_transparency_is_public_without_exposing_private_registrations(self):
        memo = self.register(self.client, "Nombre Privado").json()["memo"]
        self.receipt(self.client)
        response = Client().get(self.path("transparency"))
        self.assertEqual(response.status_code, 200)
        self.assertContains(response, CONTRACT)
        self.assertContains(response, "SALDO DEL CONTRATO")
        self.assertNotContains(response, "Nombre Privado")
        self.assertNotContains(response, memo)
        self.assertNotContains(response, "a" * 64)
        self.assertEqual(response.context["aparta_config"]["guests"], [])
        self.assertIn("no-store", response["Cache-Control"])
        self.assertContains(self.client.get(self.path("event")), self.path("transparency"))
        self.assertEqual(self.client.post(self.path("transparency")).status_code, 405)

    def test_intent_and_receipt_require_valid_input(self):
        client = Client(enforce_csrf_checks=True)
        self.assertEqual(self.register(client).status_code, 403)
        response = client.get(self.path("event"))
        token = response.cookies["csrftoken"].value
        invalid = client.post(
            self.path("guest_intent"), {"wallet": "G" + "A" * 55, "name": "Ana"},
            content_type="application/json", HTTP_X_CSRFTOKEN=token,
        )
        self.assertEqual(invalid.status_code, 400)
        self.assertEqual(self.receipt(self.client, "not-a-transaction").status_code, 400)

    def test_deployment_ledger_retains_unknown_legacy_state_and_rejects_out_of_range(self):
        self.assertEqual(self.event.deployed_ledger, 0)
        for value in (-1, 4_294_967_296):
            self.event.deployed_ledger = value
            with self.assertRaises(ValidationError):
                self.event.full_clean()
        self.event.deployed_ledger = 6_186_000
        self.event.full_clean()

    def test_seed_event_validates_metadata_and_does_not_overwrite_ownership(self):
        output = StringIO()
        call_command('seed_event', CONTRACT, WALLET, owner=self.owner.username, slug=self.event.slug, deployed_ledger=6185426, stdout=output)
        self.event.refresh_from_db()
        self.assertEqual(self.event.deployed_ledger, 6185426)
        for contract, owner, ledger, slug in [
            (CONTRACT, self.other.username, 6185426, self.event.slug),
            (CONTRACT, self.owner.username, 100, self.event.slug),
            (CONTRACT, self.owner.username, -1, self.event.slug),
            ('invalid', self.owner.username, 0, 'invalid'),
            ('CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA', self.owner.username, 0, self.event.slug),
        ]:
            with self.assertRaises(CommandError):
                call_command('seed_event', contract, WALLET, owner=owner, deployed_ledger=ledger, slug=slug, stdout=output)
        self.event.refresh_from_db()
        self.assertEqual(self.event.owner, self.owner)
        self.assertEqual(self.event.deployed_ledger, 6185426)
        self.assertEqual(Event.objects.count(), 1)

    def test_rebooking_rotates_the_private_tag_and_drops_the_old_receipt(self):
        first = self.register(self.client).json()['memo']
        self.receipt(self.client)
        second = self.register(self.client, 'Ana Nueva Reserva').json()['memo']
        self.assertNotEqual(first, second)
        guest = Guest.objects.get(event=self.event, wallet=WALLET)
        self.assertEqual(guest.reservation_hash, '')
        self.assertEqual(guest.display_name, 'Ana Nueva Reserva')
        self.assertEqual(self.register(self.client).json()['memo'], second)
        self.assertEqual(Guest.objects.count(), 1)
