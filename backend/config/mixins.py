"""Shared viewset mixins."""

from django.db.models.deletion import ProtectedError
from rest_framework import status
from rest_framework.response import Response

from config.drf import error_response


def _protected_summary(exc: ProtectedError) -> str:
    counts: dict[str, int] = {}
    for obj in exc.protected_objects:
        key = obj._meta.verbose_name_plural
        counts[key] = counts.get(key, 0) + 1
    return ", ".join(f"{count} {name}" for name, count in sorted(counts.items()))


class ProtectedDeleteMixin:
    """Convert PROTECT foreign-key conflicts into a clear 400 envelope.

    Without this, deleting a record that is still referenced (e.g. a medicine
    used in dispensing, a lab test used in orders, a doctor with
    appointments) raises ``ProtectedError`` and becomes a bare HTTP 500.
    """

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        label = str(instance)
        try:
            self.perform_destroy(instance)
        except ProtectedError as exc:
            return error_response(
                f"Cannot delete {label}: linked records exist ({_protected_summary(exc)}).",
                status_code=status.HTTP_400_BAD_REQUEST,
            )
        return Response(status=status.HTTP_204_NO_CONTENT)
