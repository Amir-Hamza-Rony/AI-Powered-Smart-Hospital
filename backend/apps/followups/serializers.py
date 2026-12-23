"""Follow-up serializers."""

from rest_framework import serializers

from apps.followups.models import FollowUp


class FollowUpSerializer(serializers.ModelSerializer):
    patient_name = serializers.CharField(source="patient.name", read_only=True)
    doctor_name = serializers.CharField(source="doctor.name", read_only=True, allow_null=True)
    type_display = serializers.CharField(source="get_type_display", read_only=True)
    status_display = serializers.CharField(source="get_status_display", read_only=True)

    class Meta:
        model = FollowUp
        fields = (
            "id", "patient", "patient_name", "doctor", "doctor_name",
            "prescription", "appointment", "date", "type", "type_display",
            "note", "status", "status_display", "created_by",
            "created_at", "updated_at",
        )
        read_only_fields = ("id", "created_by", "created_at", "updated_at")

    def validate_note(self, value):
        if not value or not value.strip():
            raise serializers.ValidationError("Note is required.")
        return value.strip()
