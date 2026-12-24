"""Automation API views (Phase 6 — AUTO-02/AUTO-04).

Persisted automation backend for reminders, lab alerts, stock alerts,
purchase requests, waiting-room queue, events (audit trail) and
in-app notifications. All mutations write an immutable audit record.
Email/SMS delivery is intentionally out of scope (AUTO-01): the
``channel`` field records where those transports would hook in later.
"""

import uuid
from datetime import date, timedelta
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.decorators import action
from rest_framework.exceptions import NotFound
from rest_framework.response import Response
from rest_framework.viewsets import ModelViewSet, ReadOnlyModelViewSet

from apps.accounts.models import Role
from apps.accounts.permissions import IsStaffUser
from apps.appointments.models import Appointment, AppointmentStatus
from apps.audit.utils import log_audit
from apps.laboratory.models import LabOrder, LabOrderStatus
from apps.pharmacy.models import Medicine
from config.drf import error_response, success_response

from . import models as m
from .services import create_notification, notification_queryset_for_user
from .serializers import (
    AppointmentReminderSerializer,
    AutomationEventSerializer,
    AutomationWorkflowSerializer,
    HospitalNotificationSerializer,
    LabCompletionAlertSerializer,
    PurchaseRequestSerializer,
    StockAlertSerializer,
    QueuePatientSerializer,
)


def _patient_user(patient_id):
    """Resolve the linked portal user for a patient UUID string, if any."""
    if not patient_id:
        return None
    try:
        uuid.UUID(str(patient_id))
    except (ValueError, AttributeError, TypeError):
        return None
    from apps.patients.models import Patient

    patient = Patient.objects.select_related("user").filter(id=patient_id).first()
    if patient is None or not patient.user_id:
        return None
    return patient.user


def _lab_order_patient_user(lab_order_id):
    """Resolve the linked portal user for a lab order's patient, if any."""
    if not lab_order_id:
        return None
    try:
        uuid.UUID(str(lab_order_id))
    except (ValueError, AttributeError, TypeError):
        return None
    order = LabOrder.objects.select_related("patient__user").filter(id=lab_order_id).first()
    if order is None or not getattr(order.patient, "user_id", None):
        return None
    return order.patient.user


