"""Appointment API tests: booking, state machine, conflicts, filtering, permissions."""

from datetime import timedelta

from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APITestCase

from apps.accounts.models import Role, User
from apps.appointments.models import Appointment
from apps.audit.models import AuditLog
from apps.automation import models as m
from apps.doctors.models import Doctor
from apps.patients.models import Patient


def make_user(email, role, staff=False, superuser=False):
    return User.objects.create_user(
        email=email, password="StrongPass123", first_name="Test",
        last_name="User", role=role, is_staff=staff, is_superuser=superuser)


def make_patient(phone="+8801714000001", nid="198501010001"):
    return Patient.objects.create(
        first_name="Test", last_name="Patient", date_of_birth="1990-01-01",
        gender="Male", phone=phone, nid=nid,
        emergency_contact="Kin", emergency_phone="+8801714000002")


def make_doctor(reg="BMDC-A-60001"):
    return Doctor.objects.create(
        first_name="Doc", last_name="Tor", specialization="General Medicine",
        registration_no=reg, phone="+8801714000011")


def future(days=7):
    return (timezone.localdate() + timedelta(days=days)).isoformat()


class AppointmentApiTests(APITestCase):
    def setUp(self):
        self.staff = make_user("staff@example.com", Role.RECEPTIONIST)
        self.doctor_user = make_user("doctor@example.com", Role.DOCTOR, staff=True)
        self.patient_user = make_user("patient@example.com", Role.PATIENT)
        self.patient = make_patient()
        self.doctor = make_doctor()

    def _auth(self, user):
        self.client.force_authenticate(user=user)

    def _payload(self, **overrides):
        data = {
            "patient": str(self.patient.id), "doctor": str(self.doctor.id),
            "date": future(), "time": "09:00:00", "type": "In-person",
            "reason": "Fever and checkup.", "notes": "",
        }
        data.update(overrides)
        return data

    def test_unauthenticated_cannot_list(self):
        self.assertEqual(
            self.client.get(reverse("appointments-list")).status_code, status.HTTP_401_UNAUTHORIZED)

    def test_patient_role_cannot_create(self):
        self._auth(self.patient_user)
        self.assertEqual(
            self.client.post(reverse("appointments-list"), self._payload(), format="json").status_code,
            status.HTTP_403_FORBIDDEN)

    def test_staff_can_create_pending_and_audit(self):
        self._auth(self.staff)
        response = self.client.post(reverse("appointments-list"), self._payload(), format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)
        body = response.json()
        self.assertTrue(body["success"])
        self.assertEqual(body["data"]["status"], "Pending")
        self.assertEqual(body["data"]["patient_name"], "Test Patient")
        self.assertTrue(AuditLog.objects.filter(
            action="APPOINTMENT_CREATED", object_id=body["data"]["id"]).exists())

    def test_create_with_non_pending_status_rejected(self):
        self._auth(self.staff)
        response = self.client.post(
            reverse("appointments-list"), self._payload(status="Confirmed"), format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_past_date_rejected(self):
        self._auth(self.staff)
        past = (timezone.localdate() - timedelta(days=1)).isoformat()
        response = self.client.post(
            reverse("appointments-list"), self._payload(date=past), format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_conflicting_slot_rejected(self):
        self._auth(self.staff)
        self.assertEqual(
            self.client.post(reverse("appointments-list"), self._payload(), format="json").status_code,
            status.HTTP_201_CREATED)
        other_patient = make_patient(phone="+8801714000005", nid="198501010005")
        response = self.client.post(
            reverse("appointments-list"), self._payload(patient=str(other_patient.id)), format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_cancelled_slot_reusable(self):
        self._auth(self.staff)
        created = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        self.client.post(reverse("appointments-cancel", args=[created["id"]]))
        other_patient = make_patient(phone="+8801714000006", nid="198501010006")
        response = self.client.post(
            reverse("appointments-list"), self._payload(patient=str(other_patient.id)), format="json")
        self.assertEqual(response.status_code, status.HTTP_201_CREATED)

    def test_valid_transitions_via_actions(self):
        self._auth(self.staff)
        created = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        url_confirm = reverse("appointments-confirm", args=[created["id"]])
        self.assertEqual(self.client.post(url_confirm).json()["data"]["status"], "Confirmed")
        url_complete = reverse("appointments-complete", args=[created["id"]])
        self.assertEqual(self.client.post(url_complete).json()["data"]["status"], "Completed")

    def test_valid_transition_via_patch(self):
        self._auth(self.staff)
        created = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        response = self.client.patch(
            reverse("appointments-detail", args=[created["id"]]),
            {"status": "Confirmed"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertTrue(AuditLog.objects.filter(
            action="APPOINTMENT_UPDATED", object_id=created["id"]).exists())

    def test_invalid_transitions_rejected(self):
        self._auth(self.staff)
        created = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        # Pending -> Completed skips Confirmed
        response = self.client.patch(
            reverse("appointments-detail", args=[created["id"]]),
            {"status": "Completed"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)
        # Pending -> Completed via action also invalid
        self.assertEqual(
            self.client.post(reverse("appointments-complete", args=[created["id"]])).status_code,
            status.HTTP_400_BAD_REQUEST)
        # Complete then cancel (terminal) is invalid
        self.client.post(reverse("appointments-confirm", args=[created["id"]]))
        self.client.post(reverse("appointments-complete", args=[created["id"]]))
        self.assertEqual(
            self.client.post(reverse("appointments-cancel", args=[created["id"]])).status_code,
            status.HTTP_400_BAD_REQUEST)
        response = self.client.patch(
            reverse("appointments-detail", args=[created["id"]]),
            {"status": "Cancelled"}, format="json")
        self.assertEqual(response.status_code, status.HTTP_400_BAD_REQUEST)

    def test_filtering(self):
        self._auth(self.staff)
        first = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        other_patient = make_patient(phone="+8801714000007", nid="198501010007")
        self.client.post(
            reverse("appointments-list"),
            self._payload(patient=str(other_patient.id), date=future(8), time="10:00:00"),
            format="json")
        self.assertEqual(len(self.client.get(
            reverse("appointments-list"), {"status": "Pending"}).json()["results"]), 2)
        self.assertEqual(len(self.client.get(
            reverse("appointments-list"), {"patient": str(self.patient.id)}).json()["results"]), 1)
        self.assertEqual(len(self.client.get(
            reverse("appointments-list"), {"doctor": str(self.doctor.id)}).json()["results"]), 2)
        self.assertEqual(len(self.client.get(
            reverse("appointments-list"), {"date": first["date"]}).json()["results"]), 1)
        self.assertEqual(len(self.client.get(
            reverse("appointments-list"), {"search": "Fever"}).json()["results"]), 2)

    def test_doctor_can_read_appointments(self):
        self._auth(self.staff)
        self.client.post(reverse("appointments-list"), self._payload(), format="json")
        self._auth(self.doctor_user)
        self.assertEqual(
            self.client.get(reverse("appointments-list")).status_code, status.HTTP_200_OK)

    def test_patient_role_only_sees_own_appointments(self):
        self.patient.user = self.patient_user
        self.patient.save(update_fields=["user"])
        self._auth(self.staff)
        own = self.client.post(
            reverse("appointments-list"), self._payload(), format="json").json()["data"]
        other_patient = make_patient(phone="+8801714000008", nid="198501010008")
        other = self.client.post(
            reverse("appointments-list"),
            self._payload(patient=str(other_patient.id), date=future(9), time="11:00:00"),
            format="json").json()["data"]
        self._auth(self.patient_user)
        response = self.client.get(reverse("appointments-list"))
        self.assertEqual(response.status_code, status.HTTP_200_OK)
        self.assertEqual([a["id"] for a in response.json()["results"]], [own["id"]])
        self.assertEqual(
            self.client.get(reverse("appointments-detail", args=[other["id"]])).status_code,
            status.HTTP_404_NOT_FOUND)

    def _trigger_generators(self):
        self.assertEqual(self.client.get(reverse("automation-reminders-list")).status_code, 200)
        self.assertEqual(self.client.get(reverse("automation-queue-list")).status_code, 200)

    def test_delete_appointment_removes_reminder_and_queue(self):
        self._auth(self.staff)
        today = timezone.localdate().isoformat()
        created = self.client.post(
            reverse("appointments-list"),
            self._payload(date=today, time="09:30:00"), format="json").json()["data"]
        appt_id = created["id"]
        self._trigger_generators()
        self.assertTrue(m.AppointmentReminder.objects.filter(appointment_id=appt_id).exists())
        self.assertTrue(m.QueuePatient.objects.filter(appointment_id=appt_id).exists())
        self.assertEqual(
            m.QueuePatient.objects.get(appointment_id=appt_id).patient_id,
            str(self.patient.id))
        deleted = self.client.delete(reverse("appointments-detail", args=[appt_id]))
        self.assertEqual(deleted.status_code, status.HTTP_204_NO_CONTENT)
        self.assertFalse(m.AppointmentReminder.objects.filter(appointment_id=appt_id).exists())
        self.assertFalse(m.QueuePatient.objects.filter(appointment_id=appt_id).exists())

    def test_cancel_appointment_cancels_reminder_and_removes_queue(self):
        self._auth(self.staff)
        today = timezone.localdate().isoformat()
        created = self.client.post(
            reverse("appointments-list"),
            self._payload(date=today, time="10:30:00"), format="json").json()["data"]
        appt_id = created["id"]
        self._trigger_generators()
        self.assertTrue(m.AppointmentReminder.objects.filter(appointment_id=appt_id).exists())
        self.assertTrue(m.QueuePatient.objects.filter(appointment_id=appt_id).exists())
        cancelled = self.client.post(reverse("appointments-cancel", args=[appt_id]))
        self.assertEqual(cancelled.status_code, status.HTTP_200_OK)
        reminder = m.AppointmentReminder.objects.get(appointment_id=appt_id)
        self.assertEqual(reminder.status, m.ReminderStatus.CANCELLED)
        self.assertFalse(m.QueuePatient.objects.filter(appointment_id=appt_id).exists())
        self._trigger_generators()
        self.assertFalse(m.QueuePatient.objects.filter(appointment_id=appt_id).exists())

    def test_queue_only_includes_today_active_appointments(self):
        self._auth(self.staff)
        today = timezone.localdate().isoformat()
        today_appt = self.client.post(
            reverse("appointments-list"),
            self._payload(date=today, time="11:30:00"), format="json").json()["data"]
        future_appt = self.client.post(
            reverse("appointments-list"),
            self._payload(date=future(3), time="12:30:00"), format="json").json()["data"]
        self._trigger_generators()
        self.assertTrue(
            m.AppointmentReminder.objects.filter(appointment_id=today_appt["id"]).exists())
        self.assertTrue(
            m.AppointmentReminder.objects.filter(appointment_id=future_appt["id"]).exists())
        self.assertTrue(
            m.QueuePatient.objects.filter(appointment_id=today_appt["id"]).exists())
        self.assertFalse(
            m.QueuePatient.objects.filter(appointment_id=future_appt["id"]).exists())

    def test_legacy_unlinked_queue_rows_are_linked_or_pruned(self):
        self._auth(self.staff)
        today = timezone.localdate().isoformat()
        today_appt = self.client.post(
            reverse("appointments-list"),
            self._payload(date=today, time="15:45:00"), format="json").json()["data"]
        self.client.post(
            reverse("appointments-list"),
            self._payload(date=future(2), time="14:15:00"), format="json")
        legacy_today = m.QueuePatient.objects.create(
            serial="LEG-001", patient_name="Test Patient",
            patient_id=str(self.patient.id), doctor_name="Dr. Tor",
            arrival_time="03:45 PM", status=m.QueueStatus.WAITING)
        legacy_future = m.QueuePatient.objects.create(
            serial="LEG-002", patient_name="Test Patient",
            patient_id=str(self.patient.id), doctor_name="Dr. Tor",
            arrival_time="02:15 PM", status=m.QueueStatus.WAITING)
        manual = m.QueuePatient.objects.create(
            serial="MAN-001", patient_name="Walk In",
            patient_id="WALKIN-1", doctor_name="Dr. Tor",
            arrival_time="02:15 PM", status=m.QueueStatus.WAITING)
        self._trigger_generators()
        legacy_today.refresh_from_db()
        self.assertEqual(legacy_today.appointment_id, today_appt["id"])
        self.assertFalse(
            m.QueuePatient.objects.filter(id=legacy_future.id).exists())
        self.assertTrue(
            m.QueuePatient.objects.filter(id=manual.id).exists())
        self.assertEqual(
            m.QueuePatient.objects.filter(appointment_id=today_appt["id"]).count(), 1)

    def test_cancel_invalid_transition_does_not_notify(self):
        self._auth(self.staff)
        created = self.client.post(
            reverse("appointments-list"),
            self._payload(time="04:30:00"), format="json").json()["data"]
        appt_id = created["id"]
        self.assertEqual(
            self.client.post(reverse("appointments-confirm", args=[appt_id])).status_code,
            status.HTTP_200_OK)
        self.assertEqual(
            self.client.post(reverse("appointments-complete", args=[appt_id])).status_code,
            status.HTTP_200_OK)
        rejected = self.client.post(reverse("appointments-cancel", args=[appt_id]))
        self.assertEqual(rejected.status_code, status.HTTP_400_BAD_REQUEST)
        self.assertFalse(
            m.HospitalNotification.objects.filter(title="Appointment Cancelled").exists())
