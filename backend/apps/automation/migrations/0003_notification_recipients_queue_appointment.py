"""Scope notifications to recipients and link queue entries to appointments."""

from django.conf import settings
from django.db import migrations, models
import django.db.models.deletion


def _infer_recipients(notification) -> list[str]:
    module = notification.module or ""
    category = notification.category or ""
    title = notification.title or ""
    if module == "Stock Alerts" or category == "Pharmacy":
        return ["PHARMACIST", "SUPER_ADMIN"]
    if module == "Lab Alerts" or category == "Laboratory":
        return ["DOCTOR", "PATHOLOGIST"]
    if module == "Waiting Queue" or category == "Queue":
        return ["DOCTOR", "NURSE", "RECEPTIONIST"]
    if module == "AI Insights" or title.startswith("AI "):
        return ["DOCTOR", "SUPER_ADMIN"]
    if category == "Appointments" or module in (
        "Appointments", "Follow-ups", "Appointment Reminders",
    ):
        return ["DOCTOR", "RECEPTIONIST"]
    return ["SUPER_ADMIN"]


def backfill_and_dedupe_notifications(apps, schema_editor):
    HospitalNotification = apps.get_model("automation", "HospitalNotification")
    seen = {}
    for notification in HospitalNotification.objects.all().order_by("created_at", "id"):
        recipients = list(notification.recipients or [])
        if not recipients:
            recipients = _infer_recipients(notification)
            notification.recipients = recipients
            notification.save(update_fields=["recipients"])
        else:
            normalized = sorted(set(recipients))
            if normalized != recipients:
                recipients = normalized
                notification.recipients = recipients
                notification.save(update_fields=["recipients"])
        key = (
            notification.category,
            notification.title,
            notification.description,
            tuple(recipients),
            notification.recipient_user_id,
        )
        existing = seen.get(key)
        if existing is None:
            seen[key] = notification
            continue
        # Keep one row per identical notification; preserve unread state.
        if existing.read and not notification.read:
            existing.read = False
            existing.save(update_fields=["read"])
        notification.delete()


def reverse_noop(apps, schema_editor):
    pass


class Migration(migrations.Migration):

    dependencies = [
        migrations.swappable_dependency(settings.AUTH_USER_MODEL),
        ("automation", "0002_appointmentreminder_history"),
    ]

    operations = [
        migrations.AddField(
            model_name="queuepatient",
            name="appointment_id",
            field=models.CharField(
                blank=True, db_index=True, default="", max_length=60,
            ),
        ),
        migrations.AddField(
            model_name="hospitalnotification",
            name="recipients",
            field=models.JSONField(blank=True, default=list),
        ),
        migrations.AddField(
            model_name="hospitalnotification",
            name="recipient_user",
            field=models.ForeignKey(
                blank=True,
                null=True,
                on_delete=django.db.models.deletion.CASCADE,
                related_name="hospital_notifications",
                to=settings.AUTH_USER_MODEL,
            ),
        ),
        migrations.RunPython(backfill_and_dedupe_notifications, reverse_noop),
    ]
