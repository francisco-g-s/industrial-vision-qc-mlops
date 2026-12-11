# Script para la generación de la carpeta de las imágenes de prueba.

from pathlib import Path
import shutil

IMAGE_EXTS = {".png", ".jpg", ".jpeg"}

MVTEC_AD_CATEGORIES = [
    # 10 categorías de objetos
    "bottle",
    "cable",
    "capsule",
    "hazelnut",
    "metal_nut",
    "pill",
    "screw",
    "toothbrush",
    "transistor",
    "zipper",
    # 5 categorías de texturas
    "carpet",
    "grid",
    "leather",
    "tile",
    "wood",
]

GOOD_COUNT = 6
DEFECT_COUNT = 6


def list_images(folder: Path) -> list[Path]:
    if not folder.exists():
        return []
    return sorted(
        p for p in folder.rglob("*") if p.is_file() and p.suffix.lower() in IMAGE_EXTS
    )


def copy_selection(files: list[Path], dest_dir: Path, limit: int, prefix: str) -> int:
    dest_dir.mkdir(parents=True, exist_ok=True)
    copied = 0
    for idx, src in enumerate(files[:limit], start=1):
        ext = src.suffix.lower()
        defect_tag = src.parent.name
        dst = dest_dir / f"{prefix}_{idx:02d}_{defect_tag}_{src.stem}{ext}"
        shutil.copy2(src, dst)
        copied += 1
    return copied


def build_data_test(
    source_root: Path = Path("data/raw"),
    target_root: Path = Path("data_test"),
    categories: list[str] = MVTEC_AD_CATEGORIES,
    good_count: int = GOOD_COUNT,
    defect_count: int = DEFECT_COUNT,
) -> None:
    if not source_root.exists():
        raise FileNotFoundError(f"No se encontró la carpeta origen: {source_root.resolve()}")

    for cat in categories:
        test_dir = source_root / cat / "test"
        good_dir = test_dir / "good"

        good_files = list_images(good_dir)

        defect_files: list[Path] = []
        if test_dir.exists():
            for sub in sorted(test_dir.iterdir()):
                if sub.is_dir() and sub.name.lower() != "good":
                    defect_files.extend(list_images(sub))

        cat_out = target_root / cat
        n_good = copy_selection(good_files, cat_out / "good", good_count, f"{cat}_good")
        n_defect = copy_selection(
            defect_files, cat_out / "defect", defect_count, f"{cat}_defect"
        )

        print(
            f"[{cat}] Copiadas {n_good} buenas (pedidas {good_count}) "
            f"y {n_defect} malas (pedidas {defect_count}) -> {cat_out}"
        )


if __name__ == "__main__":
    build_data_test()