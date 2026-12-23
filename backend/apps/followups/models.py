"""Follow-up models.

A follow-up task schedules a future patient review, optionally linked to the
doctor, prescription and appointment that triggered it. New follow-ups start
``Pending`` until staff confirm them as ``Upcoming`` (or complete/miss them).
"""

import uuid

from django.conf import settings
from django.db import models


class FollowUpStatus(models.TextChoices):
    PENDING = "Pending", "Pending"
    UPCOMING = "Upcoming", "Upcoming"
    COMPLETED = "Completed", "Completed"
    MISSED = "Missed", "Missed"


class FollowUpType(models.TextChoices):
    CONSULTATION = "Consultation", "Consultation"
    LAB_REVIEW = "Lab Review", "Lab Review"
    MEDICATION_REVIEW = "Medication Review", "Medication Review"
    PROCEDURE = "Procedure", "Procedure"
    OTHER = "Other", "Other"


class FollowUp(models.Model):
    """Scheduled follow-up visit/task for a patient."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    patient = models.ForeignKey(
        "patients.Patient", on_delete=models.PROTECT, related_name="follow_ups")
    doctor = models.ForeignKey(
        "doctors.Doctor", null=True, blank=True,
        on_delete=models.SET_NULL, related_name="follow_ups")
    prescription = models.ForeignKey(
        "prescriptions.Prescription", null=True, blank=True,
        on_delete=models.SET_NULL, related_name="follow_ups")
    appointment = models.ForeignKey(
        "appointments.Appointment", null=True, blank=True,
        on_delete=models.SET_NULL, related_name="follow_ups")
    date = models.DateField(db_index=True)
    type = models.CharField(
        max_length=30, choices=FollowUpType.choices, default=FollowUpType.CONSULTATION)
    note = models.TextField()
    status = models.CharField(
        max_length=12, choices=FollowUpStatus.choices, default=FollowUpStatus.PENDING)
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True,
        on_delete=models.SET_NULL, related_name="created_follow_ups")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["date", "-created_at"]
        indexes = [
            models.Index(fields=["status"]),
            models.Index(fields=["patient", "date"]),
        ]

    def __str__(self) -> str:  # pragma: no cover
        return f"{self.patient.name} follow-up on {self.date} ({self.status})"
