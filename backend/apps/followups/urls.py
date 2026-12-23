"""Follow-ups URL namespace: /api/follow-ups/."""

from rest_framework.routers import SimpleRouter

from apps.followups.views import FollowUpViewSet

router = SimpleRouter()
router.register("", FollowUpViewSet, basename="follow-ups")

urlpatterns = [*router.urls]
