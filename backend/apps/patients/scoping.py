"""Patient-portal scoping helpers.

PATIENT login accounts are linked to a single ``Patient`` profile. Every
personal-data queryset (patients, appointments, prescriptions, lab orders)
must be restricted to that profile so a patient can never read another
patient's records.
"""

from apps.accounts.models import Role


def is_patient_user(user) -> bool:
    return bool(
        user
        and getattr(user, "is_authenticated", False)
        and getattr(user, "role", None) == Role.PATIENT
    )


def linked_patient(user):
    """Return the Patient profile linked to a PATIENT user, if any."""
    if not is_patient_user(user):
        return None
    from apps.patients.models import Patient

    return Patient.objects.filter(user=user).first()


def scope_to_patient(queryset, user, patient_field: str = "patient"):
    """Restrict ``queryset`` to rows owned by a PATIENT user's linked profile.

    Staff keep the full queryset. A PATIENT user with no linked profile sees
    nothing (never the full hospital dataset).
    """
    if not is_patient_user(user):
        return queryset
    return queryset.filter(**{f"{patient_field}__user": user})
