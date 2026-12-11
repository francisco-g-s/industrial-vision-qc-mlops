import os
import random
import re
from io import BytesIO
from pathlib import Path

from django.conf import settings
from django.db.models import Avg, Count, Q
from django.http import FileResponse
from django.shortcuts import get_object_or_404
from django.utils import timezone
from PIL import Image, ImageOps, UnidentifiedImageError
from rest_framework import status
from rest_framework.parsers import FormParser, MultiPartParser
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import DriftSnapshot, InspectionItem
from .serializers import (
    DriftSnapshotSerializer,
    InspectionItemSerializer,
    ReviewDecisionSerializer,
)
from .tasks import evaluate_drift_task, run_inspection_task

IMAGE_EXTENSIONS = {".png", ".jpg", ".jpeg"}
PIL_FORMAT_TO_EXT = {
    "PNG": ".png",
    "JPEG": ".jpg",
}
SAFE_SLUG_RE = re.compile(r"^[a-z0-9_-]{1,64}$")
ALLOWED_SUBFOLDERS = {"", "good", "defect"}


def _is_within_directory(candidate: Path, base_dir: Path) -> bool:
    try:
        candidate.resolve().relative_to(base_dir.resolve())
        return True
    except ValueError:
        return False


def _sanitize_slug(raw_value: str | None, default: str) -> str:
    value = (raw_value or "").strip().lower()
    if not value:
        return default
    if not SAFE_SLUG_RE.match(value):
        return default
    return value


def _resolve_sample_files(
    category: str,
    subfolder: str = "",
) -> list[Path]:
    clean_category = _sanitize_slug(category, "bottle")
    clean_sub = (subfolder or "").strip().lower()
    if clean_sub not in ALLOWED_SUBFOLDERS:
        clean_sub = ""

    base_dir = Path(settings.BASE_DIR).resolve()
    repo_root = Path(getattr(settings, "REPO_ROOT", base_dir.parent)).resolve()

    test_roots = [
        repo_root / "data_test" / clean_category,
        base_dir.parent / "data_test" / clean_category,
        base_dir / "data_test" / clean_category,
        Path("/app/data_test").resolve() / clean_category,
    ]

    for root in test_roots:
        resolved_root = root.resolve()
        target = (resolved_root / clean_sub).resolve() if clean_sub else resolved_root
        if not _is_within_directory(target, resolved_root) and target != resolved_root:
            continue
        if target.exists() and target.is_dir():
            files = sorted(
                p.resolve()
                for p in target.rglob("*")
                if p.is_file()
                and p.suffix.lower() in IMAGE_EXTENSIONS
                and _is_within_directory(p, resolved_root)
            )
            if files:
                return files

    return []


def _validate_and_normalize_upload(upload) -> tuple[BytesIO, str, str] | tuple[None, str]:
    max_bytes = getattr(settings, "MAX_UPLOAD_BYTES", 5 * 1024 * 1024)
    max_side = getattr(settings, "MAX_IMAGE_SIDE", 4096)
    max_pixels = getattr(settings, "MAX_IMAGE_PIXELS", 16_777_216)

    if upload.size is None or upload.size <= 0:
        return None, "El archivo enviado está vacío."
    if upload.size > max_bytes:
        max_mb = round(max_bytes / (1024 * 1024), 2)
        return None, f"La imagen supera el tamaño máximo permitido ({max_mb} MB)."

    raw_bytes = upload.read(max_bytes + 1)
    if len(raw_bytes) > max_bytes:
        max_mb = round(max_bytes / (1024 * 1024), 2)
        return None, f"La imagen supera el tamaño máximo permitido ({max_mb} MB)."

    previous_max_pixels = Image.MAX_IMAGE_PIXELS
    Image.MAX_IMAGE_PIXELS = max_pixels
    try:
        with Image.open(BytesIO(raw_bytes)) as probe:
            probe.verify()
            img_format = (probe.format or "").upper()

        if img_format not in PIL_FORMAT_TO_EXT:
            return None, "Formato de imagen no permitido. Usa PNG o JPG/JPEG."

        with Image.open(BytesIO(raw_bytes)) as img:
            img = ImageOps.exif_transpose(img)
            width, height = img.size
            if width <= 0 or height <= 0:
                return None, "Dimensiones de imagen inválidas."
            if width > max_side or height > max_side or (width * height) > max_pixels:
                return (
                    None,
                    f"La resolución de la imagen excede el límite permitido (máx. {max_side}px de lado).",
                )

            ext = PIL_FORMAT_TO_EXT[img_format]
            base_name = Path(upload.name or "upload").stem
            safe_stem = re.sub(r"[^A-Za-z0-9_-]", "_", base_name)[:64] or "image"
            clean_filename = f"{safe_stem}{ext}"

            out_buffer = BytesIO()
            save_kwargs = {"optimize": True}
            if img_format == "JPEG":
                if img.mode not in ("RGB", "L"):
                    img = img.convert("RGB")
                save_kwargs["quality"] = 90
            img.save(out_buffer, format=img_format, **save_kwargs)
            out_buffer.seek(0)
            return out_buffer, clean_filename, ""
    except (UnidentifiedImageError, Image.DecompressionBombError, OSError, ValueError):
        return None, "El archivo no es una imagen válida o es inseguro."
    finally:
        Image.MAX_IMAGE_PIXELS = previous_max_pixels


