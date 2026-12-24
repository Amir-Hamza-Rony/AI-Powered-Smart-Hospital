"""Settings models for hospital configuration (Phase 13).

Singleton pattern: only one HospitalSettings row should exist.
All fields are optional with sensible defaults.
"""

import uuid

from django.conf import settings
from django.db import models
from django.utils import timezone


class HospitalSettingsManager(models.Manager):
    def get_queryset(self):
        return super().get_queryset()

    def create(self, **kwargs):
        # Enforce singleton: update existing or create first
        existing = self.first()
        if existing:
            for key, value in kwargs.items():
                setattr(existing, key, value)
            existing.save()
            return existing
        return super().create(**kwargs)

    def get_or_create_singleton(self, defaults=None):
        """Get the singleton instance or create it with defaults."""
        existing = self.first()
        if existing:
            return existing, False
        return self.create(**(defaults or {})), True


class TimeZone(models.TextChoices):
    UTC = "UTC", "UTC"
    US_EASTERN = "America/New_York", "US Eastern (ET)"
    US_CENTRAL = "America/Chicago", "US Central (CT)"
    US_MOUNTAIN = "America/Denver", "US Mountain (MT)"
    US_PACIFIC = "America/Los_Angeles", "US Pacific (PT)"
    EUROPE_LONDON = "Europe/London", "Europe/London (GMT/BST)"
    EUROPE_PARIS = "Europe/Paris", "Europe/Paris (CET/CEST)"
    ASIA_DUBAI = "Asia/Dubai", "Asia/Dubai (GST)"
    ASIA_KOLKATA = "Asia/Kolkata", "Asia/Kolkata (IST)"
    ASIA_SINGAPORE = "Asia/Singapore", "Asia/Singapore (SGT)"
    ASIA_TOKYO = "Asia/Tokyo", "Asia/Tokyo (JST)"
    AUSTRALIA_SYDNEY = "Australia/Sydney", "Australia/Sydney (AEST/AEDT)"


class Currency(models.TextChoices):
    USD = "USD", "US Dollar ($)"
    EUR = "EUR", "Euro (€)"
    GBP = "GBP", "British Pound (£)"
    AED = "AED", "UAE Dirham (د.إ)"
    INR = "INR", "Indian Rupee (₹)"
    SGD = "SGD", "Singapore Dollar (S$)"
    AUD = "AUD", "Australian Dollar (A$)"
    CAD = "CAD", "Canadian Dollar (C$)"


class HospitalSettings(models.Model):
    """Singleton hospital configuration."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)

    # Hospital Profile
    hospital_name = models.CharField(max_length=120, default="Smart Hospital")
    hospital_email = models.EmailField(blank=True, default="")
    hospital_phone = models.CharField(max_length=30, blank=True, default="")
    hospital_address = models.TextField(blank=True, default="")
    timezone = models.CharField(
        max_length=40, choices=TimeZone.choices, default=TimeZone.UTC
    )

    # Currency & Tax
    currency = models.CharField(
        max_length=3, choices=Currency.choices, default=Currency.USD
    )
    tax_rate = models.DecimalField(
        max_digits=5, decimal_places=2, default=0, help_text="Tax rate as percentage (e.g., 5.00 for 5%)"
    )
    invoice_prefix = models.CharField(
        max_length=10, default="INV", help_text="Prefix for generated invoice numbers"
    )

    # Appointment Settings
    slot_duration = models.PositiveIntegerField(
        default=30, help_text="Appointment slot duration in minutes"
    )
    buffer_minutes = models.PositiveIntegerField(
        default=5, help_text="Buffer time between appointments in minutes"
    )
    advance_window_days = models.PositiveIntegerField(
        default=90, help_text="How far in advance appointments can be booked (days)"
    )
    max_appointments_per_day = models.PositiveIntegerField(
        default=50, help_text="Maximum appointments per day per doctor"
    )

    # Notification Preferences (in-app notification types)
    notify_appointments = models.BooleanField(default=True)
    notify_laboratory = models.BooleanField(default=True)
    notify_pharmacy = models.BooleanField(default=True)
    notify_queue = models.BooleanField(default=True)
    notify_system = models.BooleanField(default=True)

    # Metadata
    updated_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name="updated_settings"
    )
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    objects = HospitalSettingsManager()

    class Meta:
        verbose_name = "Hospital Settings"
        verbose_name_plural = "Hospital Settings"

    def __str__(self) -> str:
        return f"Settings ({self.hospital_name})"

    @classmethod
    def get_settings(cls) -> "HospitalSettings":
        """Get or create the singleton settings instance."""
        return cls.objects.get_or_create_singleton({
            "hospital_name": "Smart Hospital",
            "currency": Currency.USD,
            "invoice_prefix": "INV",
            "slot_duration": 30,
            "buffer_minutes": 5,
            "advance_window_days": 90,
            "max_appointments_per_day": 50,
        })[0]

    @classmethod
    def get_invoice_prefix(cls) -> str:
        """Get the current invoice prefix."""
        return cls.get_settings().invoice_prefix

    @classmethod
    def get_currency(cls) -> str:
        """Get the current currency code."""
        return cls.get_settings().currency

    @classmethod
    def get_slot_duration(cls) -> int:
        """Get the current appointment slot duration in minutes."""
        return cls.get_settings().slot_duration

    @classmethod
    def get_timezone(cls) -> str:
        """Get the current timezone."""
        return cls.get_settings().timezone

    @classmethod
    def get_notification_preferences(cls) -> dict:
        """Get notification preferences as a dict."""
        s = cls.get_settings()
        return {
            "appointments": s.notify_appointments,
            "laboratory": s.notify_laboratory,
            "pharmacy": s.notify_pharmacy,
            "queue": s.notify_queue,
            "system": s.notify_system,
        }