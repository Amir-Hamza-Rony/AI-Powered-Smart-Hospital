"""Settings API views (Phase 13).

Admin-only endpoint for hospital configuration.
"""

from drf_spectacular.utils import extend_schema
from rest_framework import status
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.accounts.permissions import IsSuperAdmin
from apps.settings.models import HospitalSettings
from apps.settings.serializers import HospitalSettingsSerializer
from config.drf import error_response, success_response


@extend_schema(tags=["settings"], summary="Get hospital settings")
class SettingsView(APIView):
    permission_classes = [IsAuthenticated, IsSuperAdmin]

    def get(self, request):
        settings_obj = HospitalSettings.get_settings()
        serializer = HospitalSettingsSerializer(settings_obj)
        return success_response(serializer.data, message="Settings retrieved.")

    @extend_schema(request=HospitalSettingsSerializer, summary="Update hospital settings")
    def put(self, request):
        settings_obj = HospitalSettings.get_settings()
        serializer = HospitalSettingsSerializer(
            settings_obj, data=request.data, partial=True
        )
        serializer.is_valid(raise_exception=True)
        serializer.save(updated_by=request.user)
        return success_response(serializer.data, message="Settings updated.")

    @extend_schema(request=HospitalSettingsSerializer, summary="Partially update hospital settings")
    def patch(self, request):
        return self.put(request)