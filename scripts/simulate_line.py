"""
Simula una cinta transportadora enviando imágenes `.png` por `POST` al endpoint
de inspección cada cierto intervalo (`--interval`), cada `N` fotogramas
(`--trigger-every`) o de forma aleatoria (`--shuffle`), leyendo y codificando
cada fotograma con OpenCV.
"""

import argparse
from pathlib import Path
import random
import time
from typing import Any

import cv2
import requests


def collect_images(images_dir: Path, shuffle: bool = False) -> list[Path]:
    """Recoge las imágenes .png desde la carpeta de prueba."""
    if not images_dir.exists():
        raise FileNotFoundError(f"No existe el directorio de imágenes: {images_dir}")
    images = sorted(images_dir.rglob("*.png"))
    if not images:
        raise FileNotFoundError(f"No se encontraron imágenes .png en {images_dir}")
    if shuffle:
        random.shuffle(images)
    return images


def send_frame(
    session: requests.Session,
    endpoint_url: str,
    image_path: Path,
    category: str,
    frame_idx: int,
    timeout: float,
) -> dict[str, Any] | None:
    """Codifica el fotograma como PNG con OpenCV y lo envía por POST a la API."""
    frame = cv2.imread(str(image_path))
    if frame is None:
        print(f"[AVISO] No se pudo leer el fotograma con OpenCV: {image_path}")
        return None

    ok, encoded = cv2.imencode(".png", frame)
    if not ok:
        print(f"[AVISO] Error al codificar PNG: {image_path}")
        return None

    files = {
        "image": (image_path.name, encoded.tobytes(), "image/png"),
    }
    data = {
        "category": category.strip().lower(),
        "source_frame": str(frame_idx),
        "source_name": image_path.name,
    }

    try:
        response = session.post(endpoint_url, files=files, data=data, timeout=timeout)
        response.raise_for_status()
        return response.json() if response.content else {"status": response.status_code}
    except requests.RequestException as exc:
        print(f"[ERROR] Fallo al enviar {image_path.name} (frame={frame_idx}): {exc}")
        return None


def simulate_conveyor(
    endpoint_url: str,
    category: str,
    images_dir: Path | None = None,
    raw_root: Path = Path("data/raw"),
    interval_sec: float = 1.0,
    trigger_every_frames: int = 1,
    max_items: int = 0,
    timeout: float = 10.0,
    shuffle: bool = False,
) -> None:
    """Simula el avance de una cinta y dispara inspecciones cada N fotogramas."""
    clean_category = (category or "bottle").strip().lower()
    resolved_dir = images_dir if images_dir is not None else raw_root / clean_category / "test"
    images = collect_images(resolved_dir, shuffle=shuffle)
    if trigger_every_frames < 1:
        raise ValueError("trigger_every_frames debe ser mayor o igual que 1.")

    print(
        f"Iniciando simulación de cinta -> categoría={clean_category} | endpoint={endpoint_url} | "
        f"imágenes={len(images)} ({resolved_dir}) | intervalo={interval_sec}s | "
        f"trigger_cada={trigger_every_frames} frame(s)"
    )

    sent_count = 0
    frame_idx = 0
    img_idx = 0

    with requests.Session() as session:
        try:
            while True:
                frame_idx += 1
                is_trigger = (frame_idx % trigger_every_frames) == 0

                if is_trigger:
                    current_image = (
                        random.choice(images) if shuffle else images[img_idx % len(images)]
                    )
                    img_idx += 1
                    sent_count += 1

                    result = send_frame(
                        session=session,
                        endpoint_url=endpoint_url,
                        image_path=current_image,
                        category=clean_category,
                        frame_idx=frame_idx,
                        timeout=timeout,
                    )
                    status_info = (
                        result.get("status", "QUEUED")
                        if isinstance(result, dict)
                        else "ERROR"
                    )
                    print(
                        f"[TRIGGER #{sent_count:03d}] cat={clean_category} | frame={frame_idx} | "
                        f"pieza={current_image.name} | respuesta={status_info}"
                    )

                    if max_items > 0 and sent_count >= max_items:
                        print(f"Límite alcanzado ({max_items} envíos). Finalizando simulación.")
                        break

                time.sleep(max(interval_sec, 0.0))
        except KeyboardInterrupt:
            print(f"\nSimulación detenida por el usuario. Total enviadas: {sent_count}.")


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Simula una cinta transportadora enviando fotogramas a la API de inspección."
    )
    parser.add_argument(
        "--endpoint",
        default="http://127.0.0.1:8000/api/inspections/",
        help="URL del endpoint POST de inspección en Django.",
    )
    parser.add_argument(
        "--category",
        default="bottle",
        help="Categoría de producto en MVTec (ej: bottle, cable, capsule, transistor).",
    )
    parser.add_argument(
        "--raw-root",
        type=Path,
        default=Path("data/raw"),
        help="Directorio raíz del dataset si no se especifica --images-dir.",
    )
    parser.add_argument(
        "--images-dir",
        type=Path,
        default=None,
        help="Carpeta con imágenes de prueba (por defecto usa <raw-root>/<category>/test).",
    )
    parser.add_argument(
        "--interval",
        type=float,
        default=1.0,
        help="Pausa en segundos entre ciclos de cinta.",
    )
    parser.add_argument(
        "--trigger-every",
        type=int,
        default=1,
        help="Dispara una inspección cada N fotogramas simulados.",
    )
    parser.add_argument(
        "--max-items",
        type=int,
        default=0,
        help="Número máximo de piezas a enviar (0 = continuo hasta Ctrl+C).",
    )
    parser.add_argument(
        "--timeout",
        type=float,
        default=10.0,
        help="Tiempo máximo de espera por petición HTTP en segundos.",
    )
    parser.add_argument(
        "--shuffle",
        action="store_true",
        help="Muestrea imágenes de forma aleatoria para simular una cinta impredecible.",
    )
    return parser.parse_args()


if __name__ == "__main__":
    args = parse_args()
    simulate_conveyor(
        endpoint_url=args.endpoint,
        category=args.category,
        images_dir=args.images_dir,
        raw_root=args.raw_root,
        interval_sec=args.interval,
        trigger_every_frames=args.trigger_every,
        max_items=args.max_items,
        timeout=args.timeout,
        shuffle=args.shuffle,
    )