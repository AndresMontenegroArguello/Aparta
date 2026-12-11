import os

from django.contrib.auth import get_user_model
from django.core.exceptions import ValidationError
from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils.text import slugify

from reservations.models import Event


class Command(BaseCommand):
    help = "Link the Django demo to an existing Aparta Testnet contract."

    def add_arguments(self, parser):
        parser.add_argument("contract_id", nargs="?", default=os.getenv("APARTA_CONTRACT_ID"))
        parser.add_argument("organizer_address", nargs="?", default=os.getenv("APARTA_ORGANIZER_ADDRESS"))
        parser.add_argument("--owner", default=os.getenv("APARTA_OWNER"), help="Django username")
        parser.add_argument("--title", default="Sesión acústica en San José")
        parser.add_argument("--venue", default="San José, Costa Rica")
        parser.add_argument("--slug", default=os.getenv("APARTA_EVENT_SLUG", "sesion-acustica"))
        parser.add_argument(
            "--description",
            default="Una sesión de aforo limitado para encontrarnos y escuchar música en vivo.",
        )

    @transaction.atomic
    def handle(self, *args, **options):
        if not all(options[field] for field in ("contract_id", "organizer_address", "owner")):
            raise CommandError("Provide the contract ID, organizer wallet, and Django username.")
        users = get_user_model().objects
        try:
            owner = users.get(username=options["owner"])
        except get_user_model().DoesNotExist as error:
            password = os.getenv("APARTA_OWNER_PASSWORD")
            if not password:
                raise CommandError("Create the organizer's Django user first.") from error
            owner = users.create_user(username=options["owner"], password=password)

        event, created = Event.objects.get_or_create(
            contract_id=options["contract_id"],
            defaults={
                "title": options["title"], "slug": slugify(options["slug"]),
                "venue": options["venue"], "description": options["description"],
                "owner": owner, "organizer_address": options["organizer_address"],
            },
        )
        if not created and (event.owner_id != owner.pk
                            or event.organizer_address != options["organizer_address"]):
            raise CommandError("This contract is already linked to a different organizer.")
        try:
            event.full_clean()
        except ValidationError as error:
            raise CommandError(str(error)) from error
        self.stdout.write(self.style.SUCCESS(f"Event: /e/{event.slug}/"))
