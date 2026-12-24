"""Settings serializers."""

from rest_framework import serializers

from apps.settings.models import HospitalSettings


class HospitalSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = HospitalSettings
        fields = "__all__"
        read_only_fields = ["id", "created_at", "updated_at", "updated_by"]