from django.urls import path

from .views import (
    DriftEvaluateView,
    DriftStatusView,
    InspectionDetailView,
    InspectionListCreateView,
    InspectionReviewView,
    MetricsSummaryView,
    SampleImageView,
)

urlpatterns = [
    path("inspections/", InspectionListCreateView.as_view(), name="inspection-list-create"),
    path("inspections/<int:pk>/", InspectionDetailView.as_view(), name="inspection-detail"),
    path("inspections/<int:pk>/review/", InspectionReviewView.as_view(), name="inspection-review"),
    path("metrics/summary/", MetricsSummaryView.as_view(), name="metrics-summary"),
    path("drift/status/", DriftStatusView.as_view(), name="drift-status"),
    path("drift/evaluate/", DriftEvaluateView.as_view(), name="drift-evaluate"),
    path("sample-image/", SampleImageView.as_view(), name="sample-image")
]