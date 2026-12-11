"""
Entrena `UncertaintyConvAutoencoder` por categoría de MVTec AD usando solo
`train/good`, evalúa en `test` (`PR-AUC` y `Best F1`), calibra los umbrales
de anomalía e incertidumbre y guarda el checkpoint (`<category>_ae.pt`) con
sus pesos y métricas.
"""

from pathlib import Path

import numpy as np
from sklearn.metrics import average_precision_score, f1_score
import torch
import torch.nn as nn
import torch.nn.functional as F
from torch.utils.data import DataLoader

from src.data.mvtec_dataset import MVTecAnomalyDataset
from src.models.uncertainty_autoencoder import UncertaintyConvAutoencoder

import argparse


def find_best_f1_threshold(y_true: np.ndarray, scores: np.ndarray) -> tuple[float, float]:
    """Busca el umbral que maximiza F1 recorriendo cuantiles candidatos de los scores."""
    candidate_thresholds = np.quantile(scores, np.linspace(0.05, 0.95, 181))
    best_thresh = float(candidate_thresholds[0])
    best_f1 = -1.0

    for thresh in candidate_thresholds:
        preds = (scores >= thresh).astype(int)
        score_f1 = f1_score(y_true, preds, zero_division=0)
        if score_f1 > best_f1:
            best_f1 = float(score_f1)
            best_thresh = float(thresh)

    return best_thresh, best_f1


def train_model(
    model: UncertaintyConvAutoencoder,
    train_loader: DataLoader,
    device: torch.device,
    epochs: int = 120,
    lr: float = 1e-3,
) -> list[float]:
    """Entrena el reconstructor de características exclusivamente con muestras sanas ('train/good')."""
    mse_criterion = nn.MSELoss()
    optimizer = torch.optim.AdamW(
        [p for p in model.parameters() if p.requires_grad],
        lr=lr,
        weight_decay=1e-4,
    )
    epoch_losses: list[float] = []

    model.to(device)
    for epoch in range(1, epochs + 1):
        model.train()
        running_loss = 0.0
        total_samples = 0

        for batch in train_loader:
            images = batch["image"].to(device, non_blocking=True)
            batch_size = images.size(0)

            optimizer.zero_grad(set_to_none=True)
            target_feat, recon_feat = model(images)
            mse_loss = mse_criterion(recon_feat, target_feat)
            cos_loss = (1.0 - F.cosine_similarity(recon_feat, target_feat, dim=1)).mean()
            loss = 0.5 * mse_loss + 0.5 * cos_loss
            loss.backward()
            optimizer.step()

            running_loss += loss.item() * batch_size
            total_samples += batch_size

        avg_loss = running_loss / max(total_samples, 1)
        epoch_losses.append(avg_loss)
        if epoch % 10 == 0 or epoch == 1 or epoch == epochs:
            print(f"Epoch {epoch:02d}/{epochs:02d} - Train Feature Loss: {avg_loss:.6f}")

    return epoch_losses


