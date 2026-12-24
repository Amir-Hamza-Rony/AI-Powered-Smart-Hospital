"""Follow-up endpoints."""

from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets

from apps.accounts.permissions import IsStaffUser
from apps.audit.utils import log_audit
from apps.automation.services import notify_followup_due
from apps.followups.models import FollowUp, FollowUpStatus, FollowUpType
from apps.followups.serializers import FollowUpSerializer
from config.drf import success_response


@extend_schema(tags=["follow-ups"], summary="Follow-up management")
class FollowUpViewSet(viewsets.ModelViewSet):
    """Follow-up tasks: list, create, update status and view details.

    Staff-only: patients are blocked from the follow-ups workspace.
    """

    serializer_class = FollowUpSerializer
    permission_classes = [IsStaffUser]
    lookup_field = "id"
    lookup_value_regex = "[0-9a-f-]{36}"

    def get_queryset(self):
        qs = FollowUp.objects.select_related(
            "patient", "doctor", "prescription", "appointment").all()
        patient = self.request.query_params.get("patient")
        if patient:
            qs = qs.filter(patient__id=patient)
        doctor = self.request.query_params.get("doctor")
        if doctor:
            qs = qs.filter(doctor__id=doctor)
        follow_status = self.request.query_params.get("status")
        if follow_status in [choice for choice, _ in FollowUpStatus.choices]:
            qs = qs.filter(status=follow_status)
        follow_type = self.request.query_params.get("type")
        if follow_type in [choice for choice, _ in FollowUpType.choices]:
            qs = qs.filter(type=follow_type)
        date = self.request.query_params.get("date")
        if date:
            qs = qs.filter(date=date)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(patient__first_name__icontains=search)
                | Q(patient__last_name__icontains=search)
                | Q(doctor__first_name__icontains=search)
                | Q(doctor__last_name__icontains=search)
                | Q(note__icontains=search)
            )
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        followup = serializer.save(
            created_by=request.user, status=FollowUpStatus.PENDING)
        log_audit(request.user, "FOLLOWUP_CREATED", "follow-ups",
                   f"Follow-up created: {followup.patient.name} on {followup.date} "
                   f"({followup.type}).",
                   object_type="FollowUp", object_id=str(followup.id), request=request)
        doctor_name = followup.doctor.name if followup.doctor else None
        notify_followup_due(followup, followup.patient.name, doctor_name)
        return success_response(FollowUpSerializer(followup).data,
                                message="Follow-up created.",
                                status_code=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        old_status = instance.status
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        followup = serializer.save()
        if followup.status != old_status:
            log_audit(request.user, "FOLLOWUP_UPDATED", "follow-ups",
                       f"Follow-up {old_status} → {followup.status}: "
                       f"{followup.patient.name} on {followup.date}.",
                       object_type="FollowUp", object_id=str(followup.id), request=request)
        else:
            log_audit(request.user, "FOLLOWUP_UPDATED", "follow-ups",
                       f"Follow-up updated: {followup.patient.name} on {followup.date}.",
                       object_type="FollowUp", object_id=str(followup.id), request=request)
        return success_response(FollowUpSerializer(followup).data,
                                message="Follow-up updated.")

    def perform_destroy(self, instance):
        followup_id = str(instance.id)
        label = f"{instance.patient.name} on {instance.date}"
        instance.delete()
        log_audit(self.request.user, "FOLLOWUP_DELETED", "follow-ups",
                   f"Follow-up deleted: {label}.",
                   object_type="FollowUp", object_id=followup_id, request=self.request)

    def retrieve(self, request, *args, **kwargs):
        return success_response(self.get_serializer(self.get_object()).data,
                                message="Follow-up retrieved.")
