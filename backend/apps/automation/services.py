"""Notification service for creating in-app notifications from domain events.

Used by appointments, laboratory, pharmacy, ai, followups apps to create
HospitalNotification records on real events. Notifications are scoped to
recipient roles and optionally a specific user.
"""

from django.db.models import Q
from django.utils import timezone

from apps.automation import models as m
from apps.accounts.models import Role


def _normalize_recipients(recipients: list[str] | None) -> list[str]:
    if recipients is None:
        recipients = [Role.SUPER_ADMIN]
    roles = sorted({str(r) for r in recipients if r})
    return roles or [Role.SUPER_ADMIN]


def _linked_user(patient):
    if patient is None or not getattr(patient, "user_id", None):
        return None
    return getattr(patient, "user", None)


def notification_queryset_for_user(user):
    """Return notifications visible to one authenticated recipient."""
    qs = m.HospitalNotification.objects.all()
    if not user or not getattr(user, "is_authenticated", False):
        return qs.none()
    query = Q(recipient_user=user)
    role = getattr(user, "role", None)
    if role:
        query |= Q(recipients__contains=[role])
    if getattr(user, "is_superuser", False) or role == Role.SUPER_ADMIN:
        # Legacy unscoped rows are global Super-Admin-only notices.
        query |= Q(recipients=[], recipient_user__isnull=True)
    return qs.filter(query).distinct()


def create_notification(
    *,
    category: str,
    title: str,
    description: str,
    module: str = "Automation",
    href: str = "/automation",
    recipients: list[str] | None = None,
    recipient_user=None,
) -> list[m.HospitalNotification]:
    """
    Create HospitalNotification for given recipient roles (and optional user).

    Args:
        category: One of NotificationCategory choices (Appointments, Laboratory, Pharmacy, Queue, System)
        title: Short title
        description: Longer description
        module: Module name for grouping
        href: Link to related page
        recipients: List of role names (e.g., ["DOCTOR", "PATIENT", "RECEPTIONIST"]).
                    If None, sends to SUPER_ADMIN only.
        recipient_user: Optional specific user allowed to see the notification.

    Returns:
        List of created HospitalNotification objects (empty if an identical
        notification for the same recipients already exists).
    """
    roles = _normalize_recipients(recipients)

    # Dedupe identical notifications per recipient scope so repeated domain
    # events (e.g. the same Near Expiry alert) never create duplicates.
    existing = m.HospitalNotification.objects.filter(
        category=category,
        title=title,
        description=description,
        recipients=roles,
    )
    if recipient_user is not None:
        existing = existing.filter(recipient_user=recipient_user)
    else:
        existing = existing.filter(recipient_user__isnull=True)
    if existing.exists():
        return []

    now = timezone.now()
    notification = m.HospitalNotification.objects.create(
        category=category,
        title=title,
        description=description,
        time=now,
        read=False,
        module=module,
        href=href,
        recipients=roles,
        recipient_user=recipient_user,
    )

    # Also log an automation event
    m.AutomationEvent.objects.create(
        workflow=m.AutomationWorkflow.SYSTEM,
        event_type=f"Notification: {title}",
        description=description,
        triggered_at=now,
        status=m.AutomationEventStatus.SUCCESS,
        triggered_by="System",
    )

    return [notification]


# Convenience functions for common domain events


def notify_appointment_booked(appointment, patient_name: str, doctor_name: str) -> list[m.HospitalNotification]:
    """Notify when a new appointment is booked."""
    patient_user = _linked_user(getattr(appointment, "patient", None))
    return create_notification(
        category=m.NotificationCategory.APPOINTMENTS,
        title="New Appointment Booked",
        description=f"Appointment booked for {patient_name} with {doctor_name} on {appointment.date} at {appointment.time}.",
        module="Appointments",
        href="/appointments",
        recipients=[Role.DOCTOR, Role.RECEPTIONIST],
        recipient_user=patient_user,
    )


