import json
import re

from django.contrib.auth.decorators import login_required
from django.db import transaction
from django.http import HttpResponse, JsonResponse
from django.shortcuts import get_object_or_404, redirect, render
from django.urls import reverse
from django.views.decorators.cache import never_cache
from django.views.decorators.csrf import ensure_csrf_cookie
from django.views.decorators.http import require_GET, require_POST

from .models import Event, Guest, new_memo, valid_stellar_address


@require_GET
def health(request):
    return HttpResponse("ok", content_type="text/plain")


@require_GET
def welcome(request):
    event = Event.objects.order_by("-pk").first()
    if event:
        return redirect("event", slug=event.slug)
    return render(request, "reservations/welcome.html")


def event_context(event, mode, guests=()):
    return {
        "event": event,
        "event_url": reverse("event", args=[event.slug]),
        "organizer_url": reverse("organizer", args=[event.slug]),
        "transparency_url": reverse("transparency", args=[event.slug]),
        "aparta_config": {
            "network": "TESTNET",
            "networkPassphrase": "Test SDF Network ; September 2015",
            "rpcUrl": "https://soroban-testnet.stellar.org",
            "contractId": event.contract_id,
            "deployedLedger": event.deployed_ledger,
            "organizerAddress": event.organizer_address,
            "mode": mode,
            "guestIntentUrl": reverse("guest_intent", args=[event.slug]),
            "guestReceiptUrl": reverse("guest_receipt", args=[event.slug]),
            "guests": [
                {
                    "displayName": guest.display_name,
                    "wallet": guest.wallet,
                    "memo": guest.memo,
                    "reservationHash": guest.reservation_hash,
                }
                for guest in guests
            ],
        },
    }


@require_GET
@ensure_csrf_cookie
def event_page(request, slug):
    event = get_object_or_404(Event, slug=slug)
    return render(request, "reservations/event.html", event_context(event, "attendee"))


@require_GET
@never_cache
def transparency_page(request, slug):
    event = get_object_or_404(Event, slug=slug)
    return render(request, "reservations/transparency.html", event_context(event, "transparency"))


@require_GET
@login_required
@never_cache
def organizer_page(request, slug):
    event = get_object_or_404(Event, slug=slug, owner=request.user)
    submitted = event.guests.exclude(reservation_hash="").order_by("created_at")
    context = event_context(event, "organizer", submitted)
    return render(request, "reservations/organizer.html", context)


def read_json(request):
    if request.content_type != "application/json" or len(request.body) > 2048:
        return {}
    try:
        payload = json.loads(request.body)
    except (ValueError, UnicodeError):
        return {}
    return payload if isinstance(payload, dict) else {}


@require_POST
@transaction.atomic
def guest_intent(request, slug):
    event = get_object_or_404(Event, slug=slug)
    payload = read_json(request)
    wallet = payload.get("wallet")
    name = payload.get("name")
    if (
        not valid_stellar_address(wallet, "G")
        or not isinstance(name, str)
        or not 1 <= len(name.strip()) <= 80
        or any(ord(char) < 32 for char in name)
    ):
        return JsonResponse({"error": "Ingresá un nombre y una billetera válidos."}, status=400)
    if not request.session.session_key:
        request.session.create()
    guest, created = Guest.objects.select_for_update().get_or_create(
        event=event,
        wallet=wallet,
        session_key=request.session.session_key,
        defaults={"display_name": name.strip()},
    )
    if not created:
        guest.display_name = name.strip()
        if guest.reservation_hash:
            guest.memo = new_memo()
            guest.reservation_hash = ''
        guest.save(update_fields=['display_name', 'memo', 'reservation_hash'])
    return JsonResponse({"memo": guest.memo})


@require_POST
def guest_receipt(request, slug):
    event = get_object_or_404(Event, slug=slug)
    payload = read_json(request)
    wallet = payload.get("wallet")
    transaction_hash = payload.get("hash")
    if (
        not valid_stellar_address(wallet, "G")
        or not isinstance(transaction_hash, str)
        or not re.fullmatch(r"[0-9a-fA-F]{64}", transaction_hash)
    ):
        return JsonResponse({"error": "El comprobante no es válido."}, status=400)
    if not request.session.session_key:
        return JsonResponse({"error": "No encontramos esta solicitud de reserva."}, status=404)
    updated = event.guests.filter(wallet=wallet, session_key=request.session.session_key).update(
        reservation_hash=transaction_hash.lower(),
    )
    if not updated:
        return JsonResponse({"error": "No encontramos esta solicitud de reserva."}, status=404)
    return JsonResponse({"saved": True})
