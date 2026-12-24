"""Generate automation items from real domain data (Phase 6 - AUTO-02).

Idempotent: running twice must not duplicate items.
Dedupe keys:
  - AppointmentReminder: appointment_id
  - LabCompletionAlert: lab_order_id
  - StockAlert: sku
  - QueuePatient: serial (date + sequence)
"""

from datetime import date, timedelta
import uuid

from django.core.management.base import BaseCommand
from django.utils import timezone

from apps.appointments.models import Appointment, AppointmentStatus
from apps.laboratory.models import LabOrder, LabOrderStatus
from apps.pharmacy.models import Medicine, MedicineBatch
from apps.automation import models as m


class Command(BaseCommand):
    help = "Generate automation items from real domain data (idempotent)."

    def handle(self, *args, **options):
        # Ensure workflows exist
        self._ensure_workflows()

        created = {
            "reminders": self._generate_reminders(),
            "lab_alerts": self._generate_lab_alerts(),
            "stock_alerts": self._generate_stock_alerts(),
            "queue": self._generate_queue(),
        }

        self.stdout.write(self.style.SUCCESS(
            f"Automation generation complete: "
            f"{created['reminders']} reminders, "
            f"{created['lab_alerts']} lab alerts, "
            f"{created['stock_alerts']} stock alerts, "
            f"{created['queue']} queue entries"
        ))

    def _ensure_workflows(self):
        """Ensure the four core workflows exist."""
        import uuid
        # Use deterministic UUIDs based on workflow names (namespace DNS + name)
        NAMESPACE = uuid.UUID("6ba7b810-9dad-11d1-80b4-00c04fd430c8")  # DNS namespace
        workflow_data = [
            ("appointment-reminder", "Appointment Reminder",
             "Automatically reminds patients about upcoming appointments.",
             m.WorkflowStatus.ACTIVE, True, "/automation/reminders"),
            ("lab-alert", "Lab Completion Alert",
             "Notifies doctors and patients when laboratory reports become ready.",
             m.WorkflowStatus.ACTIVE, True, "/automation/lab-alerts"),
            ("stock-alert", "Pharmacy Stock Alert",
             "Alerts pharmacy staff when medicine stock falls below the configured limit.",
             m.WorkflowStatus.ACTIVE, True, "/automation/stock-alerts"),
            ("queue", "Waiting Room Queue",
             "Displays live patient queue and current serial number.",
             m.WorkflowStatus.LIVE, True, "/automation/queue"),
        ]
        for name, label, desc, status, enabled, href in workflow_data:
            wid = uuid.uuid5(NAMESPACE, name)
            m.AutomationWorkflowModel.objects.update_or_create(
                id=wid,
                defaults={
                    "name": label,
                    "description": desc,
                    "status": status,
                    "enabled": enabled,
                    "href": href,
                },
            )

    # ------------------------------------------------------------------
    # (a) Appointment reminders for upcoming appointments (next 7 days)
    # ------------------------------------------------------------------
    def _generate_reminders(self):
        today = timezone.localdate()
        end_date = today + timedelta(days=7)

        appointments = Appointment.objects.filter(
            date__gte=today,
            date__lte=end_date,
            status__in=[AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
        ).select_related("patient", "doctor")

        created = 0
        active_ids = set()
        for appt in appointments:
            appt_id = str(appt.id)
            active_ids.add(appt_id)
            # Dedupe key: appointment_id
            reminder, was_created = m.AppointmentReminder.objects.get_or_create(
                appointment_id=appt_id,
                defaults={
                    "patient_id": str(appt.patient_id),
                    "patient_name": f"{appt.patient.first_name} {appt.patient.last_name}",
                    "doctor_name": f"Dr. {appt.doctor.last_name}",
                    "specialty": appt.doctor.specialization,
                    "date": appt.date,
                    "time": appt.time.strftime("%I:%M %p"),
                    "status": m.ReminderStatus.SCHEDULED,
                    "no_show_risk": "Low",
                    "channels": ["In-App"],
                    "message_preview": (
                        f"Reminder: {appt.doctor.specialization} appointment with "
                        f"Dr. {appt.doctor.last_name} on {appt.date.strftime('%b %d')} "
                        f"at {appt.time.strftime('%I:%M %p')}."
                    ),
                },
            )
            if was_created:
                created += 1
                m.AutomationEvent.objects.create(
                    workflow=m.AutomationWorkflow.APPOINTMENT_REMINDER,
                    event_type="Appointment reminder created",
                    description=f"Reminder created for {reminder.appointment_id} ({reminder.patient_name}).",
                    triggered_at=timezone.now(),
                    status=m.AutomationEventStatus.SUCCESS,
                    triggered_by="Automation Generator",
                )
        # Prune reminders for deleted/cancelled/completed/out-of-window appointments.
        for rem in m.AppointmentReminder.objects.all():
            if rem.appointment_id in active_ids:
                continue
            try:
                uuid.UUID(str(rem.appointment_id))
                is_uuid = True
            except (ValueError, AttributeError, TypeError):
                is_uuid = False
            if not is_uuid:
                continue
            appt = Appointment.objects.filter(id=rem.appointment_id).only(
                "id", "status", "date").first()
            if appt is None:
                rem.delete()
            elif appt.status in (AppointmentStatus.CANCELLED, AppointmentStatus.COMPLETED):
                if rem.status != m.ReminderStatus.CANCELLED:
                    rem.status = m.ReminderStatus.CANCELLED
                    rem.save(update_fields=["status", "updated_at"])
            else:
                rem.delete()
        return created

    # ------------------------------------------------------------------
    # (b) Lab alerts for pending/ready lab orders
    # ------------------------------------------------------------------
    def _generate_lab_alerts(self):
        lab_orders = LabOrder.objects.filter(
            status__in=[LabOrderStatus.PENDING, LabOrderStatus.PROCESSING, LabOrderStatus.READY],
        ).select_related("patient", "doctor").prefetch_related("items__test")

        created = 0
        for order in lab_orders:
            # Dedupe key: lab_order_id
            test_names = ", ".join(item.test.name for item in order.items.all()) or "Lab Tests"
            alert, was_created = m.LabCompletionAlert.objects.get_or_create(
                lab_order_id=str(order.id),
                defaults={
                    "patient_name": f"{order.patient.first_name} {order.patient.last_name}",
                    "test": test_names,
                    "ordered_by": f"Dr. {order.doctor.last_name}",
                    "status": self._map_lab_status(order.status),
                    "completed_at": order.updated_at if order.status == LabOrderStatus.READY else None,
                    "doctor_notification": "Pending",
                    "patient_notification": "Pending",
                    "result_status": "Pending",
                    "recipients": [f"Dr. {order.doctor.last_name}", f"{order.patient.first_name} {order.patient.last_name}"],
                    "channels": ["In-App"],
                    "history": [f"{timezone.now().isoformat()} — Alert created from LabOrder {order.id}"],
                },
            )
            if was_created:
                created += 1
                m.AutomationEvent.objects.create(
                    workflow=m.AutomationWorkflow.LAB_ALERT,
                    event_type="Lab alert created",
                    description=f"Lab alert created for {alert.lab_order_id} ({alert.test}).",
                    triggered_at=timezone.now(),
                    status=m.AutomationEventStatus.SUCCESS,
                    triggered_by="Automation Generator",
                )
        return created

    def _map_lab_status(self, order_status):
        mapping = {
            LabOrderStatus.PENDING: m.LabAlertStatus.PROCESSING,
            LabOrderStatus.PROCESSING: m.LabAlertStatus.PROCESSING,
            LabOrderStatus.READY: m.LabAlertStatus.READY,
            LabOrderStatus.COMPLETED: m.LabAlertStatus.REVIEWED,
            LabOrderStatus.CANCELLED: m.LabAlertStatus.PROCESSING,
        }
        return mapping.get(order_status, m.LabAlertStatus.PROCESSING)

    # ------------------------------------------------------------------
    # (c) Stock alerts for medicines at/below reorder level and near expiry
    # ------------------------------------------------------------------
    def _generate_stock_alerts(self):
        today = timezone.localdate()
        near_expiry_cutoff = today + timedelta(days=30)

        medicines = Medicine.objects.filter(is_active=True).prefetch_related("batches")

        created = 0
        for med in medicines:
            total_stock = sum(b.quantity for b in med.batches.all())
            earliest_expiry = None
            for b in med.batches.all():
                if b.expiry_date and (earliest_expiry is None or b.expiry_date < earliest_expiry):
                    earliest_expiry = b.expiry_date

            # Determine status
            if total_stock <= 0:
                status = m.StockAlertStatus.CRITICAL
            elif total_stock <= med.reorder_level:
                status = m.StockAlertStatus.LOW
            elif earliest_expiry and earliest_expiry <= near_expiry_cutoff:
                status = m.StockAlertStatus.NEAR_EXPIRY
            else:
                status = m.StockAlertStatus.NORMAL

            # Skip Normal status alerts (only create actionable alerts)
            if status == m.StockAlertStatus.NORMAL:
                continue

            # Dedupe key: sku (medicine name used as sku since we don't have separate sku field)
            sku = f"MED-{med.id.hex[:8].upper()}"
            alert, was_created = m.StockAlert.objects.get_or_create(
                sku=sku,
                defaults={
                    "medicine": med.name,
                    "current_stock": total_stock,
                    "minimum_level": med.reorder_level,
                    "status": status,
                    "expiry_date": earliest_expiry,
                    "supplier": med.manufacturer or "",
                    "last_updated": timezone.now(),
                    "resolved": False,
                },
            )
            if was_created:
                created += 1
                m.AutomationEvent.objects.create(
                    workflow=m.AutomationWorkflow.STOCK_ALERT,
                    event_type="Medicine stock threshold reached",
                    description=f"{alert.medicine} ({alert.sku}) stock at {alert.current_stock}, "
                                f"threshold {alert.minimum_level}, status {alert.status}.",
                    triggered_at=timezone.now(),
                    status=m.AutomationEventStatus.WARNING if status in (m.StockAlertStatus.CRITICAL, m.StockAlertStatus.LOW) else m.AutomationEventStatus.SUCCESS,
                    triggered_by="Automation Generator",
                )
        return created

    # ------------------------------------------------------------------
    # (d) Today's queue from today's appointments
    # ------------------------------------------------------------------
    def _generate_queue(self):
        today = timezone.localdate()

        appointments = Appointment.objects.filter(
            date=today,
            status__in=[AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
        ).select_related("patient", "doctor").order_by("time", "id")

        created = 0
        active_ids = set()
        for appt in appointments:
            appt_id = str(appt.id)
            active_ids.add(appt_id)
            if m.QueuePatient.objects.filter(appointment_id=appt_id).exists():
                continue
            arrival = appt.time.strftime("%I:%M %p")
            doctor_name = f"Dr. {appt.doctor.last_name}"
            legacy = m.QueuePatient.objects.filter(
                appointment_id="",
                patient_id=str(appt.patient_id),
                doctor_name=doctor_name,
                arrival_time=arrival,
            ).first()
            if legacy:
                legacy.appointment_id = appt_id
                legacy.save(update_fields=["appointment_id", "updated_at"])
                continue
            seq = 1
            while m.QueuePatient.objects.filter(
                serial=f"{today.strftime('%m%d')}-{seq:03d}").exists():
                seq += 1
            queue_entry = m.QueuePatient.objects.create(
                serial=f"{today.strftime('%m%d')}-{seq:03d}",
                appointment_id=appt_id,
                patient_name=f"{appt.patient.first_name} {appt.patient.last_name}",
                patient_id=str(appt.patient_id),
                doctor_name=doctor_name,
                department=appt.doctor.specialization,
                status=m.QueueStatus.WAITING,
                arrival_time=arrival,
                waiting_minutes=0,
                priority="Normal",
            )
            created += 1
            m.AutomationEvent.objects.create(
                workflow=m.AutomationWorkflow.WAITING_QUEUE,
                event_type="Patient added to queue",
                description=f"Serial {queue_entry.serial} ({queue_entry.patient_name}) added to today's queue.",
                triggered_at=timezone.now(),
                status=m.AutomationEventStatus.SUCCESS,
                triggered_by="Automation Generator",
            )

        # Link legacy unlinked rows (created before appointment_id existed) to
        # matching appointments so stale/other-day rows can be pruned below.
        legacy_map: dict[tuple[str, str, str], list[Appointment]] = {}
        for appt in Appointment.objects.select_related("doctor").all():
            key = (
                str(appt.patient_id),
                f"Dr. {appt.doctor.last_name}",
                appt.time.strftime("%I:%M %p"),
            )
            legacy_map.setdefault(key, []).append(appt)
        for q in m.QueuePatient.objects.filter(appointment_id=""):
            if not q.patient_id:
                continue
            matches = legacy_map.get((str(q.patient_id), q.doctor_name, q.arrival_time), [])
            if not matches:
                continue
            target = next(
                (a for a in matches if a.date == today and a.status in (
                    AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)),
                matches[0],
            )
            q.appointment_id = str(target.id)
            q.save(update_fields=["appointment_id", "updated_at"])

        # Remove queue rows linked to deleted/cancelled/other-day appointments.
        for q in m.QueuePatient.objects.exclude(appointment_id=""):
            if q.appointment_id in active_ids:
                continue
            try:
                uuid.UUID(str(q.appointment_id))
                is_uuid = True
            except (ValueError, AttributeError, TypeError):
                is_uuid = False
            if not is_uuid:
                continue
            appt = Appointment.objects.filter(id=q.appointment_id).only(
                "id", "status", "date").first()
            if (
                appt is None
                or appt.status not in (AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED)
                or appt.date != today
            ):
                q.delete()
        return created
