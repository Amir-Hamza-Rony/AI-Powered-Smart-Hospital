"""Patient serializers (Phase 8)."""

from django.utils import timezone
from rest_framework import serializers

from apps.patients.models import BloodGroup, Gender, Patient, PatientStatus
from apps.prescriptions.models import Prescription


class PatientSerializer(serializers.ModelSerializer):
    name = serializers.CharField(read_only=True)
    prescriptions = serializers.SerializerMethodField()
    total_visits = serializers.SerializerMethodField()
    upcoming_appointments = serializers.SerializerMethodField()

    class Meta:
        model = Patient
        fields = (
            "id", "name", "first_name", "last_name", "date_of_birth", "gender",
            "blood_group", "phone", "email", "nid", "address",
            "emergency_contact", "emergency_phone", "allergies",
            "chronic_conditions", "medical_history", "notes", "status",
            "created_at", "updated_at",
            "prescriptions", "total_visits", "upcoming_appointments",
        )
        read_only_fields = ("id", "created_at", "updated_at")

    def get_prescriptions(self, obj):
        prescriptions = Prescription.objects.filter(patient=obj).order_by('-date')[:20]
        return [
            {
                "id": str(rx.id),
                "date": rx.date.isoformat() if rx.date else "",
                "doctor": f"Dr. {rx.doctor.last_name}" if rx.doctor else "",
                "medicines": ", ".join(item.medicine_name for item in rx.items.all()) or "—",
                "dosage": ", ".join(f"{item.dosage} {item.frequency}" for item in rx.items.all()) or "—",
                "status": rx.status,
            }
            for rx in prescriptions
        ]

    def get_total_visits(self, obj):
        from apps.appointments.models import Appointment, AppointmentStatus
        return Appointment.objects.filter(patient=obj, status=AppointmentStatus.COMPLETED).count()

    def get_upcoming_appointments(self, obj):
        from apps.appointments.models import Appointment, AppointmentStatus
        return Appointment.objects.filter(
            patient=obj,
            date__gte=timezone.localdate(),
            status__in=[AppointmentStatus.PENDING, AppointmentStatus.CONFIRMED],
        ).count()

    def validate_date_of_birth(self, value):
        if value > timezone.localdate():
            raise serializers.ValidationError("Date of birth cannot be in the future.")
        return value

    def validate_nid(self, value):
        if value in (None, ""):
            return None
        value = str(value).strip()
        qs = Patient.objects.filter(nid=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A patient with this NID already exists.")
        return value

    def validate_phone(self, value):
        qs = Patient.objects.filter(phone=value)
        if self.instance is not None:
            qs = qs.exclude(pk=self.instance.pk)
        if qs.exists():
            raise serializers.ValidationError("A patient with this phone number already exists.")
        return value

    def validate(self, attrs):
        for field in ("allergies", "chronic_conditions"):
            if field in attrs and attrs[field] is not None and not isinstance(attrs[field], list):
                raise serializers.ValidationError({field: "Must be a list of strings."})
        return attrs
