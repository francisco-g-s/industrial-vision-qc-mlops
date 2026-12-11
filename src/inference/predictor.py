"""
Carga uno o varios checkpoints entrenados (`<category>_ae.pt`), evalúa imágenes
mediante MC Dropout para obtener `anomaly_score` e `uncertainty`, las clasifica
en `AUTO_OK`, `AUTO_DEFECT` o `NEEDS_REVIEW`, permite guardar mapas de error y
mide latencia (p50/p95), throughput y pico de VRAM en GPU.
"""

import argparse
import time
from pathlib import Path
from typing import Any

from matplotlib import cm
import numpy as np
from PIL import Image
import torch
from torchvision import transforms

from src.models.uncertainty_autoencoder import UncertaintyConvAutoencoder


class AnomalyPredictor:
    """Carga un checkpoint entrenado, clasifica con incertidumbre y mide rendimiento."""

    def __init__(
        self,
        checkpoint_path: str | Path,
        device: torch.device | None = None,
        mc_samples: int = 20,
        margin_ratio: float = 0.05,
    ) -> None:
        self.device = device or torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.mc_samples = mc_samples
        self.margin_ratio = margin_ratio

        checkpoint = torch.load(Path(checkpoint_path), map_location=self.device, weights_only=False)
        self.category: str = checkpoint.get("category", "bottle")
        self.image_size: int = int(checkpoint.get("image_size", 256))
        dropout_p: float = float(checkpoint.get("dropout_p", 0.10))
        metrics: dict[str, Any] = checkpoint.get("metrics", {})

        self.anomaly_threshold: float = float(metrics.get("anomaly_threshold", 0.05))
        self.uncertainty_threshold: float = float(metrics.get("uncertainty_threshold", 0.01))

        self.model = UncertaintyConvAutoencoder(dropout_p=dropout_p)
        self.model.load_state_dict(checkpoint["model_state_dict"])
        self.model.to(self.device)
        self.model.eval()

        self.transform = transforms.Compose([
            transforms.Resize((self.image_size, self.image_size)),
            transforms.ToTensor(),
            transforms.Normalize(mean=[0.485, 0.456, 0.406], std=[0.229, 0.224, 0.225]),
        ])

    def _classify(self, score: float, uncertainty: float) -> str:
        """Aplica la política de decisión automática vs. revisión manual."""
        band = abs(self.anomaly_threshold) * self.margin_ratio
        near_threshold = abs(score - self.anomaly_threshold) <= band
        high_uncertainty = uncertainty >= self.uncertainty_threshold

        if high_uncertainty or near_threshold:
            return "NEEDS_REVIEW"
        if score >= self.anomaly_threshold:
            return "AUTO_DEFECT"
        return "AUTO_OK"

    def _load_tensor(self, image_path: Path) -> torch.Tensor:
        with Image.open(image_path) as img:
            return self.transform(img.convert("RGB")).unsqueeze(0).to(self.device)

    def predict_image(self, image_path: str | Path) -> dict[str, Any]:
        """Evalúa una sola imagen y devuelve score, incertidumbre, estado y latencia (ms)."""
        img_path = Path(image_path)
        tensor_img = self._load_tensor(img_path)

        if self.device.type == "cuda":
            torch.cuda.synchronize()
        start = time.perf_counter()

        outputs = self.model.predict_with_uncertainty(tensor_img, mc_samples=self.mc_samples)

        if self.device.type == "cuda":
            torch.cuda.synchronize()
        latency_ms = (time.perf_counter() - start) * 1000.0

        score = float(outputs["anomaly_score"].item())
        uncertainty = float(outputs["uncertainty"].item())
        status = self._classify(score, uncertainty)

        return {
            "path": str(img_path),
            "category": self.category,
            "anomaly_score": score,
            "uncertainty": uncertainty,
            "status": status,
            "latency_ms": latency_ms,
        }

    def predict_with_heatmap(
        self,
        image_path: str | Path,
        heatmap_output_path: str | Path | None = None,
    ) -> dict[str, Any]:
        """Evalúa una imagen y genera un mapa de error de reconstrucción normalizado."""
        img_path = Path(image_path)
        tensor_img = self._load_tensor(img_path)

        if self.device.type == "cuda":
            torch.cuda.synchronize()
        start = time.perf_counter()

        outputs = self.model.predict_with_uncertainty(tensor_img, mc_samples=self.mc_samples)
        recon_mean = outputs["reconstruction"]

        err_map = ((tensor_img - recon_mean) ** 2).mean(dim=1).squeeze(0).detach().cpu().numpy()

        if self.device.type == "cuda":
            torch.cuda.synchronize()
        latency_ms = (time.perf_counter() - start) * 1000.0

        score = float(outputs["anomaly_score"].item())
        uncertainty = float(outputs["uncertainty"].item())
        status = self._classify(score, uncertainty)

        saved_heatmap: str | None = None
        if heatmap_output_path is not None:
            out_path = Path(heatmap_output_path)
            out_path.parent.mkdir(parents=True, exist_ok=True)
            denom = max(float(err_map.max() - err_map.min()), 1e-8)
            norm_map = np.clip((err_map - err_map.min()) / denom, 0.0, 1.0)
            rgba_map = (cm.jet(norm_map) * 255).astype(np.uint8)
            Image.fromarray(rgba_map, mode="RGBA").save(out_path)
            saved_heatmap = str(out_path)

        return {
            "path": str(img_path),
            "category": self.category,
            "anomaly_score": score,
            "uncertainty": uncertainty,
            "status": status,
            "latency_ms": latency_ms,
            "heatmap_path": saved_heatmap,
        }

    def run_benchmark(self, image_paths: list[Path], warmup: int = 3) -> dict[str, float]:
        """Mide latencia p50/p95 (ms), throughput (img/s) y pico de VRAM (MB)."""
        if not image_paths:
            raise ValueError("Se necesita al menos una imagen para ejecutar el benchmark.")

        if self.device.type == "cuda":
            torch.cuda.reset_peak_memory_stats(self.device)

        for img_path in image_paths[: min(warmup, len(image_paths))]:
            self.predict_image(img_path)

        latencies: list[float] = []
        for img_path in image_paths:
            result = self.predict_image(img_path)
            latencies.append(float(result["latency_ms"]))

        lat_arr = np.asarray(latencies, dtype=float)
        p50_ms = float(np.percentile(lat_arr, 50))
        p95_ms = float(np.percentile(lat_arr, 95))
        mean_ms = float(np.mean(lat_arr))
        throughput_fps = 1000.0 / max(mean_ms, 1e-6)
        peak_vram_mb = (
            float(torch.cuda.max_memory_allocated(self.device) / (1024**2))
            if self.device.type == "cuda"
            else 0.0
        )

        return {
            "samples": float(len(latencies)),
            "p50_ms": p50_ms,
            "p95_ms": p95_ms,
            "mean_ms": mean_ms,
            "throughput_img_per_sec": throughput_fps,
            "peak_vram_mb": peak_vram_mb,
        }


