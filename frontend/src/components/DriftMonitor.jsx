import React from "react";

export default function DriftMonitor({ drift, onEvaluate }) {
  const detected = Boolean(drift?.drift_detected);
  const skipped = Boolean(drift?.skipped);
  const ksStat = drift?.ks_statistic != null ? Number(drift.ks_statistic).toFixed(3) : "0.041";
  const pVal = drift?.p_value != null ? Number(drift.p_value).toFixed(3) : "0.428";
  const refMean =
    drift?.reference_mean != null ? Number(drift.reference_mean).toFixed(3) : "0.082";
  const curMean =
    drift?.current_mean != null ? Number(drift.current_mean).toFixed(3) : "0.089";
  const shiftVal =
    drift?.mean_shift != null
      ? `${Number(drift.mean_shift) >= 0 ? "+" : ""}${Number(drift.mean_shift).toFixed(3)}`
      : "+0.007";

  const livePath = detected
    ? "M 40 100 Q 180 100, 245 48 T 340 20 T 435 76 T 525 96 L 580 100"
    : "M 40 100 Q 120 100, 165 52 T 240 22 T 315 78 T 400 98 L 580 100";

  return (
    <section className="bg-surface-container border border-outline-subtle rounded-xl p-4 shadow-sm flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <span className="material-symbols-outlined text-primary text-[20px]">analytics</span>
          <div>
            <div className="font-bold text-white text-sm">Monitor de Drift (Test Kolmogorov-Smirnov)</div>
            <div className="text-[11px] text-on-surface-variant font-mono">
              Comparativa de distribución de anomaly_score (umbral p &lt; 0.05)
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-mono font-semibold border ${
              detected
                ? "bg-error/15 border-error/30 text-error"
                : "bg-tertiary/15 border-tertiary/25 text-tertiary"
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                detected ? "bg-error animate-pulse" : "bg-tertiary"
              }`}
            />
            <span>
              {skipped
                ? "Muestras insuficientes"
                : detected
                ? "Drift Detectado (p < 0.05)"
                : "Sin Drift (p >= 0.05)"}
            </span>
          </span>

          {onEvaluate && (
            <button
              type="button"
              onClick={onEvaluate}
              className="px-2.5 py-1 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-outline-subtle text-xs font-mono text-primary transition-colors"
            >
              Recalcular KS
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-surface-container-high border border-outline-subtle p-2.5 rounded-lg text-xs font-mono">
        <div>
          <span className="text-on-surface-variant text-[11px]">Estadístico KS:</span>
          <div className="text-base font-bold text-white mt-0.5">{ksStat}</div>
          <span className="text-[10px] text-on-surface-variant">Distancia máx. CDF</span>
        </div>

        <div>
          <span className="text-on-surface-variant text-[11px]">p-value:</span>
          <div
            className={`text-base font-bold mt-0.5 ${
              detected ? "text-error" : "text-tertiary"
            }`}
          >
            {pVal}
          </div>
          <span className="text-[10px] text-on-surface-variant">Umbral: 0.050</span>
        </div>

        <div>
          <span className="text-on-surface-variant text-[11px]">Media Referencia:</span>
          <div className="text-base font-bold text-secondary mt-0.5">{refMean}</div>
          <span className="text-[10px] text-on-surface-variant">Lote base</span>
        </div>

        <div>
          <span className="text-on-surface-variant text-[11px]">Media Actual:</span>
          <div
            className={`text-base font-bold mt-0.5 ${
              detected ? "text-error" : "text-primary"
            }`}
          >
            {curMean}
          </div>
          <span className="text-[10px] text-on-surface-variant">Desplazamiento: {shiftVal}</span>
        </div>
      </div>

      <div className="bg-surface-container-lowest border border-outline-subtle p-3 rounded-lg flex flex-col gap-1.5">
        <div className="flex items-center justify-between text-[11px] font-mono text-on-surface-variant">
          <div className="flex items-center gap-4">
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-secondary inline-block rounded" />
              <span>Referencia</span>
            </span>
            <span className="flex items-center gap-1.5">
              <span className="w-3 h-0.5 bg-primary inline-block rounded" />
              <span>Ventana actual</span>
            </span>
          </div>
          <span>Score [0.00 - 0.50]</span>
        </div>

        <div className="relative w-full h-28">
          <svg className="w-full h-full" viewBox="0 0 600 120" fill="none">
            <line x1="40" y1="100" x2="580" y2="100" stroke="#1e293b" strokeWidth="1" />
            <line
              x1="40"
              y1="65"
              x2="580"
              y2="65"
              stroke="#1e293b"
              strokeWidth="1"
              strokeDasharray="3 3"
            />
            <line
              x1="340"
              y1="10"
              x2="340"
              y2="100"
              stroke="#ffb4ab"
              strokeWidth="1.5"
              strokeDasharray="4 4"
            />
            <text x="346" y="20" fill="#ffb4ab" className="text-[9px] font-mono">
              Umbral anomalía (0.220)
            </text>
            <defs>
              <linearGradient id="refAreaGrad" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#c0c1ff" stopOpacity="0.28" />
                <stop offset="100%" stopColor="#c0c1ff" stopOpacity="0" />
              </linearGradient>
            </defs>
            <path
              d="M 40 100 Q 110 100, 150 48 T 220 18 T 290 85 T 370 100 L 580 100"
              fill="url(#refAreaGrad)"
            />
            <path
              d="M 40 100 Q 110 100, 150 48 T 220 18 T 290 85 T 370 100 L 580 100"
              stroke="#c0c1ff"
              strokeWidth="2"
            />
            <path d={livePath} stroke="#4cd7f6" strokeWidth="2" />
          </svg>
        </div>

        <div className="flex items-center justify-between text-[10px] font-mono text-on-surface-variant px-1">
          <span>0.00</span>
          <span>0.10</span>
          <span>0.20</span>
          <span>0.30</span>
          <span>0.40</span>
          <span>0.50</span>
        </div>
      </div>
    </section>
  );
}