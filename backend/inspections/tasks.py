import os
import re
from pathlib import Path
from typing import Any

from celery import shared_task
from django.conf import settings
from django.core.files import File
import numpy as np
import torch

from src.inference.drift import detect_score_drift
from src.inference.predictor import AnomalyPredictor

from .models import DriftSnapshot, InspectionItem

_PREDICTOR_CACHE: dict[tuple[str, int, str], AnomalyPredictor] = {}
SAFE_CATEGORY_RE = re.compile(r"^[a-z0-9_-]{1,64}$")


def _sanitize_category(raw_category: str | None) -> str:
    value = (raw_category or "bottle").strip().lower()
    if SAFE_CATEGORY_RE.match(value):
        return value
    return "bottle"


def _is_within_directory(candidate: Path, base_dir: Path) -> bool:
    try:
        candidate.resolve().relative_to(base_dir.resolve())
        return True
    except ValueError:
        return False


def _resolve_device() -> torch.device:
    forced = os.getenv("QC_DEVICE", "").strip().lower()
    if forced in {"cpu", "cuda"}:
        if forced == "cuda" and not torch.cuda.is_available():
            return torch.device("cpu")
        return torch.device(forced)
    return torch.device("cuda" if torch.cuda.is_available() else "cpu")


def _resolve_repo_root() -> Path:
    base_dir = Path(settings.BASE_DIR).resolve()
    return Path(getattr(settings, "REPO_ROOT", base_dir.parent)).resolve()


def _resolve_mc_samples(mc_samples: int | None = None) -> int:
    if mc_samples is not None:
        return max(1, min(int(mc_samples), 100))
    raw = os.getenv("QC_MC_SAMPLES", "20").strip()
    try:
        val = int(raw)
    except ValueError:
        val = 20
    return max(1, min(val, 100))


def get_predictor(
    category: str = "bottle",
    checkpoint_path: str | None = None,
    mc_samples: int | None = None,
) -> AnomalyPredictor:
    """Reutiliza una instancia de AnomalyPredictor por categoría, worker y configuración."""
    repo_root = _resolve_repo_root()
    checkpoints_root = (repo_root / "checkpoints").resolve()
    clean_category = _sanitize_category(category)

    if checkpoint_path:
        resolved_ckpt = Path(checkpoint_path).resolve()
        if not _is_within_directory(resolved_ckpt, checkpoints_root):
            raise ValueError("Ruta de checkpoint fuera del directorio permitido.")
    elif os.getenv("QC_CHECKPOINT_PATH") and clean_category == "bottle":
        resolved_ckpt = Path(os.getenv("QC_CHECKPOINT_PATH", "")).resolve()
        if not _is_within_directory(resolved_ckpt, checkpoints_root):
            raise ValueError("QC_CHECKPOINT_PATH fuera del directorio permitido.")
    else:
        resolved_ckpt = (checkpoints_root / f"{clean_category}_ae.pt").resolve()
        if not _is_within_directory(resolved_ckpt, checkpoints_root):
            raise ValueError("Nombre de checkpoint inválido.")

    resolved_mc = _resolve_mc_samples(mc_samples)
    device = _resolve_device()
    cache_key = (str(resolved_ckpt), resolved_mc, device.type)

    if cache_key not in _PREDICTOR_CACHE:
        if not resolved_ckpt.exists() or not resolved_ckpt.is_file():
            raise FileNotFoundError(
                f"No se encontró el checkpoint para la categoría '{clean_category}': {resolved_ckpt}"
            )
        _PREDICTOR_CACHE[cache_key] = AnomalyPredictor(
            checkpoint_path=resolved_ckpt,
            device=device,
            mc_samples=resolved_mc,
        )
    return _PREDICTOR_CACHE[cache_key]


def _build_reference_scores(category: str, predictor: AnomalyPredictor) -> np.ndarray:
    """Calcula scores de referencia desde muestras sanas si están disponibles en disco."""
    repo_root = _resolve_repo_root()
    clean_category = _sanitize_category(category)
    candidates = [
        repo_root / "data_test" / clean_category / "good",
        repo_root / "data" / "raw" / clean_category / "test" / "good",
        repo_root / "data" / "raw" / clean_category / "train" / "good",
    ]
    for ref_dir in candidates:
        resolved_dir = ref_dir.resolve()
        if resolved_dir.exists() and resolved_dir.is_dir():
            imgs = sorted(
                p.resolve()
                for p in resolved_dir.glob("*.png")
                if p.is_file() and _is_within_directory(p, resolved_dir)
            )
            if len(imgs) >= 5:
                return np.asarray(
                    [float(predictor.predict_image(p)["anomaly_score"]) for p in imgs[:80]],
                    dtype=float,
                )
    raise FileNotFoundError(
        f"No se encontraron muestras de referencia reales para '{clean_category}' al evaluar drift."
    )


