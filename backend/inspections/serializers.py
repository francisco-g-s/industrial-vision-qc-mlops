from rest_framework import serializers

from .models import DriftSnapshot, InspectionItem


class InspectionItemSerializer(serializers.ModelSerializer):
    image_url = serializers.SerializerMethodField()
    heatmap_url = serializers.SerializerMethodField()

    class Meta:
        model = InspectionItem
        fields = [
            "id",
            "category",
            "source_name",
            "source_frame",
            "image",
            "image_url",
            "heatmap",
            "heatmap_url",
            "status",
            "anomaly_score",
            "uncertainty",
            "latency_ms",
            "checkpoint_name",
            "review_decision",
            "review_notes",
            "reviewed_at",
            "error_message",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "id",
            "heatmap",
            "heatmap_url",
            "status",
            "anomaly_score",
            "uncertainty",
            "latency_ms",
            "checkpoint_name",
            "review_decision",
            "review_notes",
            "reviewed_at",
            "error_message",
            "created_at",
            "updated_at",
        ]

    def _build_url(self, file_field) -> str | None:
        if not file_field:
            return None
        request = self.context.get("request")
        url = file_field.url
        return request.build_absolute_uri(url) if request else url

    def get_image_url(self, obj: InspectionItem) -> str | None:
        return self._build_url(obj.image)

    def get_heatmap_url(self, obj: InspectionItem) -> str | None:
        return self._build_url(obj.heatmap)


class ReviewDecisionSerializer(serializers.Serializer):
    review_decision = serializers.ChoiceField(
        choices=[
            InspectionItem.ReviewDecision.APPROVED_OK,
            InspectionItem.ReviewDecision.CONFIRMED_DEFECT,
        ]
    )
    review_notes = serializers.CharField(required=False, allow_blank=True, default="")


class DriftSnapshotSerializer(serializers.ModelSerializer):
    class Meta:
        model = DriftSnapshot
        fields = [
            "id",
            "category",
            "drift_detected",
            "ks_statistic",
            "p_value",
            "p_value_threshold",
            "reference_mean",
            "current_mean",
            "mean_shift",
            "current_count",
            "created_at",
        ]