class MultiCategoryPredictor:
    """Mantiene en caché un AnomalyPredictor por categoría para evitar recargas en la cinta."""

    def __init__(
        self,
        checkpoints_dir: str | Path = "checkpoints",
        device: torch.device | None = None,
        mc_samples: int = 20,
        margin_ratio: float = 0.05,
    ) -> None:
        self.checkpoints_dir = Path(checkpoints_dir)
        self.device = device or torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.mc_samples = mc_samples
        self.margin_ratio = margin_ratio
        self._predictors: dict[str, AnomalyPredictor] = {}

    def get_predictor(self, category: str) -> AnomalyPredictor:
        if category not in self._predictors:
            ckpt_path = self.checkpoints_dir / f"{category}_ae.pt"
            if not ckpt_path.exists():
                raise FileNotFoundError(
                    f"No existe checkpoint para la categoría '{category}': {ckpt_path}"
                )
            self._predictors[category] = AnomalyPredictor(
                checkpoint_path=ckpt_path,
                device=self.device,
                mc_samples=self.mc_samples,
                margin_ratio=self.margin_ratio,
            )
        return self._predictors[category]

    def predict_image(self, category: str, image_path: str | Path) -> dict[str, Any]:
        return self.get_predictor(category).predict_image(image_path)

    def predict_with_heatmap(
        self,
        category: str,
        image_path: str | Path,
        heatmap_output_path: str | Path | None = None,
    ) -> dict[str, Any]:
        return self.get_predictor(category).predict_with_heatmap(
            image_path=image_path,
            heatmap_output_path=heatmap_output_path,
        )


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Inferencia y benchmark por categoría MVTec.")
    parser.add_argument("--category", type=str, default="bottle", help="Categoría a evaluar")
    parser.add_argument(
        "--checkpoints-dir",
        type=str,
        default="checkpoints",
        help="Directorio con checkpoints <category>_ae.pt",
    )
    parser.add_argument(
        "--checkpoint-path",
        type=str,
        default=None,
        help="Ruta explícita al checkpoint (si se omite, usa <checkpoints-dir>/<category>_ae.pt)",
    )
    parser.add_argument(
        "--images-dir",
        type=str,
        default=None,
        help="Carpeta de imágenes de prueba (si se omite, usa data/raw/<category>/test)",
    )
    parser.add_argument("--mc-samples", type=int, default=20)
    return parser.parse_args()


def main(
    category: str = "bottle",
    checkpoints_dir: str = "checkpoints",
    checkpoint_path: str | None = None,
    images_dir: str | None = None,
    mc_samples: int = 20,
) -> None:
    resolved_ckpt = (
        Path(checkpoint_path)
        if checkpoint_path
        else Path(checkpoints_dir) / f"{category}_ae.pt"
    )
    resolved_images_dir = (
        Path(images_dir)
        if images_dir
        else Path("data") / "raw" / category / "test"
    )

    predictor = AnomalyPredictor(checkpoint_path=resolved_ckpt, mc_samples=mc_samples)
    image_paths = sorted(resolved_images_dir.rglob("*.png"))
    if not image_paths:
        raise FileNotFoundError(f"No se encontraron imágenes .png en {resolved_images_dir}")

    sample_results = [predictor.predict_image(p) for p in image_paths[:5]]
    for item in sample_results:
        print(
            f"{Path(item['path']).name:<14} | status={item['status']:<11} | "
            f"score={item['anomaly_score']:.6f} | unc={item['uncertainty']:.6f} | "
            f"lat={item['latency_ms']:.2f} ms"
        )

    stats = predictor.run_benchmark(image_paths)
    print("\n--- Benchmark ---")
    print(
        f"Muestras: {int(stats['samples'])} | p50: {stats['p50_ms']:.2f} ms | "
        f"p95: {stats['p95_ms']:.2f} ms | Throughput: {stats['throughput_img_per_sec']:.2f} img/s | "
        f"Pico VRAM: {stats['peak_vram_mb']:.1f} MB"
    )


if __name__ == "__main__":
    args = parse_args()
    main(
        category=args.category,
        checkpoints_dir=args.checkpoints_dir,
        checkpoint_path=args.checkpoint_path,
        images_dir=args.images_dir,
        mc_samples=args.mc_samples,
    )