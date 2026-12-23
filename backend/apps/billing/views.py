"""Billing endpoints (Phase 11)."""

from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import MethodNotAllowed
from rest_framework.views import APIView

from apps.accounts.permissions import (
    IsBillingManager,
    IsBillingStaff,
    IsPatient,
)
from apps.audit.utils import log_audit
from apps.billing.models import (
    PAYABLE_STATUSES,
    Claim,
    ClaimStatus,
    Invoice,
    InvoiceStatus,
    LedgerType,
    Payment,
    PaymentStatus,
    RevenueTransaction,
    ServiceType,
)
from apps.billing.serializers import (
    ClaimDecisionSerializer,
    ClaimPaySerializer,
    ClaimSerializer,
    InvoiceSerializer,
    LedgerSerializer,
    PaymentCancelSerializer,
    PaymentSerializer,
)
from apps.patients.scoping import linked_patient
from config.drf import error_response, success_response
from config.mixins import ProtectedDeleteMixin

SERVICE_TO_LEDGER = {
    ServiceType.CONSULTATION: LedgerType.CONSULTATION_REVENUE,
    ServiceType.LABORATORY: LedgerType.LABORATORY_REVENUE,
    ServiceType.PHARMACY: LedgerType.PHARMACY_REVENUE,
    ServiceType.PROCEDURE: LedgerType.PROCEDURE_REVENUE,
    ServiceType.PACKAGE: LedgerType.ADJUSTMENT,
    ServiceType.OTHER: LedgerType.ADJUSTMENT,
}


def _refresh_invoice_status(invoice: Invoice) -> Invoice:
    """Recompute status from derived balances. Caller owns the transaction."""
    if invoice.due_amount <= 0:
        invoice.status = InvoiceStatus.PAID
    elif invoice.paid_amount > 0:
        if invoice.status != InvoiceStatus.OVERDUE:
            invoice.status = InvoiceStatus.PARTIALLY_PAID
    elif invoice.status in (InvoiceStatus.PAID, InvoiceStatus.PARTIALLY_PAID):
        # Fully reversed back to zero paid.
        invoice.status = InvoiceStatus.PENDING
    invoice.save(update_fields=["status", "updated_at"])
    return invoice


def _ledger_type_for(invoice: Invoice, payment: Payment) -> str:
    if payment.payment_method == "Insurance":
        return LedgerType.INSURANCE_PAYMENT
    return SERVICE_TO_LEDGER.get(invoice.service_type, LedgerType.ADJUSTMENT)


