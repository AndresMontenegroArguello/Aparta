import base64
import binascii
import re
import secrets

from django.conf import settings
from django.core.exceptions import ValidationError
from django.core.validators import MaxValueValidator
from django.db import models


def valid_stellar_address(value, prefix):
    if not isinstance(value, str) or not re.fullmatch(f"{prefix}[A-Z2-7]{{55}}", value):
        return False
    decoded = base64.b32decode(value)
    return decoded[-2:] == binascii.crc_hqx(decoded[:-2], 0).to_bytes(2, "little")


def validate_contract_id(value):
    if not valid_stellar_address(value, "C"):
        raise ValidationError("Ingresá una dirección válida de contrato de Stellar.")


def validate_account(value):
    if not valid_stellar_address(value, "G"):
        raise ValidationError("Ingresá una dirección válida de cuenta de Stellar.")


def new_memo():
    return secrets.token_hex(32)


class Event(models.Model):
    title = models.CharField(max_length=120)
    slug = models.SlugField(unique=True)
    venue = models.CharField(max_length=150)
    description = models.TextField(blank=True)
    owner = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT)
    contract_id = models.CharField(max_length=56, unique=True, validators=[validate_contract_id])
    organizer_address = models.CharField(max_length=56, validators=[validate_account])
    deployed_ledger = models.PositiveBigIntegerField(default=0, validators=[MaxValueValidator(4_294_967_295)])

    def __str__(self):
        return self.title


class Guest(models.Model):
    event = models.ForeignKey(Event, on_delete=models.CASCADE, related_name="guests")
    wallet = models.CharField(max_length=56, validators=[validate_account])
    display_name = models.CharField(max_length=80)
    session_key = models.CharField(max_length=40, editable=False)
    memo = models.CharField(max_length=64, unique=True, default=new_memo, editable=False)
    reservation_hash = models.CharField(max_length=64, blank=True, editable=False)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(
                fields=["event", "wallet", "session_key"],
                name="unique_guest_event_wallet_session",
            ),
        ]
