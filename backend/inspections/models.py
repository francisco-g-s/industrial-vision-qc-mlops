from django.db import models


class InspectionItem(models.Model):
    class Status(models.TextChoices):
        QUEUED = "QUEUED", "En cola"
        PROCESSING = "PROCESSING", "Procesando"
        AUTO_OK = "AUTO_OK", "OK automático"
        AUTO_DEFECT = "AUTO_DEFECT", "Defecto automático"
        NEEDS_REVIEW = "NEEDS_REVIEW", "Revisión manual"

    class ReviewDecision(models.TextChoices):
        NONE = "NONE", "Sin revisar"
        APPROVED_OK = "APPROVED_OK", "Aprobado (OK)"
        CONFIRMED_DEFECT = "CONFIRMED_DEFECT", "Confirmado defecto"

    category = models.CharField(max_length=64, default="bottle", db_index=True)
    source_name = models.CharField(max_length=255, blank=True)
    source_frame = models.IntegerField(null=True, blank=True)

    image = models.ImageField(upload_to="inspections/originals/%Y/%m/%d/")
    heatmap = models.ImageField(upload_to="inspections/heatmaps/%Y/%m/%d/", null=True, blank=True)

    status = models.CharField(
        max_length=20,
        choices=Status.choices,
        default=Status.QUEUED,
        db_index=True,
    )
    anomaly_score = models.FloatField(null=True, blank=True)
    uncertainty = models.FloatField(null=True, blank=True)
    latency_ms = models.FloatField(null=True, blank=True)
    checkpoint_name = models.CharField(max_length=128, default="bottle_ae.pt")

    review_decision = models.CharField(
        max_length=20,
        choices=ReviewDecision.choices,
        default=ReviewDecision.NONE,
    )
    review_notes = models.TextField(blank=True)
    reviewed_at = models.DateTimeField(null=True, blank=True)

    error_message = models.TextField(blank=True)
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return f"#{self.pk} [{self.category}] {self.status}"


class DriftSnapshot(models.Model):
    category = models.CharField(max_length=64, default="bottle", db_index=True)
    drift_detected = models.BooleanField(default=False, db_index=True)
    ks_statistic = models.FloatField()
    p_value = models.FloatField()
    p_value_threshold = models.FloatField(default=0.05)
    reference_mean = models.FloatField()
    current_mean = models.FloatField()
    mean_shift = models.FloatField()
    current_count = models.IntegerField()
    created_at = models.DateTimeField(auto_now_add=True, db_index=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        flag = "DRIFT" if self.drift_detected else "OK"
        return f"Drift #{self.pk} ({flag}) p={self.p_value:.4g}"