@extend_schema(tags=["invoices"], summary="Invoice management")
class InvoiceViewSet(ProtectedDeleteMixin, viewsets.ModelViewSet):
    """Itemized invoices with server-derived totals.

    Read/write: internal staff (patient self-service billing is a later
    phase). Totals/paid/due/status are derived — clients set items only.
    """

    serializer_class = InvoiceSerializer
    lookup_field = "id"
    lookup_value_regex = "[0-9a-f-]{36}"

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsBillingStaff()]
        return [IsBillingManager()]

    def get_queryset(self):
        qs = Invoice.objects.select_related("patient").prefetch_related(
            "items", "payments").all()
        patient = self.request.query_params.get("patient")
        if patient:
            qs = qs.filter(patient__id=patient)
        invoice_status = self.request.query_params.get("status")
        if invoice_status in [choice for choice, _ in InvoiceStatus.choices]:
            qs = qs.filter(status=invoice_status)
        service_type = self.request.query_params.get("service_type")
        if service_type:
            qs = qs.filter(service_type=service_type)
        date = self.request.query_params.get("date")
        if date:
            qs = qs.filter(issue_date=date)
        date_from = self.request.query_params.get("date_from")
        if date_from:
            qs = qs.filter(issue_date__gte=date_from)
        date_to = self.request.query_params.get("date_to")
        if date_to:
            qs = qs.filter(issue_date__lte=date_to)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(invoice_number__icontains=search)
                | Q(patient__first_name__icontains=search)
                | Q(patient__last_name__icontains=search)
            )
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invoice = serializer.save()
        if request.user.is_authenticated:
            invoice.created_by = request.user
            invoice.save(update_fields=["created_by", "updated_at"])
        log_audit(request.user, "INVOICE_CREATED", "billing",
                   f"Invoice {invoice.invoice_number} created for "
                   f"{invoice.patient.name} (total {invoice.total}).",
                   object_type="Invoice", object_id=str(invoice.id), request=request)
        return success_response(InvoiceSerializer(invoice).data,
                                message="Invoice created.",
                                status_code=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        invoice = serializer.save()
        log_audit(request.user, "INVOICE_UPDATED", "billing",
                   f"Invoice {invoice.invoice_number} updated.",
                   object_type="Invoice", object_id=str(invoice.id), request=request)
        return success_response(InvoiceSerializer(invoice).data, message="Invoice updated.")

    def perform_destroy(self, instance):
        if instance.status != InvoiceStatus.DRAFT or instance.payments.exists():
            from rest_framework.exceptions import ValidationError

            raise ValidationError(
                {"detail": "Only Draft invoices without payments can be deleted."})
        number = instance.invoice_number
        invoice_id = str(instance.id)
        instance.delete()
        log_audit(self.request.user, "INVOICE_CANCELLED", "billing",
                   f"Draft invoice {number} deleted.",
                   object_type="Invoice", object_id=invoice_id, request=self.request)

    def retrieve(self, request, *args, **kwargs):
        return success_response(self.get_serializer(self.get_object()).data,
                                message="Invoice retrieved.")

    def _transition(self, request, target, audit_action, message):
        invoice = self.get_object()
        if not Invoice.can_transition(invoice.status, target):
            return error_response(
                f"Cannot change status from {invoice.status} to {target}.",
                status_code=status.HTTP_400_BAD_REQUEST)
        old_status = invoice.status
        invoice.status = target
        invoice.save(update_fields=["status", "updated_at"])
        log_audit(request.user, audit_action, "billing",
                   f"Invoice {invoice.invoice_number} {old_status} → {target}.",
                   object_type="Invoice", object_id=str(invoice.id), request=request)
        return success_response(InvoiceSerializer(invoice).data, message=message)

    @extend_schema(summary="Issue a draft invoice", request=None)
    @action(detail=True, methods=["post"])
    def issue(self, request, *args, **kwargs):
        return self._transition(request, InvoiceStatus.PENDING,
                                "INVOICE_ISSUED", "Invoice issued.")

    @extend_schema(summary="Cancel an open invoice", request=None)
    @action(detail=True, methods=["post"])
    def cancel(self, request, *args, **kwargs):
        invoice = self.get_object()
        if invoice.payments.filter(status=PaymentStatus.COMPLETED).exists():
            return error_response(
                "Invoices with completed payments cannot be cancelled. Reverse payments first.",
                status_code=status.HTTP_400_BAD_REQUEST)
        return self._transition(request, InvoiceStatus.CANCELLED,
                                "INVOICE_CANCELLED", "Invoice cancelled.")

    @extend_schema(summary="Mark a past-due invoice overdue", request=None)
    @action(detail=True, methods=["post"])
    def overdue(self, request, *args, **kwargs):
        invoice = self.get_object()
        if not invoice.is_overdue:
            return error_response(
                "Only invoices past their due date with an outstanding balance can be overdue.",
                status_code=status.HTTP_400_BAD_REQUEST)
        return self._transition(request, InvoiceStatus.OVERDUE,
                                "INVOICE_UPDATED", "Invoice marked overdue.")


@extend_schema(tags=["payments"], summary="Payment recording")
class PaymentViewSet(viewsets.ModelViewSet):
    """Ledger-grade payment records. Amounts validated against the live
    invoice balance inside an atomic locked transaction."""

    serializer_class = PaymentSerializer
    lookup_field = "id"
    lookup_value_regex = "[0-9a-f-]{36}"

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsBillingStaff()]
        return [IsBillingManager()]

    def get_queryset(self):
        qs = Payment.objects.select_related("invoice", "patient").all()
        invoice = self.request.query_params.get("invoice")
        if invoice:
            qs = qs.filter(invoice__id=invoice)
        patient = self.request.query_params.get("patient")
        if patient:
            qs = qs.filter(patient__id=patient)
        method = self.request.query_params.get("payment_method")
        if method:
            qs = qs.filter(payment_method=method)
        payment_status = self.request.query_params.get("status")
        if payment_status in [choice for choice, _ in PaymentStatus.choices]:
            qs = qs.filter(status=payment_status)
        date_from = self.request.query_params.get("date_from")
        if date_from:
            qs = qs.filter(payment_date__gte=date_from)
        date_to = self.request.query_params.get("date_to")
        if date_to:
            qs = qs.filter(payment_date__lte=date_to)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(reference__icontains=search)
                | Q(patient__first_name__icontains=search)
                | Q(patient__last_name__icontains=search)
                | Q(invoice__invoice_number__icontains=search)
            )
        return qs

    @transaction.atomic
    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        invoice = Invoice.objects.select_for_update().get(
            pk=serializer.validated_data["invoice"].pk)
        amount = Decimal(str(serializer.validated_data["amount"]))
        if invoice.status not in PAYABLE_STATUSES:
            return error_response(
                f"Cannot accept payments on a {invoice.status} invoice.",
                status_code=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return error_response("Payment amount must be positive.",
                                  status_code=status.HTTP_400_BAD_REQUEST)
        if amount > invoice.due_amount:
            return error_response(
                f"Payment exceeds the outstanding balance of {invoice.due_amount}.",
                status_code=status.HTTP_400_BAD_REQUEST)
        payment = serializer.save(
            received_by=request.user if request.user.is_authenticated else None)
        if payment.status == PaymentStatus.COMPLETED:
            RevenueTransaction.objects.create(
                invoice=invoice, payment=payment, patient=invoice.patient,
                type=_ledger_type_for(invoice, payment), amount=payment.amount,
                transaction_date=payment.payment_date,
                payment_method=payment.payment_method, reference=payment.reference,
                description=f"Payment {payment.reference or payment.id} "
                            f"for invoice {invoice.invoice_number}.",
                recorded_by=request.user if request.user.is_authenticated else None)
            _refresh_invoice_status(invoice)
        log_audit(request.user, "PAYMENT_CREATED", "billing",
                   f"Payment {payment.amount} recorded for invoice "
                   f"{invoice.invoice_number} ({payment.status}).",
                   object_type="Payment", object_id=str(payment.id), request=request)
        return success_response(PaymentSerializer(payment).data,
                                message="Payment recorded.",
                                status_code=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        raise MethodNotAllowed("PATCH", detail="Payments are immutable. Use cancel/reverse.")

    def perform_destroy(self, instance):
        raise MethodNotAllowed("DELETE", detail="Payments cannot be deleted. Use cancel/reverse.")

    def retrieve(self, request, *args, **kwargs):
        return success_response(self.get_serializer(self.get_object()).data,
                                message="Payment retrieved.")

    @extend_schema(summary="Cancel a pending payment or reverse a completed one",
                   request=PaymentCancelSerializer)
    @action(detail=True, methods=["post"])
    def cancel(self, request, *args, **kwargs):
        cancel_serializer = PaymentCancelSerializer(data=request.data)
        cancel_serializer.is_valid(raise_exception=True)
        with transaction.atomic():
            payment = Payment.objects.select_for_update().get(pk=self.get_object().pk)
            if payment.status == PaymentStatus.PENDING:
                payment_id = str(payment.id)
                invoice_number = payment.invoice.invoice_number
                payment.delete()
                log_audit(request.user, "PAYMENT_REVERSED", "billing",
                           f"Pending payment voided for invoice {invoice_number}.",
                           object_type="Payment", object_id=payment_id, request=request)
                return success_response(None, message="Pending payment voided.")
            if payment.status != PaymentStatus.COMPLETED:
                return error_response(
                    f"Cannot cancel a {payment.status} payment.",
                    status_code=status.HTTP_400_BAD_REQUEST)
            invoice = Invoice.objects.select_for_update().get(pk=payment.invoice_id)
            payment.status = PaymentStatus.REFUNDED
            payment.save(update_fields=["status"])
            RevenueTransaction.objects.create(
                invoice=invoice, payment=payment, patient=invoice.patient,
                type=LedgerType.REFUND, amount=payment.amount,
                transaction_date=payment.payment_date,
                payment_method=payment.payment_method, reference=payment.reference,
                description=f"Reversal of payment for invoice {invoice.invoice_number}. "
                            f"{cancel_serializer.validated_data.get('reason', '')}".strip(),
                recorded_by=request.user if request.user.is_authenticated else None)
            _refresh_invoice_status(invoice)
            log_audit(request.user, "PAYMENT_REVERSED", "billing",
                       f"Payment {payment.amount} reversed for invoice "
                       f"{invoice.invoice_number}.",
                       object_type="Payment", object_id=str(payment.id), request=request)
            return success_response(PaymentSerializer(payment).data,
                                    message="Payment reversed.")


@extend_schema(tags=["ledger"], summary="Revenue ledger (read-only)")
class LedgerViewSet(viewsets.ReadOnlyModelViewSet):
    """Immutable financial ledger. No create/update/delete API."""

    serializer_class = LedgerSerializer
    permission_classes = [IsBillingStaff]

    def get_queryset(self):
        qs = RevenueTransaction.objects.select_related(
            "invoice", "payment", "patient").all()
        patient = self.request.query_params.get("patient")
        if patient:
            qs = qs.filter(patient__id=patient)
        entry_type = self.request.query_params.get("type")
        if entry_type:
            qs = qs.filter(type=entry_type)
        method = self.request.query_params.get("payment_method")
        if method:
            qs = qs.filter(payment_method=method)
        date_from = self.request.query_params.get("date_from")
        if date_from:
            qs = qs.filter(transaction_date__gte=date_from)
        date_to = self.request.query_params.get("date_to")
        if date_to:
            qs = qs.filter(transaction_date__lte=date_to)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(reference__icontains=search)
                | Q(description__icontains=search)
                | Q(invoice__invoice_number__icontains=search)
            )
        return qs

    def retrieve(self, request, *args, **kwargs):
        return success_response(self.get_serializer(self.get_object()).data,
                                message="Ledger entry retrieved.")


@extend_schema(tags=["claims"], summary="Insurance claim management")
class ClaimViewSet(viewsets.ModelViewSet):
    """Insurance claims linked to invoices.

    Staff-driven lifecycle: Draft → Submitted → Under Review →
    Approved / Partially Approved / Rejected → Paid. Amounts are
    server-derived; approved_amount is set only at the decision step.
    """

    serializer_class = ClaimSerializer
    lookup_field = "id"
    lookup_value_regex = "[0-9a-f-]{36}"

    def get_permissions(self):
        if self.action in ("list", "retrieve"):
            return [IsBillingStaff()]
        return [IsBillingManager()]

    def get_queryset(self):
        qs = Claim.objects.select_related("patient", "invoice").all()
        patient = self.request.query_params.get("patient")
        if patient:
            qs = qs.filter(patient__id=patient)
        invoice = self.request.query_params.get("invoice")
        if invoice:
            qs = qs.filter(invoice__id=invoice)
        provider = self.request.query_params.get("provider")
        if provider:
            qs = qs.filter(provider__icontains=provider)
        claim_status = self.request.query_params.get("status")
        if claim_status in [choice for choice, _ in ClaimStatus.choices]:
            qs = qs.filter(status=claim_status)
        search = self.request.query_params.get("search")
        if search:
            qs = qs.filter(
                Q(claim_number__icontains=search)
                | Q(patient__first_name__icontains=search)
                | Q(patient__last_name__icontains=search)
                | Q(provider__icontains=search))
        return qs

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        claim = serializer.save()
        if request.user.is_authenticated:
            claim.created_by = request.user
            claim.save(update_fields=["created_by", "updated_at"])
        log_audit(request.user, "CLAIM_CREATED", "billing",
                   f"Claim {claim.claim_number} created for "
                   f"{claim.patient.name} (amount {claim.claim_amount}).",
                   object_type="Claim", object_id=str(claim.id), request=request)
        return success_response(ClaimSerializer(claim).data,
                                message="Claim created.",
                                status_code=status.HTTP_201_CREATED)

    def update(self, request, *args, **kwargs):
        partial = kwargs.pop("partial", False)
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=partial)
        serializer.is_valid(raise_exception=True)
        claim = serializer.save()
        log_audit(request.user, "CLAIM_UPDATED", "billing",
                   f"Claim {claim.claim_number} updated.",
                   object_type="Claim", object_id=str(claim.id), request=request)
        return success_response(ClaimSerializer(claim).data, message="Claim updated.")

    def perform_destroy(self, instance):
        if instance.status != ClaimStatus.DRAFT:
            from rest_framework.exceptions import ValidationError
            raise ValidationError({"detail": "Only Draft claims can be deleted."})
        number = instance.claim_number
        claim_id = str(instance.id)
        instance.delete()
        log_audit(self.request.user, "CLAIM_DELETED", "billing",
                   f"Draft claim {number} deleted.",
                   object_type="Claim", object_id=claim_id, request=self.request)

    def retrieve(self, request, *args, **kwargs):
        return success_response(self.get_serializer(self.get_object()).data,
                                message="Claim retrieved.")

    def _transition(self, request, target, audit_action, message, extra_fields=None):
        claim = self.get_object()
        if not Claim.can_transition(claim.status, target):
            return error_response(
                f"Cannot change status from {claim.status} to {target}.",
                status_code=status.HTTP_400_BAD_REQUEST)
        old_status = claim.status
        claim.status = target
        update_fields = ["status", "updated_at"]
        now = timezone.localdate()
        if target == ClaimStatus.SUBMITTED and not claim.submitted_date:
            claim.submitted_date = now
            update_fields.append("submitted_date")
        if target in (ClaimStatus.APPROVED, ClaimStatus.PARTIALLY_APPROVED,
                      ClaimStatus.REJECTED, ClaimStatus.PAID):
            claim.processed_date = now
            update_fields.append("processed_date")
        if extra_fields:
            for field, value in extra_fields.items():
                setattr(claim, field, value)
                update_fields.append(field)
        claim.save(update_fields=update_fields)
        log_audit(request.user, audit_action, "billing",
                   f"Claim {claim.claim_number} {old_status} → {target}.",
                   object_type="Claim", object_id=str(claim.id), request=request)
        return success_response(ClaimSerializer(claim).data, message=message)

    @extend_schema(summary="Submit a draft claim", request=None)
    @action(detail=True, methods=["post"])
    def submit(self, request, *args, **kwargs):
        return self._transition(request, ClaimStatus.SUBMITTED,
                                "CLAIM_SUBMITTED", "Claim submitted.")

    @extend_schema(summary="Move a submitted claim under review", request=None)
    @action(detail=True, methods=["post"])
    def review(self, request, *args, **kwargs):
        return self._transition(request, ClaimStatus.UNDER_REVIEW,
                                "CLAIM_UNDER_REVIEW", "Claim under review.")

    @extend_schema(summary="Approve / partially approve / reject a claim",
                   request=ClaimDecisionSerializer)
    @action(detail=True, methods=["post"])
    def decide(self, request, *args, **kwargs):
        claim = self.get_object()
        if claim.status != ClaimStatus.UNDER_REVIEW:
            return error_response(
                "Only claims under review can be decided.",
                status_code=status.HTTP_400_BAD_REQUEST)
        serializer = ClaimDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        new_status = serializer.validated_data["status"]
        approved_amount = serializer.validated_data["approved_amount"]
        notes = serializer.validated_data.get("notes", "")
        if not Claim.can_transition(claim.status, new_status):
            return error_response(
                f"Cannot change status from {claim.status} to {new_status}.",
                status_code=status.HTTP_400_BAD_REQUEST)
        if new_status in (ClaimStatus.APPROVED, ClaimStatus.PARTIALLY_APPROVED) \
                and approved_amount > claim.claim_amount:
            return error_response(
                f"Approved amount {approved_amount} exceeds claim amount "
                f"{claim.claim_amount}.",
                status_code=status.HTTP_400_BAD_REQUEST)
        now = timezone.localdate()
        claim.status = new_status
        claim.approved_amount = approved_amount
        claim.processed_date = now
        if notes:
            claim.notes = notes
        claim.save(update_fields=["status", "approved_amount", "processed_date",
                                  "notes", "updated_at"])
        log_audit(request.user, "CLAIM_DECIDED", "billing",
                   f"Claim {claim.claim_number} decided → {new_status} "
                   f"(approved {approved_amount}).",
                   object_type="Claim", object_id=str(claim.id), request=request)
        return success_response(ClaimSerializer(claim).data,
                                message=f"Claim {new_status.lower()}.")

    @extend_schema(summary="Mark an approved claim as paid", request=ClaimPaySerializer)
    @action(detail=True, methods=["post"])
    def pay(self, request, *args, **kwargs):
        claim = self.get_object()
        if claim.status not in (ClaimStatus.APPROVED, ClaimStatus.PARTIALLY_APPROVED):
            return error_response(
                "Only approved or partially approved claims can be paid.",
                status_code=status.HTTP_400_BAD_REQUEST)
        serializer = ClaimPaySerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        notes = serializer.validated_data.get("notes", "")
        claim.status = ClaimStatus.PAID
        claim.processed_date = timezone.localdate()
        if notes:
            claim.notes = notes
        claim.save(update_fields=["status", "processed_date", "notes", "updated_at"])
        RevenueTransaction.objects.create(
            invoice=claim.invoice, patient=claim.patient,
            type=LedgerType.INSURANCE_PAYMENT, amount=claim.approved_amount,
            transaction_date=claim.processed_date,
            payment_method="Insurance", reference=claim.claim_number,
            description=f"Insurance claim {claim.claim_number} paid for "
                        f"invoice {claim.invoice.invoice_number}.",
            recorded_by=request.user if request.user.is_authenticated else None,
            notes=notes)
        log_audit(request.user, "CLAIM_PAID", "billing",
                   f"Claim {claim.claim_number} paid "
                   f"(approved {claim.approved_amount}).",
                   object_type="Claim", object_id=str(claim.id), request=request)
        return success_response(ClaimSerializer(claim).data, message="Claim paid.")