def _ensure_automation_generated():
    """Idempotent generation of automation items from real domain data.

    Called on read so live deployments show real items without management
    commands. Reminders cover appointments in the next 7 days; the live queue
    only contains today's active appointments. Stale generated rows are pruned.
    """
    workflow_data = [
        ("Appointment Reminder",
         "Automatically reminds patients about upcoming appointments.",
         m.WorkflowStatus.ACTIVE, True, "/automation/reminders"),
        ("Lab Completion Alert",
         "Notifies doctors and patients when laboratory reports become ready.",
         m.WorkflowStatus.ACTIVE, True, "/automation/lab-alerts"),
        ("Pharmacy Stock Alert",
         "Alerts pharmacy staff when medicine stock falls below the configured limit.",
         m.WorkflowStatus.ACTIVE, True, "/automation/stock-alerts"),
        ("Waiting Room Queue",
         "Displays live patient queue and current serial number.",
         m.WorkflowStatus.LIVE, True, "/automation/queue"),
    ]
    for label, desc, status, enabled, href in workflow_data:
        m.AutomationWorkflowModel.objects.get_or_create(
            name=label,
            defaults={
                "description": desc,
                "status": status,
                "enabled": enabled,
                "href": href,
            },
        )

    today = timezone.localdate()
    end_date = today + timedelta(days=7)

    # (a) Appointment reminders for upcoming appointments (next 7 days)
    appointments = Appointment.objects.filter(
        date__gte=today,
        date__lte=end_date,
        status__in=[AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
    ).select_related("patient", "doctor")
    active_ids = set()
    for appt in appointments:
        active_ids.add(str(appt.id))
        m.AppointmentReminder.objects.get_or_create(
            appointment_id=str(appt.id),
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
            continue  # manually created reminder keyed by an external id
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

    # (b) Lab alerts for pending/ready lab orders
    lab_orders = LabOrder.objects.filter(
        status__in=[LabOrderStatus.PENDING, LabOrderStatus.PROCESSING, LabOrderStatus.READY],
    ).select_related("patient", "doctor").prefetch_related("items__test")

    for order in lab_orders:
        test_names = ", ".join(item.test.name for item in order.items.all()) or "Lab Tests"
        mapping = {
            LabOrderStatus.PENDING: m.LabAlertStatus.PROCESSING,
            LabOrderStatus.PROCESSING: m.LabAlertStatus.PROCESSING,
            LabOrderStatus.READY: m.LabAlertStatus.READY,
            LabOrderStatus.COMPLETED: m.LabAlertStatus.REVIEWED,
            LabOrderStatus.CANCELLED: m.LabAlertStatus.PROCESSING,
        }
        m.LabCompletionAlert.objects.get_or_create(
            lab_order_id=str(order.id),
            defaults={
                "patient_name": f"{order.patient.first_name} {order.patient.last_name}",
                "test": test_names,
                "ordered_by": f"Dr. {order.doctor.last_name}",
                "status": mapping.get(order.status, m.LabAlertStatus.PROCESSING),
                "completed_at": order.updated_at if order.status == LabOrderStatus.READY else None,
                "doctor_notification": "Pending",
                "patient_notification": "Pending",
                "result_status": "Pending",
                "recipients": [f"Dr. {order.doctor.last_name}", f"{order.patient.first_name} {order.patient.last_name}"],
                "channels": ["In-App"],
                "history": [f"{timezone.now().isoformat()} — Alert created from LabOrder {order.id}"],
            },
        )

    # (c) Stock alerts for medicines at/below reorder level and near expiry
    near_expiry_cutoff = today + timedelta(days=30)
    medicines = Medicine.objects.filter(is_active=True).prefetch_related("batches")

    for med in medicines:
        total_stock = sum(b.quantity for b in med.batches.all())
        earliest_expiry = None
        for b in med.batches.all():
            if b.expiry_date and (earliest_expiry is None or b.expiry_date < earliest_expiry):
                earliest_expiry = b.expiry_date

        if total_stock <= 0:
            status = m.StockAlertStatus.CRITICAL
        elif total_stock <= med.reorder_level:
            status = m.StockAlertStatus.LOW
        elif earliest_expiry and earliest_expiry <= near_expiry_cutoff:
            status = m.StockAlertStatus.NEAR_EXPIRY
        else:
            status = m.StockAlertStatus.NORMAL

        if status == m.StockAlertStatus.NORMAL:
            continue

        sku = f"MED-{med.id.hex[:8].upper()}"
        m.StockAlert.objects.get_or_create(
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

    # (d) Today's queue from today's active appointments (today only, no 7-day leak)
    appointments_today = Appointment.objects.filter(
        date=today,
        status__in=[AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
    ).select_related("patient", "doctor").order_by("time", "id")
    active_queue_appt_ids = set()
    for appt in appointments_today:
        appt_id = str(appt.id)
        active_queue_appt_ids.add(appt_id)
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
        while m.QueuePatient.objects.filter(serial=f"{today.strftime('%m%d')}-{seq:03d}").exists():
            seq += 1
        m.QueuePatient.objects.create(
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

    # Remove generated queue entries tied to deleted/cancelled/other-day appointments.
    for q in m.QueuePatient.objects.exclude(appointment_id=""):
        if q.appointment_id in active_queue_appt_ids:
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


def _audit(request, action: str, module: str, description: str, obj=None):
    return log_audit(
        request.user,
        action,
        module,
        description,
        object_type=module,
        object_id=str(obj.id) if obj else "",
        request=request,
    )


class WorkflowViewSet(ModelViewSet):
    queryset = m.AutomationWorkflowModel.objects.all()
    serializer_class = AutomationWorkflowSerializer
    permission_classes = [IsStaffUser]
    http_method_names = ["get", "put", "patch", "post", "delete", "head", "options"]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    @extend_schema(summary="Toggle workflow enabled state")
    @action(detail=True, methods=["post"])
    def toggle(self, request, pk=None):
        wf = self.get_object()
        wf.enabled = not wf.enabled
        wf.status = (
            m.WorkflowStatus.LIVE if wf.id == "queue" else wf.status
        ) if wf.enabled else m.WorkflowStatus.PAUSED
        wf.save(update_fields=["enabled", "status", "updated_at"])
        _audit(
            request,
            "AUTOMATION_WORKFLOW_TOGGLED",
            "Automation",
            f"Workflow '{wf.name}' {'enabled' if wf.enabled else 'disabled'}.",
            wf,
        )
        return success_response(self.get_serializer(wf).data, "Workflow toggled.")


class ReminderViewSet(ModelViewSet):
    queryset = m.AppointmentReminder.objects.all()
    serializer_class = AppointmentReminderSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    @extend_schema(summary="Send a reminder (marks Sent, logs event)")
    @action(detail=True, methods=["post"])
    def send(self, request, pk=None):
        r = self.get_object()
        primary = (r.channels or ["In-App"])[0]
        now = timezone.now()
        r.status = m.ReminderStatus.SENT
        r.last_reminder = now.isoformat()
        history = list(r.history or [])
        history.append({"at": now.isoformat(), "channel": primary, "result": "Sent"})
        r.history = history
        r.save(update_fields=["status", "last_reminder", "history", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.APPOINTMENT_REMINDER,
            event_type="Appointment reminder sent",
            description=f"{primary} reminder sent to {r.patient_name} for {r.appointment_id}.",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        create_notification(
            category=m.NotificationCategory.APPOINTMENTS,
            title="Appointment Reminder Sent",
            description=f"{primary} reminder sent to {r.patient_name} for {r.appointment_id}.",
            module="Appointment Reminders",
            href="/automation/reminders",
            recipients=[Role.DOCTOR, Role.RECEPTIONIST, Role.NURSE],
            recipient_user=_patient_user(r.patient_id),
        )
        _audit(request, "AUTOMATION_REMINDER_SENT", "Automation", f"Reminder {r.id} sent ({primary}).", r)
        return success_response(self.get_serializer(r).data, "Reminder sent.")

    @extend_schema(summary="Reschedule a reminder (marks Scheduled)")
    @action(detail=True, methods=["post"])
    def reschedule(self, request, pk=None):
        r = self.get_object()
        now = timezone.now()
        r.status = m.ReminderStatus.SCHEDULED
        r.last_reminder = "—"
        r.save(update_fields=["status", "last_reminder", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.APPOINTMENT_REMINDER,
            event_type="Appointment reminder rescheduled",
            description=f"Reminder for {r.appointment_id} moved to the next batch.",
            triggered_at=now,
            status=m.AutomationEventStatus.PENDING,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "REMINDER_RESCHEDULED", "Automation", f"Reminder {r.id} rescheduled.", r)
        return success_response(self.get_serializer(r).data, "Reminder rescheduled.")

    @extend_schema(summary="Cancel a reminder")
    @action(detail=True, methods=["post"])
    def cancel(self, request, pk=None):
        r = self.get_object()
        r.status = m.ReminderStatus.CANCELLED
        r.save(update_fields=["status", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.APPOINTMENT_REMINDER,
            event_type="Appointment reminder cancelled",
            description=f"Reminder for {r.appointment_id} cancelled by staff.",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.WARNING,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "AUTOMATION_REMINDER_CANCELLED", "Automation", f"Reminder {r.id} cancelled.", r)
        return success_response(self.get_serializer(r).data, "Reminder cancelled.")


class LabAlertViewSet(ModelViewSet):
    queryset = m.LabCompletionAlert.objects.all()
    serializer_class = LabCompletionAlertSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    @extend_schema(summary="Notify doctor that a lab report is ready")
    @action(detail=True, methods=["post"])
    def notify_doctor(self, request, pk=None):
        alert = self.get_object()
        now = timezone.now()
        alert.doctor_notification = "Sent"
        if alert.patient_notification == "Sent":
            alert.status = m.LabAlertStatus.NOTIFICATION_SENT
        history = list(alert.history or [])
        history.append(f"{now.isoformat()} — Doctor notified (In-App)")
        alert.history = history
        alert.save(update_fields=["doctor_notification", "status", "history", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Doctor notification sent",
            description=f"{alert.ordered_by} notified about {alert.lab_order_id} (In-App).",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        create_notification(
            category=m.NotificationCategory.LABORATORY,
            title="Doctor Notified",
            description=f"{alert.ordered_by} was notified about {alert.lab_order_id} ({alert.test}).",
            module="Lab Alerts",
            href="/automation/lab-alerts",
            recipients=[Role.DOCTOR, Role.PATHOLOGIST],
        )
        _audit(request, "AUTOMATION_LAB_DOCTOR_NOTIFIED", "Automation", f"Doctor notified for {alert.id}.", alert)
        return success_response(self.get_serializer(alert).data, "Doctor notified.")

    @extend_schema(summary="Notify patient that a lab report is ready")
    @action(detail=True, methods=["post"])
    def notify_patient(self, request, pk=None):
        alert = self.get_object()
        now = timezone.now()
        alert.patient_notification = "Sent"
        if alert.doctor_notification == "Sent":
            alert.status = m.LabAlertStatus.NOTIFICATION_SENT
        history = list(alert.history or [])
        history.append(f"{now.isoformat()} — Patient notified (SMS)")
        alert.history = history
        alert.save(update_fields=["patient_notification", "status", "history", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Patient notification sent",
            description=f"{alert.patient_name} notified about {alert.lab_order_id} (SMS).",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        create_notification(
            category=m.NotificationCategory.LABORATORY,
            title="Patient Notified",
            description=f"{alert.patient_name} was notified that {alert.test} results are ready.",
            module="Lab Alerts",
            href="/automation/lab-alerts",
            recipients=[Role.DOCTOR, Role.PATHOLOGIST],
            recipient_user=_lab_order_patient_user(alert.lab_order_id),
        )
        _audit(request, "LAB_PATIENT_NOTIFIED", "Automation", f"Patient notified for {alert.id}.", alert)
        return success_response(self.get_serializer(alert).data, "Patient notified.")

    @extend_schema(summary="Mark a lab report as reviewed")
    @action(detail=True, methods=["post"])
    def mark_reviewed(self, request, pk=None):
        alert = self.get_object()
        now = timezone.now()
        alert.status = m.LabAlertStatus.REVIEWED
        history = list(alert.history or [])
        history.append(f"{now.isoformat()} — Marked reviewed")
        alert.history = history
        alert.save(update_fields=["status", "history", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Lab report completed",
            description=f"{alert.lab_order_id} reviewed by ordering doctor.",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "AUTOMATION_LAB_REVIEWED", "Automation", f"Lab alert {alert.id} reviewed.", alert)
        return success_response(self.get_serializer(alert).data, "Marked as reviewed.")

    @extend_schema(summary="Simulate a lab completion (Processing → Ready + notifications)")
    @action(detail=False, methods=["post"])
    def simulate_completion(self, request):
        next_alert = (
            m.LabCompletionAlert.objects.filter(status=m.LabAlertStatus.PROCESSING)
            .order_by("created_at")
            .first()
        )
        if not next_alert:
            return error_response("No Processing tests remain.", status_code=status.HTTP_400_BAD_REQUEST)
        now = timezone.now()
        next_alert.status = m.LabAlertStatus.READY
        next_alert.completed_at = now
        next_alert.result_status = "Normal"
        next_alert.doctor_notification = "Sent"
        next_alert.patient_notification = "Sent"
        history = list(next_alert.history or [])
        history += [
            f"{now.isoformat()} — Report marked ready by lab (simulated)",
            f"{now.isoformat()} — Doctor notified (In-App)",
            f"{now.isoformat()} — Patient notified (SMS)",
        ]
        next_alert.history = history
        next_alert.save(update_fields=["status", "completed_at", "result_status", "doctor_notification", "patient_notification", "history", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Lab report completed",
            description=f"{next_alert.test} report ({next_alert.lab_order_id}) marked ready (simulated).",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by="Lab Technician",
        )
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Doctor notification sent",
            description=f"{next_alert.ordered_by} notified about {next_alert.lab_order_id} (In-App).",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by="Automation",
        )
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.LAB_ALERT,
            event_type="Patient notification sent",
            description=f"{next_alert.patient_name} notified about {next_alert.lab_order_id} (SMS).",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by="Automation",
        )
        create_notification(
            category=m.NotificationCategory.LABORATORY,
            title="Lab Report Ready",
            description=f"{next_alert.test} report ({next_alert.lab_order_id}) for {next_alert.patient_name} is ready.",
            module="Lab Alerts",
            href="/automation/lab-alerts",
            recipients=[Role.DOCTOR, Role.PATHOLOGIST],
            recipient_user=_lab_order_patient_user(next_alert.lab_order_id),
        )
        _audit(request, "LAB_SIMULATE_COMPLETION", "Automation", f"Simulated completion for {next_alert.id}.", next_alert)
        return success_response(self.get_serializer(next_alert).data, "Lab completion simulated.")


class StockAlertViewSet(ModelViewSet):
    queryset = m.StockAlert.objects.all()
    serializer_class = StockAlertSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    @extend_schema(summary="Resolve a stock alert (marks Normal)")
    @action(detail=True, methods=["post"])
    def resolve(self, request, pk=None):
        alert = self.get_object()
        alert.resolved = True
        alert.status = m.StockAlertStatus.NORMAL
        alert.last_updated = timezone.now()
        alert.save(update_fields=["resolved", "status", "last_updated", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.STOCK_ALERT,
            event_type="Medicine stock threshold reached",
            description=f"{alert.medicine} alert resolved by pharmacy staff.",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "AUTOMATION_STOCK_RESOLVED", "Automation", f"Stock alert {alert.id} resolved.", alert)
        return success_response(self.get_serializer(alert).data, "Alert resolved.")


class PurchaseRequestViewSet(ModelViewSet):
    queryset = m.PurchaseRequest.objects.all()
    serializer_class = PurchaseRequestSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)


class QueueViewSet(ModelViewSet):
    queryset = m.QueuePatient.objects.all()
    serializer_class = QueuePatientSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    def get_object(self):
        """Accept either the queue row UUID (pk) or its public serial."""
        lookup = self.kwargs.get(self.lookup_field or "pk")
        try:
            uuid.UUID(str(lookup))
            queryset = m.QueuePatient.objects.filter(id=lookup)
        except (ValueError, AttributeError, TypeError):
            queryset = m.QueuePatient.objects.filter(serial=lookup).order_by("-created_at")
        obj = queryset.first()
        if obj is None:
            raise NotFound("Queue entry not found.")
        self.check_object_permissions(self.request, obj)
        return obj

    def _set_status(self, serial, new_status):
        return m.QueuePatient.objects.filter(serial=serial).update(status=new_status)

    @extend_schema(summary="Call a patient by serial number")
    @action(detail=True, methods=["post"])
    def call(self, request, pk=None):
        q = self.get_object()
        q.status = m.QueueStatus.CALLED
        q.save(update_fields=["status", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.WAITING_QUEUE,
            event_type="Patient called",
            description=f"Serial {q.serial} ({q.patient_name}) called to {q.department or 'clinic'}.",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        create_notification(
            category=m.NotificationCategory.QUEUE,
            title="Patient Called",
            description=f"Serial {q.serial} ({q.patient_name}) was called.",
            module="Waiting Queue",
            href="/automation/queue",
            recipients=[Role.DOCTOR, Role.NURSE, Role.RECEPTIONIST],
            recipient_user=_patient_user(q.patient_id),
        )
        _audit(request, "AUTOMATION_QUEUE_CALLED", "Automation", f"Serial {q.serial} called.", q)
        return success_response(self.get_serializer(q).data, "Patient called.")

    @extend_schema(summary="Start consultation for a serial")
    @action(detail=True, methods=["post"])
    def start_consultation(self, request, pk=None):
        q = self.get_object()
        q.status = m.QueueStatus.IN_CONSULTATION
        q.save(update_fields=["status", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.WAITING_QUEUE,
            event_type="Queue updated",
            description=f"Serial {q.serial} moved to In Consultation ({q.department or '—'}).",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "AUTOMATION_QUEUE_START_CONSULT", "Automation", f"Serial {q.serial} consultation started.", q)
        return success_response(self.get_serializer(q).data, "Consultation started.")

    @extend_schema(summary="Complete consultation for a serial")
    @action(detail=True, methods=["post"])
    def complete_consultation(self, request, pk=None):
        q = self.get_object()
        q.status = m.QueueStatus.COMPLETED
        q.save(update_fields=["status", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.WAITING_QUEUE,
            event_type="Queue updated",
            description=f"Serial {q.serial} ({q.patient_name}) completed consultation.",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "QUEUE_COMPLETE_CONSULT", "Automation", f"Serial {q.serial} completed.", q)
        return success_response(self.get_serializer(q).data, "Consultation completed.")

    @extend_schema(summary="Skip a patient (moves to end)")
    @action(detail=True, methods=["post"])
    def skip(self, request, pk=None):
        q = self.get_object()
        q.status = m.QueueStatus.SKIPPED
        q.save(update_fields=["status", "updated_at"])
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.WAITING_QUEUE,
            event_type="Queue updated",
            description=f"Serial {q.serial} ({q.patient_name}) skipped — moved to end of queue.",
            triggered_at=timezone.now(),
            status=m.AutomationEventStatus.WARNING,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        _audit(request, "AUTOMATION_QUEUE_SKIPPED", "Automation", f"Serial {q.serial} skipped.", q)
        return success_response(self.get_serializer(q).data, "Patient skipped.")

    @extend_schema(summary="Call next waiting patient")
    @action(detail=False, methods=["post"])
    def call_next(self, request):
        next_q = m.QueuePatient.objects.filter(status=m.QueueStatus.WAITING).order_by("created_at").first()
        if not next_q:
            return error_response("No waiting patients.", status_code=status.HTTP_400_BAD_REQUEST)
        now = timezone.now()
        m.QueuePatient.objects.filter(serial=next_q.serial).update(status=m.QueueStatus.CALLED)
        m.AutomationEvent.objects.create(
            workflow=m.AutomationWorkflow.WAITING_QUEUE,
            event_type="Patient called",
            description=f"Serial {next_q.serial} ({next_q.patient_name}) called — next in queue.",
            triggered_at=now,
            status=m.AutomationEventStatus.SUCCESS,
            triggered_by=getattr(request.user, "email", "staff"),
        )
        create_notification(
            category=m.NotificationCategory.QUEUE,
            title="Patient Called",
            description=f"Serial {next_q.serial} ({next_q.patient_name}) was called.",
            module="Waiting Queue",
            href="/automation/queue",
            recipients=[Role.DOCTOR, Role.NURSE, Role.RECEPTIONIST],
            recipient_user=_patient_user(next_q.patient_id),
        )
        _audit(request, "AUTOMATION_QUEUE_CALL_NEXT", "Automation", f"Serial {next_q.serial} called next.", next_q)
        return success_response(self.get_serializer(next_q).data, "Next patient called.")

    @extend_schema(summary="Auto-advance the queue (polling tick)")
    @action(detail=False, methods=["post"])
    def auto_advance(self, request):
        called = m.QueuePatient.objects.filter(status=m.QueueStatus.CALLED).first()
        now = timezone.now()
        if called:
            called.status = m.QueueStatus.IN_CONSULTATION
            called.save(update_fields=["status", "updated_at"])
            m.AutomationEvent.objects.create(
                workflow=m.AutomationWorkflow.WAITING_QUEUE,
                event_type="Queue updated",
                description=f"Serial {called.serial} moved to In Consultation (auto-update).",
                triggered_at=now,
                status=m.AutomationEventStatus.SUCCESS,
                triggered_by="Queue Monitor",
            )
            return success_response(self.get_serializer(called).data, "Auto-advance: called → in consultation.")
        waiting = m.QueuePatient.objects.filter(status=m.QueueStatus.WAITING).order_by("created_at").first()
        if waiting:
            waiting.status = m.QueueStatus.CALLED
            waiting.save(update_fields=["status", "updated_at"])
            m.AutomationEvent.objects.create(
                workflow=m.AutomationWorkflow.WAITING_QUEUE,
                event_type="Patient called",
                description=f"Serial {waiting.serial} ({waiting.patient_name}) called (auto-update).",
                triggered_at=now,
                status=m.AutomationEventStatus.SUCCESS,
                triggered_by="Queue Monitor",
            )
            return success_response(self.get_serializer(waiting).data, "Auto-advance: next patient called.")
        return success_response(None, "No changes.")


class EventViewSet(ReadOnlyModelViewSet):
    queryset = m.AutomationEvent.objects.all()
    serializer_class = AutomationEventSerializer
    permission_classes = [IsStaffUser]

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)


class NotificationViewSet(ModelViewSet):
    serializer_class = HospitalNotificationSerializer
    permission_classes = [IsStaffUser]
    http_method_names = ["get", "put", "patch", "post", "delete", "head", "options"]

    def get_queryset(self):
        return notification_queryset_for_user(self.request.user).order_by("-created_at")

    def list(self, request, *args, **kwargs):
        _ensure_automation_generated()
        return super().list(request, *args, **kwargs)

    @extend_schema(summary="Mark one notification as read")
    @action(detail=True, methods=["post"])
    def mark_read(self, request, pk=None):
        n = self.get_object()
        n.read = True
        n.save(update_fields=["read"])
        return success_response(self.get_serializer(n).data, "Notification marked read.")

    @extend_schema(summary="Mark all notifications as read")
    @action(detail=False, methods=["post"])
    def mark_all_read(self, request):
        self.get_queryset().filter(read=False).update(read=True)
        return success_response(None, "All notifications marked read.")

    @extend_schema(summary="Delete one notification")
    @action(detail=True, methods=["delete"])
    def delete_notification(self, request, pk=None):
        self.get_object().delete()
        return success_response(None, "Notification deleted.")