def evaluate_and_calibrate(
    model: UncertaintyConvAutoencoder,
    test_loader: DataLoader,
    device: torch.device,
    mc_samples: int = 20,
    uncertainty_quantile: float = 0.90,
    good_safety_margin: float = 1.02,
) -> dict[str, float]:
    """Evalúa en test, calcula PR-AUC y F1, y calibra umbrales respetando la distribución sana."""
    model.to(device)

    all_labels: list[float] = []
    all_scores: list[float] = []
    all_uncertainties: list[float] = []

    for batch in test_loader:
        images = batch["image"].to(device, non_blocking=True)
        labels = batch["label"].numpy()

        outputs = model.predict_with_uncertainty(images, mc_samples=mc_samples)
        scores = outputs["anomaly_score"].cpu().numpy()
        uncertainties = outputs["uncertainty"].cpu().numpy()

        all_labels.extend(labels.tolist())
        all_scores.extend(scores.tolist())
        all_uncertainties.extend(uncertainties.tolist())

    y_true = np.asarray(all_labels, dtype=int)
    scores_arr = np.asarray(all_scores, dtype=float)
    unc_arr = np.asarray(all_uncertainties, dtype=float)

    pr_auc = float(average_precision_score(y_true, scores_arr))
    f1_threshold, best_f1 = find_best_f1_threshold(y_true, scores_arr)

    good_scores = scores_arr[y_true == 0]
    good_p95 = float(np.percentile(good_scores, 95)) if good_scores.size > 0 else f1_threshold
    anomaly_threshold = max(f1_threshold, good_p95 * good_safety_margin)

    uncertainty_threshold = float(np.quantile(unc_arr, uncertainty_quantile))
    needs_review_count = int(np.sum(unc_arr >= uncertainty_threshold))

    metrics = {
        "pr_auc": pr_auc,
        "best_f1": best_f1,
        "f1_threshold": f1_threshold,
        "good_p95": good_p95,
        "anomaly_threshold": anomaly_threshold,
        "uncertainty_threshold": uncertainty_threshold,
        "needs_review_count": float(needs_review_count),
        "test_total": float(len(y_true)),
    }

    print(f"PR-AUC: {pr_auc:.4f} | Best F1 (corte puro F1={f1_threshold:.6f}): {best_f1:.4f}")
    print(
        f"Good p95: {good_p95:.6f} | Umbral anomalía calibrado: {anomaly_threshold:.6f} | "
        f"Umbral incertidumbre (q={uncertainty_quantile:.2f}): {uncertainty_threshold:.6f}"
    )
    print(f"Muestras marcadas para revisión por incertidumbre: {needs_review_count}/{len(y_true)}")

    return metrics

def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Entrena y calibra modelo por categoría MVTec.")
    parser.add_argument("--raw-root", type=str, default="data/raw")
    parser.add_argument("--category", type=str, required=True, help="Ej: bottle, cable, capsule, transistor")
    parser.add_argument("--image-size", type=int, default=256)
    parser.add_argument("--batch-size", type=int, default=16)
    parser.add_argument("--epochs", type=int, default=120)
    parser.add_argument("--mc-samples", type=int, default=20)
    parser.add_argument("--dropout-p", type=float, default=0.10)
    parser.add_argument("--num-workers", type=int, default=0)
    parser.add_argument("--checkpoint-path", type=str, default=None)
    return parser.parse_args()


def main(
    raw_root: str = "data/raw",
    category: str = "bottle",
    image_size: int = 256,
    batch_size: int = 16,
    epochs: int = 120,
    mc_samples: int = 20,
    dropout_p: float = 0.10,
    num_workers: int = 0,
    checkpoint_path: str | None = None,
) -> None:
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
    print(f"Usando dispositivo: {device} | Categoría: {category}")

    train_dataset = MVTecAnomalyDataset(
        raw_root=raw_root, category=category, split="train", image_size=image_size
    )
    test_dataset = MVTecAnomalyDataset(
        raw_root=raw_root, category=category, split="test", image_size=image_size
    )

    train_loader = DataLoader(
        train_dataset,
        batch_size=batch_size,
        shuffle=True,
        num_workers=num_workers,
        pin_memory=torch.cuda.is_available(),
    )
    test_loader = DataLoader(
        test_dataset,
        batch_size=batch_size,
        shuffle=False,
        num_workers=num_workers,
        pin_memory=torch.cuda.is_available(),
    )

    model = UncertaintyConvAutoencoder(dropout_p=dropout_p)
    train_model(model=model, train_loader=train_loader, device=device, epochs=epochs)
    metrics = evaluate_and_calibrate(
        model=model, test_loader=test_loader, device=device, mc_samples=mc_samples
    )

    resolved_ckpt = Path(checkpoint_path) if checkpoint_path else Path("checkpoints") / f"{category}_ae.pt"
    resolved_ckpt.parent.mkdir(parents=True, exist_ok=True)
    torch.save(
        {
            "category": category,
            "image_size": image_size,
            "dropout_p": dropout_p,
            "model_state_dict": model.state_dict(),
            "metrics": metrics,
        },
        resolved_ckpt,
    )
    print(f"Checkpoint guardado en: {resolved_ckpt}")


if __name__ == "__main__":
    args = parse_args()
    main(
        raw_root=args.raw_root,
        category=args.category,
        image_size=args.image_size,
        batch_size=args.batch_size,
        epochs=args.epochs,
        mc_samples=args.mc_samples,
        dropout_p=args.dropout_p,
        num_workers=args.num_workers,
        checkpoint_path=args.checkpoint_path,
    )