@extend_schema(tags=["billing"], summary="Own invoice dues summary (patient portal)")
class PatientBillingSummaryView(APIView):
    """Read-only dues summary scoped to the signed-in patient's own profile."""

    permission_classes = [IsPatient]

    def get(self, request):
        patient = linked_patient(request.user)
        if patient is None:
            return success_response({
                "patient": None,
                "outstanding_dues": "0.00",
                "unpaid_invoices": 0,
                "total_invoices": 0,
                "invoices": [],
            }, message="Patient billing summary retrieved.")
        invoices = list(
            Invoice.objects.filter(patient=patient)
            .exclude(status=InvoiceStatus.CANCELLED)
            .order_by("-issue_date", "-created_at")
        )
        unpaid = [
            inv for inv in invoices
            if inv.status != InvoiceStatus.PAID and inv.due_amount > 0
        ]
        outstanding = sum((inv.due_amount for inv in invoices), Decimal("0.00"))
        return success_response({
            "patient": str(patient.id),
            "outstanding_dues": f"{outstanding:.2f}",
            "unpaid_invoices": len(unpaid),
            "total_invoices": len(invoices),
            "invoices": [
                {
                    "id": str(inv.id),
                    "invoice_number": inv.invoice_number,
                    "status": inv.status,
                    "total": f"{inv.total:.2f}",
                    "paid_amount": f"{inv.paid_amount:.2f}",
                    "due_amount": f"{inv.due_amount:.2f}",
                    "issue_date": inv.issue_date.isoformat(),
                    "due_date": inv.due_date.isoformat(),
                }
                for inv in unpaid
            ],
        }, message="Patient billing summary retrieved.")