class SampleImageView(APIView):
    def get(self, request):
        category = _sanitize_slug(request.query_params.get("category"), "bottle")
        subfolder = (request.query_params.get("subfolder") or "").strip().lower()
        if subfolder not in ALLOWED_SUBFOLDERS:
            return Response(
                {"detail": "Subcarpeta no válida. Usa 'good', 'defect' o déjala vacía."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        use_random = request.query_params.get("random", "1").strip().lower() in {
            "1",
            "true",
            "yes",
        }

        files = _resolve_sample_files(category=category, subfolder=subfolder)
        if not files:
            return Response(
                {
                    "detail": (
                        f"No se encontraron imágenes para '{category}' "
                        f"(subfolder='{subfolder or 'todas'}')."
                    )
                },
                status=status.HTTP_404_NOT_FOUND,
            )

        if use_random and "index" not in request.query_params:
            chosen = random.choice(files)
        else:
            try:
                idx = int(request.query_params.get("index", 0)) % len(files)
            except ValueError:
                idx = random.randrange(len(files))
            chosen = files[idx]

        content_type = (
            "image/jpeg" if chosen.suffix.lower() in {".jpg", ".jpeg"} else "image/png"
        )
        file_handle = chosen.open("rb")
        response = FileResponse(file_handle, content_type=content_type, filename=chosen.name)
        response["X-Sample-Category"] = category
        response["X-Sample-Subfolder"] = chosen.parent.name
        return response


class InspectionListCreateView(APIView):
    parser_classes = [MultiPartParser, FormParser]

    def get(self, request):
        raw_category = (request.query_params.get("category") or "").strip().lower()
        item_status = (request.query_params.get("status") or "").strip()
        try:
            limit = int(request.query_params.get("limit", 30))
        except ValueError:
            limit = 30
        limit = max(1, min(limit, 200))

        qs = InspectionItem.objects.all()
        if raw_category and raw_category != "all":
            clean_cat = _sanitize_slug(raw_category, "")
            if not clean_cat:
                return Response({"results": []}, status=status.HTTP_200_OK)
            qs = qs.filter(category=clean_cat)
        if item_status:
            valid_statuses = {choice.value for choice in InspectionItem.Status}
            if item_status not in valid_statuses:
                return Response({"detail": "Estado no válido."}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(status=item_status)

        items = qs[:limit]
        serializer = InspectionItemSerializer(items, many=True, context={"request": request})
        return Response({"results": serializer.data}, status=status.HTTP_200_OK)

    def post(self, request):
        upload = request.FILES.get("image")
        if not upload:
            return Response(
                {"detail": "Debes enviar una imagen en el campo 'image'."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        validated = _validate_and_normalize_upload(upload)
        if validated[0] is None:
            return Response({"detail": validated[1]}, status=status.HTTP_400_BAD_REQUEST)
        clean_buffer, clean_filename, _ = validated

        category = _sanitize_slug(request.data.get("category"), "bottle")
        raw_source = str(request.data.get("source_name") or clean_filename)
        source_name = Path(raw_source).name[:255]

        raw_frame = request.data.get("source_frame")
        source_frame = None
        if raw_frame not in (None, ""):
            try:
                source_frame = int(raw_frame)
            except (TypeError, ValueError):
                return Response(
                    {"detail": "'source_frame' debe ser un número entero."},
                    status=status.HTTP_400_BAD_REQUEST,
                )

        item = InspectionItem.objects.create(
            category=category,
            source_name=source_name,
            source_frame=source_frame,
            status=InspectionItem.Status.QUEUED,
        )
        item.image.save(clean_filename, clean_buffer, save=True)

        sync_fallback = os.getenv("QC_RUN_SYNC", "false").strip().lower() == "true"
        if sync_fallback:
            run_inspection_task(item.pk)
            item.refresh_from_db()
        else:
            try:
                run_inspection_task.delay(item.pk)
            except Exception:
                item.status = InspectionItem.Status.NEEDS_REVIEW
                item.error_message = "Cola de procesamiento no disponible temporalmente."
                item.save(update_fields=["status", "error_message", "updated_at"])
                return Response(
                    {"detail": "No se pudo encolar la inspección. Inténtalo de nuevo en unos segundos."},
                    status=status.HTTP_503_SERVICE_UNAVAILABLE,
                )

        serializer = InspectionItemSerializer(item, context={"request": request})
        return Response(serializer.data, status=status.HTTP_202_ACCEPTED)

    def delete(self, request):
        confirm = (request.query_params.get("confirm") or "").strip().lower() in {"1", "true", "yes"}
        if not confirm:
            return Response(
                {"detail": "Para borrar registros debes enviar ?confirm=true."},
                status=status.HTTP_400_BAD_REQUEST,
            )

        raw_category = (request.query_params.get("category") or "all").strip().lower()
        qs = InspectionItem.objects.all()
        if raw_category and raw_category != "all":
            clean_cat = _sanitize_slug(raw_category, "")
            if not clean_cat:
                return Response({"detail": "Categoría no válida."}, status=status.HTTP_400_BAD_REQUEST)
            qs = qs.filter(category=clean_cat)
            category_label = clean_cat
        else:
            category_label = "all"

        deleted_count, _ = qs.delete()
        return Response({"deleted": deleted_count, "category": category_label}, status=status.HTTP_200_OK)


class InspectionDetailView(APIView):
    def get(self, request, pk: int):
        item = get_object_or_404(InspectionItem, pk=pk)
        serializer = InspectionItemSerializer(item, context={"request": request})
        return Response(serializer.data, status=status.HTTP_200_OK)


class InspectionReviewView(APIView):
    def post(self, request, pk: int):
        item = get_object_or_404(InspectionItem, pk=pk)
        serializer = ReviewDecisionSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)

        decision = serializer.validated_data["review_decision"]
        notes = serializer.validated_data["review_notes"][:2000]

        item.review_decision = decision
        item.review_notes = notes
        item.reviewed_at = timezone.now()
        item.status = (
            InspectionItem.Status.AUTO_OK
            if decision == InspectionItem.ReviewDecision.APPROVED_OK
            else InspectionItem.Status.AUTO_DEFECT
        )
        item.save(
            update_fields=[
                "review_decision",
                "review_notes",
                "reviewed_at",
                "status",
                "updated_at",
            ]
        )

        out = InspectionItemSerializer(item, context={"request": request})
        return Response(out.data, status=status.HTTP_200_OK)


class MetricsSummaryView(APIView):
    def get(self, request):
        raw_category = (request.query_params.get("category") or "all").strip().lower()
        if raw_category in ("all", "mixed", ""):
            category = "all"
            qs = InspectionItem.objects.all()
            latest_drift = DriftSnapshot.objects.order_by("-id").first()
        else:
            category = _sanitize_slug(raw_category, "all")
            if category == "all":
                qs = InspectionItem.objects.all()
                latest_drift = DriftSnapshot.objects.order_by("-id").first()
            else:
                qs = InspectionItem.objects.filter(category=category)
                latest_drift = DriftSnapshot.objects.filter(category=category).order_by("-id").first()

        agg = qs.aggregate(
            total=Count("id"),
            auto_ok=Count("id", filter=Q(status=InspectionItem.Status.AUTO_OK)),
            auto_defect=Count("id", filter=Q(status=InspectionItem.Status.AUTO_DEFECT)),
            needs_review=Count("id", filter=Q(status=InspectionItem.Status.NEEDS_REVIEW)),
            reviewed_count=Count(
                "id",
                filter=~Q(review_decision=InspectionItem.ReviewDecision.NONE),
            ),
            avg_latency_ms=Avg("latency_ms"),
        )

        total = agg["total"] or 0
        needs_review = agg["needs_review"] or 0
        review_rate = (needs_review / total) if total > 0 else 0.0

        latest_item = qs.filter(latency_ms__isnull=False).first()

        return Response(
            {
                "category": category,
                "counts": {
                    "total": total,
                    "auto_ok": agg["auto_ok"] or 0,
                    "auto_defect": agg["auto_defect"] or 0,
                    "needs_review": needs_review,
                    "reviewed": agg["reviewed_count"] or 0,
                },
                "review_rate": round(review_rate, 4),
                "latency_ms": {
                    "avg": round(float(agg["avg_latency_ms"]), 2)
                    if agg["avg_latency_ms"] is not None
                    else None,
                    "last": round(float(latest_item.latency_ms), 2)
                    if latest_item and latest_item.latency_ms is not None
                    else None,
                },
                "reference_benchmark": {
                    "hardware": "NVIDIA RTX 4060 Ti (16 GB)",
                    "p50_ms": 25.74,
                    "p95_ms": 31.31,
                    "throughput_img_per_sec": 37.64,
                    "peak_vram_mb": 32.8,
                },
                "latest_drift": (
                    DriftSnapshotSerializer(latest_drift).data if latest_drift else None
                ),
            },
            status=status.HTTP_200_OK,
        )


class DriftStatusView(APIView):
    def get(self, request):
        category = _sanitize_slug(request.query_params.get("category"), "bottle")
        latest = DriftSnapshot.objects.filter(category=category).first()
        history = DriftSnapshot.objects.filter(category=category)[:10]
        return Response(
            {
                "latest": DriftSnapshotSerializer(latest).data if latest else None,
                "history": DriftSnapshotSerializer(history, many=True).data,
            },
            status=status.HTTP_200_OK,
        )


class DriftEvaluateView(APIView):
    def post(self, request):
        category = _sanitize_slug(request.data.get("category"), "bottle")
        try:
            window_size = int(request.data.get("window_size", 40))
        except (TypeError, ValueError):
            return Response(
                {"detail": "'window_size' debe ser un número entero."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        window_size = max(5, min(window_size, 500))

        result = evaluate_drift_task(category=category, window_size=window_size)
        return Response(result, status=status.HTTP_200_OK)