def _build_safe_tmp_heatmap_path(inspection_id: int) -> Path:
    media_root = Path(settings.MEDIA_ROOT).resolve()
    tmp_dir = (media_root / "tmp_heatmaps").resolve()
    tmp_dir.mkdir(parents=True, exist_ok=True)
    candidate = (tmp_dir / f"item_{int(inspection_id)}_heatmap.png").resolve()
    if not _is_within_directory(candidate, tmp_dir):
        raise ValueError("Ruta temporal de heatmap inválida.")
    return candidate


@shared_task(bind=True, max_retries=2, default_retry_delay=3)
def run_inspection_task(self, inspection_id: int) -> dict[str, Any]:
    """Procesa una inspección en segundo plano con el modelo de su categoría."""
    try:
        item = InspectionItem.objects.get(pk=inspection_id)
    except InspectionItem.DoesNotExist:
        return {"inspection_id": inspection_id, "error": "not_found"}

    item.status = InspectionItem.Status.PROCESSING
    item.error_message = ""
    item.save(update_fields=["status", "error_message", "updated_at"])

    tmp_heatmap_path = _build_safe_tmp_heatmap_path(item.pk)

    try:
        category = _sanitize_category(item.category)
        predictor = get_predictor(category=category)
        image_path = Path(item.image.path).resolve()
        media_root = Path(settings.MEDIA_ROOT).resolve()
        if not image_path.exists() or not _is_within_directory(image_path, media_root):
            raise FileNotFoundError("Archivo de imagen de inspección no encontrado o fuera de MEDIA_ROOT.")

        result = predictor.predict_with_heatmap(
            image_path=image_path,
            heatmap_output_path=tmp_heatmap_path,
        )

        item.category = category
        item.checkpoint_name = f"{category}_ae.pt"
        item.anomaly_score = float(result["anomaly_score"])
        item.uncertainty = float(result["uncertainty"])
        item.latency_ms = float(result["latency_ms"])
        item.status = str(result["status"])

        if tmp_heatmap_path.exists() and _is_within_directory(tmp_heatmap_path, tmp_heatmap_path.parent):
            with tmp_heatmap_path.open("rb") as f:
                item.heatmap.save(f"item_{item.pk}_heatmap.png", File(f), save=False)
            tmp_heatmap_path.unlink(missing_ok=True)

        item.save()
        return {
            "inspection_id": item.pk,
            "category": item.category,
            "status": item.status,
            "anomaly_score": item.anomaly_score,
            "uncertainty": item.uncertainty,
            "latency_ms": item.latency_ms,
        }
    except (FileNotFoundError, ValueError) as exc:
        if tmp_heatmap_path.exists():
            tmp_heatmap_path.unlink(missing_ok=True)
        item.status = InspectionItem.Status.NEEDS_REVIEW
        item.error_message = str(exc)[:1000]
        item.save(update_fields=["status", "error_message", "updated_at"])
        return {
            "inspection_id": item.pk,
            "category": item.category,
            "status": item.status,
            "error": str(exc),
        }
    except Exception as exc:
        if tmp_heatmap_path.exists():
            tmp_heatmap_path.unlink(missing_ok=True)
        retries_exhausted = self.request.retries >= self.max_retries
        item.status = InspectionItem.Status.NEEDS_REVIEW if retries_exhausted else InspectionItem.Status.QUEUED
        item.error_message = str(exc)[:1000]
        item.save(update_fields=["status", "error_message", "updated_at"])
        if retries_exhausted:
            return {
                "inspection_id": item.pk,
                "category": item.category,
                "status": item.status,
                "error": str(exc),
            }
        raise self.retry(exc=exc)


@shared_task
def evaluate_drift_task(category: str = "bottle", window_size: int = 40) -> dict[str, Any]:
    """Compara los últimos scores de PostgreSQL contra la referencia de calibración."""
    clean_category = _sanitize_category(category)
    bounded_window = max(5, min(int(window_size), 500))

    scores = list(
        InspectionItem.objects.filter(category=clean_category, anomaly_score__isnull=False)
        .order_by("-created_at")
        .values_list("anomaly_score", flat=True)[:bounded_window]
    )
    if len(scores) < 5:
        return {
            "category": clean_category,
            "skipped": True,
            "reason": "insufficient_samples",
            "count": len(scores),
        }

    predictor = get_predictor(category=clean_category)
    reference_scores = _build_reference_scores(category=clean_category, predictor=predictor)
    current_scores = np.asarray(list(reversed(scores)), dtype=float)

    report = detect_score_drift(reference_scores=reference_scores, current_scores=current_scores)

    snapshot = DriftSnapshot.objects.create(
        category=clean_category,
        drift_detected=bool(report["drift_detected"]),
        ks_statistic=float(report["ks_statistic"]),
        p_value=float(report["p_value"]),
        p_value_threshold=float(report.get("p_value_threshold", 0.05)),
        reference_mean=float(report["reference_mean"]),
        current_mean=float(report["current_mean"]),
        mean_shift=float(report["mean_shift"]),
        current_count=int(report["current_count"]),
    )
    return {"snapshot_id": snapshot.pk, **report}