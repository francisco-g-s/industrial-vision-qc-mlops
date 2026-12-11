"""
Compara los `anomaly_score` de un lote actual frente a una distribución de referencia
mediante el test de Kolmogorov-Smirnov (`ks_2samp`) y la diferencia de medias
(`mean_shift`) para detectar si los datos se han desplazado (`drift`).

Puede recibir las puntuaciones desde archivos (`.json`, `.npy` o `.txt`), calcularlas
a partir de carpetas de imágenes `.png` usando el checkpoint `<category>_ae.pt` y
`AnomalyPredictor`, o ejecutar una demo sintética si no se indican fuentes.
"""
import argparse
import json
from pathlib import Path
from typing import Any

import numpy as np
from scipy.stats import ks_2samp


def detect_score_drift(
    reference_scores: list[float] | np.ndarray,
    current_scores: list[float] | np.ndarray,
    p_value_threshold: float = 0.05,
) -> dict[str, Any]:
    """Compara la distribución de anomaly_scores actual frente a la de referencia."""
    ref = np.asarray(reference_scores, dtype=float)
    cur = np.asarray(current_scores, dtype=float)

    if ref.size < 5 or cur.size < 5:
        raise ValueError("Se requieren al menos 5 muestras en referencia y en el lote actual.")

    ks_stat, p_value = ks_2samp(ref, cur)
    ref_mean = float(np.mean(ref))
    cur_mean = float(np.mean(cur))
    mean_shift = cur_mean - ref_mean
    drift_detected = bool(p_value < p_value_threshold)

    return {
        "drift_detected": drift_detected,
        "ks_statistic": float(ks_stat),
        "p_value": float(p_value),
        "p_value_threshold": float(p_value_threshold),
        "reference_mean": ref_mean,
        "current_mean": cur_mean,
        "mean_shift": mean_shift,
        "current_count": int(cur.size),
    }


def _load_scores_file(path: Path) -> list[float]:
    """Carga una lista de scores desde un archivo .json, .npy o .txt."""
    if not path.exists():
        raise FileNotFoundError(f"No existe el archivo de scores: {path}")

    if path.suffix.lower() == ".json":
        data = json.loads(path.read_text(encoding="utf-8"))
        if isinstance(data, dict) and "scores" in data:
            return [float(x) for x in data["scores"]]
        if isinstance(data, list):
            return [float(x) for x in data]
        raise ValueError(f"Formato JSON no soportado en {path}")

    if path.suffix.lower() == ".npy":
        return np.load(path).astype(float).ravel().tolist()

    return [
        float(line.strip())
        for line in path.read_text(encoding="utf-8").splitlines()
        if line.strip()
    ]


def _scores_from_images(
    category: str,
    images_dir: Path,
    checkpoints_dir: Path,
    mc_samples: int = 20,
) -> list[float]:
    """Calcula los anomaly_scores de las imágenes .png usando el checkpoint de la categoría."""
    from src.inference.predictor import AnomalyPredictor

    if not images_dir.exists():
        raise FileNotFoundError(f"No existe el directorio de imágenes: {images_dir}")

    ckpt_path = checkpoints_dir / f"{category}_ae.pt"
    if not ckpt_path.exists():
        raise FileNotFoundError(f"No existe el checkpoint para '{category}': {ckpt_path}")

    predictor = AnomalyPredictor(checkpoint_path=ckpt_path, mc_samples=mc_samples)
    image_paths = sorted(images_dir.rglob("*.png"))
    if not image_paths:
        raise FileNotFoundError(f"No se encontraron imágenes .png en {images_dir}")

    return [float(predictor.predict_image(p)["anomaly_score"]) for p in image_paths]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Evalúa drift en anomaly_scores mediante la prueba Kolmogorov-Smirnov (KS)."
    )
    parser.add_argument(
        "--category",
        type=str,
        default="bottle",
        help="Categoría del producto (ej: bottle, cable, capsule, transistor).",
    )
    parser.add_argument(
        "--checkpoints-dir",
        type=str,
        default="checkpoints",
        help="Directorio donde se guardan los checkpoints <category>_ae.pt.",
    )
    parser.add_argument(
        "--ref-dir",
        type=str,
        default=None,
        help="Carpeta con imágenes .png de referencia (ej: data/raw/cable/test/good).",
    )
    parser.add_argument(
        "--cur-dir",
        type=str,
        default=None,
        help="Carpeta con imágenes .png del lote actual (ej: data/raw/cable/test/bent_wire).",
    )
    parser.add_argument(
        "--ref-file",
        type=str,
        default=None,
        help="Archivo (.json, .npy, .txt) con los scores de referencia.",
    )
    parser.add_argument(
        "--cur-file",
        type=str,
        default=None,
        help="Archivo (.json, .npy, .txt) con los scores del lote actual.",
    )
    parser.add_argument(
        "--mc-samples",
        type=int,
        default=20,
        help="Número de pasadas MC Dropout al calcular scores desde imágenes.",
    )
    parser.add_argument(
        "--p-value-threshold",
        type=float,
        default=0.05,
        help="Umbral de p-value para marcar drift_detected=True (por defecto 0.05).",
    )
    return parser.parse_args()


def main(args: argparse.Namespace) -> None:
    clean_category = (args.category or "bottle").strip().lower()

    if args.ref_file and args.cur_file:
        ref_scores = _load_scores_file(Path(args.ref_file))
        cur_scores = _load_scores_file(Path(args.cur_file))
        source_info = f"archivos ({args.ref_file} vs {args.cur_file})"
    elif args.ref_dir and args.cur_dir:
        ckpt_dir = Path(args.checkpoints_dir)
        ref_scores = _scores_from_images(
            category=clean_category,
            images_dir=Path(args.ref_dir),
            checkpoints_dir=ckpt_dir,
            mc_samples=args.mc_samples,
        )
        cur_scores = _scores_from_images(
            category=clean_category,
            images_dir=Path(args.cur_dir),
            checkpoints_dir=ckpt_dir,
            mc_samples=args.mc_samples,
        )
        source_info = f"imágenes ({args.ref_dir} vs {args.cur_dir})"
    else:
        rng = np.random.default_rng(42)
        ref_scores = rng.normal(loc=0.012, scale=0.003, size=80).tolist()
        cur_scores = rng.normal(loc=0.025, scale=0.006, size=40).tolist()
        source_info = "demo sintética"

    report = detect_score_drift(
        reference_scores=ref_scores,
        current_scores=cur_scores,
        p_value_threshold=args.p_value_threshold,
    )
    print(f"[{clean_category}] Fuente: {source_info}")
    print(json.dumps(report, indent=2))


if __name__ == "__main__":
    main(parse_args())