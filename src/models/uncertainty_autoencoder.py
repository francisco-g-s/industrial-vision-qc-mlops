"""
Autoencoder convolucional sobre mapas de características multiescala extraídos
con un `ResNet18` congelado (`384` canales en `32x32`), con `Dropout2d` para
estimar incertidumbre mediante MC Dropout (`predict_with_uncertainty`),
calculando `anomaly_score` promedio, dispersión (`uncertainty`) y mapa de error.
"""

import torch
import torch.nn as nn
import torch.nn.functional as F
from torchvision.models import ResNet18_Weights, resnet18


class UncertaintyConvAutoencoder(nn.Module):
    """
    Autoencoder convolucional entrenable sobre mapas de características multiescala
    con estimación de incertidumbre vía MC Dropout.
    """

    def __init__(self, dropout_p: float = 0.10, top_k_ratio: float = 0.05) -> None:
        super().__init__()
        self.top_k_ratio = float(top_k_ratio)

        # Extractor visual congelado (no se entrena; aporta representación geométrica/textural)
        backbone = resnet18(weights=ResNet18_Weights.DEFAULT)
        self.stem = nn.Sequential(
            backbone.conv1,
            backbone.bn1,
            backbone.relu,
            backbone.maxpool,
        )
        self.layer1 = backbone.layer1  # [B, 64, 64, 64]
        self.layer2 = backbone.layer2  # [B, 128, 32, 32]
        self.layer3 = backbone.layer3  # [B, 256, 16, 16]

        for p in self.parameters():
            p.requires_grad = False

        # Autoencoder entrenable sobre features concatenadas (128 + 256 = 384 canales a 32x32)
        in_channels = 384
        self.encoder = nn.Sequential(
            nn.Conv2d(in_channels, 192, kernel_size=3, stride=1, padding=1),
            nn.BatchNorm2d(192),
            nn.SiLU(),
            nn.Dropout2d(p=dropout_p),
            nn.Conv2d(192, 96, kernel_size=3, stride=2, padding=1),  # 16x16
            nn.BatchNorm2d(96),
            nn.SiLU(),
            nn.Dropout2d(p=dropout_p),
            nn.Conv2d(96, 48, kernel_size=3, stride=1, padding=1),   # Cuello de botella
            nn.BatchNorm2d(48),
            nn.SiLU(),
        )

        self.decoder = nn.Sequential(
            nn.ConvTranspose2d(48, 96, kernel_size=4, stride=2, padding=1),  # 32x32
            nn.BatchNorm2d(96),
            nn.SiLU(),
            nn.Dropout2d(p=dropout_p * 0.5),
            nn.Conv2d(96, 192, kernel_size=3, stride=1, padding=1),
            nn.BatchNorm2d(192),
            nn.SiLU(),
            nn.Conv2d(192, in_channels, kernel_size=3, stride=1, padding=1),
        )

    def train(self, mode: bool = True):
        """Mantiene el backbone siempre en eval() mientras entrena encoder/decoder."""
        super().train(mode)
        self.stem.eval()
        self.layer1.eval()
        self.layer2.eval()
        self.layer3.eval()
        return self

    @torch.no_grad()
    def extract_features(self, x: torch.Tensor) -> torch.Tensor:
        """Extrae y alinea features multiescala normalizadas por canal -> [B, 384, 32, 32]."""
        h = self.stem(x)
        h = self.layer1(h)
        f2 = self.layer2(h)  # [B, 128, 32, 32]
        f3 = self.layer3(f2)  # [B, 256, 16, 16]
        f3_up = F.interpolate(f3, size=f2.shape[-2:], mode="bilinear", align_corners=False)

        f2_norm = F.normalize(f2, p=2, dim=1)
        f3_norm = F.normalize(f3_up, p=2, dim=1)
        return torch.cat([f2_norm, f3_norm], dim=1)

    def forward(self, x: torch.Tensor) -> tuple[torch.Tensor, torch.Tensor]:
        """Devuelve (features_objetivo, features_reconstruidas)."""
        target_feat = self.extract_features(x)
        latent = self.encoder(target_feat)
        recon_feat = self.decoder(latent)
        return target_feat, recon_feat

    def _feature_anomaly_map(
        self,
        target_feat: torch.Tensor,
        recon_feat: torch.Tensor,
        out_size: tuple[int, int],
    ) -> torch.Tensor:
        """Calcula mapa espacial de error coseno + L2 reescalado al tamaño de imagen [B, 1, H, W]."""
        cos_err = 1.0 - F.cosine_similarity(target_feat, recon_feat, dim=1)  # [B, 32, 32]
        l2_err = ((target_feat - recon_feat) ** 2).mean(dim=1)               # [B, 32, 32]
        spatial_err = (0.7 * cos_err + 0.3 * l2_err).unsqueeze(1)            # [B, 1, 32, 32]
        return F.interpolate(spatial_err, size=out_size, mode="bilinear", align_corners=False)

    def _spatial_anomaly_score(self, anomaly_map: torch.Tensor) -> torch.Tensor:
        """Toma el promedio del top-k% más anómalo del mapa espacial [B]."""
        flat = anomaly_map.flatten(start_dim=1)
        k = max(1, int(flat.shape[1] * self.top_k_ratio))
        top_vals, _ = torch.topk(flat, k=k, dim=1, largest=True, sorted=False)
        return top_vals.mean(dim=1)

    @staticmethod
    def _enable_mc_dropout(module: nn.Module) -> None:
        if isinstance(module, nn.Dropout2d):
            module.train()

    @torch.no_grad()
    def predict_with_uncertainty(
        self,
        x: torch.Tensor,
        mc_samples: int = 20,
    ) -> dict[str, torch.Tensor]:
        """
        Ejecuta mc_samples pasadas estocásticas sobre el reconstructor de features.
        Mantiene el mismo contrato de salida para AnomalyPredictor y el dashboard.
        """
        was_training = self.training
        self.eval()
        self.apply(self._enable_mc_dropout)

        target_feat = self.extract_features(x)
        scores_per_pass: list[torch.Tensor] = []
        maps_per_pass: list[torch.Tensor] = []

        for _ in range(mc_samples):
            latent = self.encoder(target_feat)
            recon_feat = self.decoder(latent)
            amap = self._feature_anomaly_map(target_feat, recon_feat, out_size=(x.shape[2], x.shape[3]))
            scores_per_pass.append(self._spatial_anomaly_score(amap))
            maps_per_pass.append(amap)

        stacked_scores = torch.stack(scores_per_pass, dim=0)  # [T, B]
        stacked_maps = torch.stack(maps_per_pass, dim=0)      # [T, B, 1, H, W]

        anomaly_score = stacked_scores.mean(dim=0)
        uncertainty = stacked_scores.std(dim=0, unbiased=False)
        mean_map = stacked_maps.mean(dim=0)

        # Pseudo-reconstrucción compatible con |x - recon| en predictor.py para el heatmap
        pseudo_recon = x - mean_map.expand_as(x)

        if was_training:
            self.train()

        return {
            "anomaly_score": anomaly_score,
            "uncertainty": uncertainty,
            "reconstruction": pseudo_recon,
        }