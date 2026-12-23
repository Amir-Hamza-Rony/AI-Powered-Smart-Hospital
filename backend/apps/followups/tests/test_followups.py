"""Follow-up API tests: CRUD, validation, filtering, permissions, audit."""

from django.urls import reverse
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User
from apps.audit.models import AuditLog
from apps.doctors.models import Doctor
from apps.followups.models import FollowUp
from apps.patients.models import Patient


def make_user(email, role, staff=False, superuser=False):
    return User.objects.create_user(
        email=email, password="StrongPass123", first_name="Test",
        last_name="User", role=role, is_staff=staff, is_superuser=superuser)


class FollowUpApiTests(APITestCase):
    def setUp(self):
        self.doctor_user = make_user("doctor@example.com", Role.DOCTOR, staff=True)
        self.receptionist = make_user("recep@example.com", Role.RECEPTIONIST)
        self.patient_user = make_user("patient@example.com", Role.PATIENT)
        self.patient = Patient.objects.create(
            first_name="Test", last_name="Patient", date_of_birth="1990-01-01",
            gender="Male", phone="+8801715000001", nid="198501010011",
            emergency_contact="Kin", emergency_phone="+8801715000002")
        self.doctor = Doctor.objects.create(
            first_name="Doc", last_name="Tor", specialization="General Medicine",
            registration_no="BMDC-A-70001", phone="+8801715000011")

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def _payload(self, **overrides):
        data = {
            "patient": str(self.patient.id),
            "doctor": str(self.doctor.id),
            "date": "2026-10-15",
            "type": "Consultation",
            "note": "Review BP log and lipid profile.",
        }
        data.update(overrides)
        return data

    def test_unauthenticated_cannot_list(self):
        self.assertEqual(
            self.client.get(reverse("follow-ups-list")).status_code,
            status.HTTP_401_UNAUTHORIZED)

    def test_patient_role_cannot_list_or_create(self):
        self._auth(self.patient_user)
        self.assertEqual(
            self.client.get(reverse("follow-ups-list")).status_code,
            status.HTTP_403_FORBIDDEN)
        self.assertEqual(
            self.client.post(reverse("follow-ups-list"), self._payload(), format="json").status_code,
            status.HTTP_403_FORBIDDEN)

    def test_staff_can_create_follow_up_and_audit(self):
        self._auth(self.doctor_user)
        response = self.client.post(
            reverse("follow-ups-list"), self._payload(), format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        body = response.json()
        self.assertTrue(body["success"])
        data = body["data"]
        self.assertEqual(data["status"], "Pending")
        self.assertEqual(data["patient_name"], "Test Patient")
        self.assertEqual(data["doctor_name"], "Doc Tor")
        self.assertEqual(data["type_display"], "Consultation")
        self.assertEqual(data["note"], "Review BP log and lipid profile.")
        self.assertTrue(AuditLog.objects.filter(
            action="FOLLOWUP_CREATED", object_id=data["id"]).exists())

    def test_missing_patient_date_note_rejected(self):
        self._auth(self.receptionist)
        response = self.client.post(
            reverse("follow-ups-list"), {"type": "Consultation"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        errors = response.json()["errors"]
        self.assertIn("patient", errors)
        self.assertIn("date", errors)
        self.assertIn("note", errors)

    def test_blank_note_rejected(self):
        self._auth(self.receptionist)
        response = self.client.post(
            reverse("follow-ups-list"), self._payload(note="   "), format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertIn("note", response.json()["errors"])

    def test_status_update_and_retrieve(self):
        self._auth(self.receptionist)
        created = self.client.post(
            reverse("follow-ups-list"), self._payload(), format="json").json()["data"]
        followup_id = created["id"]
        response = self.client.patch(
            reverse("follow-ups-detail", args=[followup_id]),
            {"status": "Completed"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual(response.json()["data"]["status"], "Completed")
        self.assertTrue(AuditLog.objects.filter(
            action="FOLLOWUP_UPDATED", object_id=followup_id).exists())
        fetched = self.client.get(reverse("follow-ups-detail", args=[followup_id]))
        self.assertEqual(fetched.status_code, status.HTTP_200_OK)
        self.assertEqual(fetched.json()["data"]["status"], "Completed")

    def test_filtering_and_search(self):
        self._auth(self.doctor_user)
        self.client.post(reverse("follow-ups-list"), self._payload(), format="json")
        self.client.post(
            reverse("follow-ups-list"),
            self._payload(date="2026-11-01", type="Lab Review", note="Check CBC report."),
            format="json")
        pending = self.client.get(reverse("follow-ups-list"), {"status": "Pending"}).json()
        self.assertEqual(pending["count"], 2)
        lab = self.client.get(reverse("follow-ups-list"), {"type": "Lab Review"}).json()
        self.assertEqual(lab["count"], 1)
        search = self.client.get(reverse("follow-ups-list"), {"search": "CBC"}).json()
        self.assertEqual(search["count"], 1)
        by_patient = self.client.get(
            reverse("follow-ups-list"), {"patient": str(self.patient.id)}).json()
        self.assertEqual(by_patient["count"], 2)
        self.assertEqual(FollowUp.objects.count(), 2)

    def test_staff_can_delete_follow_up_and_audit(self):
        self._auth(self.receptionist)
        created = self.client.post(
            reverse("follow-ups-list"), self._payload(), format="json").json()["data"]
        response = self.client.delete(
            reverse("follow-ups-detail", args=[created["id"]]))
        self.assertEqual(response.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(FollowUp.objects.filter(pk=created["id"]).exists())
        self.assertTrue(AuditLog.objects.filter(
            action="FOLLOWUP_DELETED", object_id=created["id"]).exists())

    def test_patient_role_cannot_delete_follow_up(self):
        self._auth(self.doctor_user)
        created = self.client.post(
            reverse("follow-ups-list"), self._payload(), format="json").json()["data"]
        self._auth(self.patient_user)
        response = self.client.delete(
            reverse("follow-ups-detail", args=[created["id"]]))
        self.assertEqual(response.status_code, status.HTTP_403_FORBIDDEN)
        self.assertTrue(FollowUp.objects.filter(pk=created["id"]).exists())

    def test_unauthenticated_cannot_delete_follow_up(self):
        self.assertEqual(
            self.client.delete(
                reverse("follow-ups-detail", args=["00000000-0000-0000-0000-000000000000"])).status_code,
            status.HTTP_401_UNAUTHORIZED)
