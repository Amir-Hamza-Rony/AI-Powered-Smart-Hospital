"""Settings API tests (Phase 13)."""

from decimal import Decimal

from django.contrib.auth import get_user_model
from django.test import TestCase
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.settings.models import HospitalSettings

User = get_user_model()


class SettingsAPITestCase(TestCase):
    def setUp(self):
        self.client = APIClient()
        self.admin = User.objects.create_superuser(
            email="admin@test.com", password="pass1234", first_name="Admin", last_name="User"
        )
        self.doctor = User.objects.create_user(
            email="doctor@test.com", password="pass1234", first_name="Dr", last_name="Smith", role="DOCTOR"
        )
        self.receptionist = User.objects.create_user(
            email="reception@test.com", password="pass1234", first_name="Reception", last_name="User", role="RECEPTIONIST"
        )
        # Ensure settings exist
        HospitalSettings.get_settings()

    def test_superadmin_can_get_settings(self):
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["message"], "Settings retrieved.")
        self.assertIn("hospital_name", response.data["data"])
        self.assertEqual(response.data["data"]["hospital_name"], "Smart Hospital")

    def test_doctor_cannot_get_settings(self):
        self.client.force_authenticate(self.doctor)
        url = reverse("settings")
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_receptionist_cannot_get_settings(self):
        self.client.force_authenticate(self.receptionist)
        url = reverse("settings")
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)

    def test_unauthenticated_cannot_get_settings(self):
        url = reverse("settings")
        response = self.client.get(url)
        self.assertEqual(response.status_code, status.HTTP_401_UNAUTHORIZED)

    def test_superadmin_can_update_settings(self):
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        payload = {
            "hospital_name": "New Hospital Name",
            "hospital_phone": "+1-555-0199",
            "currency": "EUR",
            "tax_rate": "10.50",
            "invoice_prefix": "BILL",
            "slot_duration": 45,
            "buffer_minutes": 10,
            "advance_window_days": 60,
            "max_appointments_per_day": 40,
            "notify_appointments": False,
            "notify_laboratory": True,
            "notify_pharmacy": True,
            "notify_queue": False,
            "notify_system": True,
        }
        response = self.client.patch(url, payload, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.data["message"], "Settings updated.")
        self.assertEqual(response.data["data"]["hospital_name"], "New Hospital Name")
        self.assertEqual(response.data["data"]["hospital_phone"], "+1-555-0199")
        self.assertEqual(response.data["data"]["currency"], "EUR")
        self.assertEqual(response.data["data"]["tax_rate"], "10.50")
        self.assertEqual(response.data["data"]["invoice_prefix"], "BILL")
        self.assertEqual(response.data["data"]["slot_duration"], 45)

        # Verify persistence
        response2 = self.client.get(url)
        self.assertEqual(response2.data["data"]["hospital_name"], "New Hospital Name")
        self.assertEqual(response2.data["data"]["invoice_prefix"], "BILL")

    def test_singleton_enforced(self):
        """Only one settings row should exist."""
        self.assertEqual(HospitalSettings.objects.count(), 1)
        # Creating another should update the same row
        HospitalSettings.objects.create(hospital_name="Duplicate")
        self.assertEqual(HospitalSettings.objects.count(), 1)
        self.assertEqual(HospitalSettings.get_settings().hospital_name, "Duplicate")

    def test_invoice_prefix_used_in_generation(self):
        """Verify that invoice prefix from settings is used."""
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        self.client.patch(url, {"invoice_prefix": "TEST"}, format="json")
        prefix = HospitalSettings.get_invoice_prefix()
        self.assertEqual(prefix, "TEST")

    def test_currency_used_in_generation(self):
        """Verify that currency from settings is used."""
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        self.client.patch(url, {"currency": "GBP"}, format="json")
        currency = HospitalSettings.get_currency()
        self.assertEqual(currency, "GBP")

    def test_slot_duration_used(self):
        """Verify that slot duration from settings is used."""
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        self.client.patch(url, {"slot_duration": 20}, format="json")
        duration = HospitalSettings.get_slot_duration()
        self.assertEqual(duration, 20)

    def test_notification_preferences(self):
        """Verify notification preferences are returned correctly."""
        self.client.force_authenticate(self.admin)
        url = reverse("settings")
        self.client.patch(
            url,
            {
                "notify_appointments": True,
                "notify_laboratory": False,
                "notify_pharmacy": True,
                "notify_queue": False,
                "notify_system": True,
            },
            format="json",
        )
        prefs = HospitalSettings.get_notification_preferences()
        self.assertTrue(prefs["appointments"])
        self.assertFalse(prefs["laboratory"])
        self.assertTrue(prefs["pharmacy"])
        self.assertFalse(prefs["queue"])
        self.assertTrue(prefs["system"])