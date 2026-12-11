from django.urls import path

from . import views

urlpatterns = [
    path("", views.welcome, name="welcome"),
    path("health/", views.health, name="health"),
    path("e/<slug:slug>/", views.event_page, name="event"),
    path("e/<slug:slug>/manage/", views.organizer_page, name="organizer"),
    path("e/<slug:slug>/transparency/", views.transparency_page, name="transparency"),
    path("e/<slug:slug>/intent/", views.guest_intent, name="guest_intent"),
    path("e/<slug:slug>/receipt/", views.guest_receipt, name="guest_receipt"),
]