def notify_appointment_cancelled(appointment, patient_name: str, doctor_name: str, reason: str = "") -> list[m.HospitalNotification]:
    """Notify when an appointment is cancelled."""
    patient_user = _linked_user(getattr(appointment, "patient", None))
    desc = f"Appointment cancelled for {patient_name} with {doctor_name} on {appointment.date} at {appointment.time}."
    if reason:
        desc += f" Reason: {reason}"
    return create_notification(
        category=m.NotificationCategory.APPOINTMENTS,
        title="Appointment Cancelled",
        description=desc,
        module="Appointments",
        href="/appointments",
        recipients=[Role.DOCTOR, Role.RECEPTIONIST],
        recipient_user=patient_user,
    )


def notify_lab_report_ready(lab_order, patient_name: str, test_names: str, ordered_by: str) -> list[m.HospitalNotification]:
    """Notify when a lab report is ready."""
    patient_user = _linked_user(getattr(lab_order, "patient", None))
    return create_notification(
        category=m.NotificationCategory.LABORATORY,
        title="Lab Report Ready",
        description=f"{test_names} report for {patient_name} is ready. Ordered by {ordered_by}.",
        module="Lab Alerts",
        href="/automation/lab-alerts",
        recipients=[Role.PATHOLOGIST, Role.DOCTOR],
        recipient_user=patient_user,
    )


def notify_lab_report_completed(lab_order, patient_name: str, test_names: str) -> list[m.HospitalNotification]:
    """Notify when a lab report is completed/reviewed."""
    patient_user = _linked_user(getattr(lab_order, "patient", None))
    return create_notification(
        category=m.NotificationCategory.LABORATORY,
        title="Lab Report Completed",
        description=f"{test_names} report for {patient_name} has been reviewed and completed.",
        module="Lab Alerts",
        href="/automation/lab-alerts",
        recipients=[Role.DOCTOR, Role.PATHOLOGIST],
        recipient_user=patient_user,
    )


def notify_low_stock(medicine_name: str, sku: str, current_stock: int, reorder_level: int) -> list[m.HospitalNotification]:
    """Notify when medicine stock is at or below reorder level."""
    status = "out of stock" if current_stock <= 0 else f"low stock ({current_stock} units, reorder at {reorder_level})"
    title = "Out of Stock Alert" if current_stock <= 0 else "Low Stock Alert"
    return create_notification(
        category=m.NotificationCategory.PHARMACY,
        title=title,
        description=f"{medicine_name} ({sku}) is {status}.",
        module="Stock Alerts",
        href="/automation/stock-alerts",
        recipients=[Role.PHARMACIST, Role.SUPER_ADMIN],
    )


def notify_near_expiry(medicine_name: str, sku: str, expiry_date, days_until: int) -> list[m.HospitalNotification]:
    """Notify when medicine is near expiry."""
    return create_notification(
        category=m.NotificationCategory.PHARMACY,
        title="Near Expiry Alert",
        description=f"{medicine_name} ({sku}) expires in {days_until} days ({expiry_date}).",
        module="Stock Alerts",
        href="/automation/stock-alerts",
        recipients=[Role.PHARMACIST, Role.SUPER_ADMIN],
    )


def notify_ai_insight_awaiting_review(insight_title: str, patient_name: str, module: str) -> list[m.HospitalNotification]:
    """Notify when an AI insight requires review."""
    return create_notification(
        category=m.NotificationCategory.SYSTEM,
        title="AI Insight Awaiting Review",
        description=f"AI insight \"{insight_title}\" for {patient_name} requires clinical review ({module}).",
        module="AI Insights",
        href="/ai",
        recipients=[Role.DOCTOR, Role.SUPER_ADMIN],
    )


def notify_followup_due(followup, patient_name: str, doctor_name: str | None) -> list[m.HospitalNotification]:
    """Notify when a follow-up is due."""
    patient_user = _linked_user(getattr(followup, "patient", None))
    doc = f" with {doctor_name}" if doctor_name else ""
    return create_notification(
        category=m.NotificationCategory.APPOINTMENTS,
        title="Follow-up Due",
        description=f"Follow-up for {patient_name}{doc} is due on {followup.date}. Type: {followup.type}. Note: {followup.note[:100]}",
        module="Follow-ups",
        href="/follow-ups",
        recipients=[Role.DOCTOR, Role.RECEPTIONIST],
        recipient_user=patient_user,
    )
