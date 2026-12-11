import React from "react";
import { CATEGORIES, SCENARIOS } from "../api/qcClient";

const PRODUCT_OPTIONS = CATEGORIES.filter((c) => c.available);

export default function TopBar({
  backendOnline,
  category,
  onCategoryChange,
  scenario,
  onScenarioChange,
  intervalMs,
  onIntervalChange,
  isStreaming,
  onToggleStream,
  onStepOne,
  onEvaluateDrift,
  isEvaluatingDrift,
}) {
  return (
    <header className="sticky top-0 z-50 w-full border-b border-outline-subtle bg-surface-container/95 backdrop-blur-md px-4 lg:px-6 py-2.5">
      <div className="max-w-[1920px] mx-auto flex flex-wrap items-center justify-between gap-y-2.5 gap-x-3">
        {/* Marca y estado */}
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg bg-surface-container-high border border-outline-subtle flex items-center justify-center">
            <span className="material-symbols-outlined text-primary text-[21px]">
              filter_center_focus
            </span>
          </div>
          <div className="flex flex-col">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-bold text-base tracking-tight text-white">
                Vision QC Studio
              </span>
              <span className="px-1.5 py-0.5 rounded text-[10px] font-mono font-semibold uppercase tracking-wider bg-surface-container-highest border border-outline-subtle text-primary">
                MVTec AD
              </span>
              <span
                className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[11px] font-mono font-medium border ${
                  backendOnline
                    ? "bg-tertiary/10 border-tertiary/25 text-tertiary"
                    : "bg-primary/10 border-primary/25 text-primary"
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    backendOnline ? "bg-tertiary animate-pulse" : "bg-primary"
                  }`}
                />
                <span>{backendOnline ? "API + Worker Activos" : "Modo Demo Interactivo"}</span>
              </span>
            </div>
            <span className="text-xs text-on-surface-variant">
              Detección de Anomalías · Incertidumbre MC Dropout · Monitorización Drift (KS)
            </span>
          </div>
        </div>

        {/* Controles principales */}
        <div className="flex flex-wrap items-center gap-2">
          {/* Selector de categoría (solo categorías disponibles + Línea Mixta) */}
          <label className="flex items-center bg-surface-container-high border border-outline-subtle rounded-lg px-2.5 py-1.5 gap-1.5">
            <span className="material-symbols-outlined text-primary text-[16px]">category</span>
            <span className="text-[10px] font-mono uppercase text-on-surface-variant tracking-wider">
              Producto:
            </span>
            <select
              value={category}
              onChange={(e) => onCategoryChange(e.target.value)}
              className="bg-transparent text-xs font-medium text-white focus:outline-none cursor-pointer"
            >
              {PRODUCT_OPTIONS.map((c) => (
                <option key={c.value} value={c.value} className="bg-surface-container-high text-white">
                  {c.label}
                </option>
              ))}
            </select>
          </label>

          {/* Selector de escenario de demo para reclutadores */}
          <label className="flex items-center bg-surface-container-high border border-outline-subtle rounded-lg px-2.5 py-1.5 gap-1.5">
            <span className="material-symbols-outlined text-secondary text-[16px]">tune</span>
            <span className="text-[10px] font-mono uppercase text-on-surface-variant tracking-wider">
              Escenario:
            </span>
            <select
              value={scenario}
              onChange={(e) => onScenarioChange(e.target.value)}
              className="bg-transparent text-xs font-medium text-secondary focus:outline-none cursor-pointer"
            >
              {SCENARIOS.map((s) => (
                <option key={s.value} value={s.value} className="bg-surface-container-high text-white">
                  {s.label}
                </option>
              ))}
            </select>
          </label>

          {/* + 1 Pieza */}
          <button
            type="button"
            onClick={onStepOne}
            className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-outline-subtle text-white text-xs font-mono font-medium transition-colors active:scale-95"
          >
            <span className="material-symbols-outlined text-[16px] text-primary">skip_next</span>
            <span>+ 1 Pieza</span>
          </button>

          {/* Ritmo (limitado a cadencias seguras para CPU/nube) */}
          <label className="flex items-center bg-surface-container-high border border-outline-subtle rounded-lg px-2 py-1.5 gap-1">
            <span className="material-symbols-outlined text-on-surface-variant text-[16px]">speed</span>
            <select
              value={intervalMs}
              onChange={(e) => onIntervalChange(Number(e.target.value))}
              className="bg-transparent text-xs font-mono text-on-surface-variant focus:outline-none cursor-pointer"
            >
              <option value={3000} className="bg-surface-container-high text-white">
                Ritmo: 3.0s
              </option>
              <option value={2500} className="bg-surface-container-high text-white">
                Ritmo: 2.5s
              </option>
              <option value={2000} className="bg-surface-container-high text-white">
                Ritmo: 2.0s
              </option>
            </select>
          </label>

          {/* Evaluar Drift KS */}
          <button
            type="button"
            onClick={onEvaluateDrift}
            disabled={isEvaluatingDrift}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest disabled:opacity-60 border border-outline-subtle text-primary text-xs font-mono font-medium transition-colors"
          >
            <span className="material-symbols-outlined text-[16px]">stacked_line_chart</span>
            <span>{isEvaluatingDrift ? "Evaluando..." : "Evaluar Drift (KS)"}</span>
          </button>

          {/* Iniciar / Pausar Cinta */}
          <button
            type="button"
            onClick={onToggleStream}
            className={`flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg font-mono text-xs font-semibold transition-all active:scale-95 ${
              isStreaming
                ? "bg-primary text-on-primary hover:bg-primary/90"
                : "bg-surface-container-high hover:bg-surface-container-highest border border-outline-subtle text-white"
            }`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isStreaming ? "pause" : "play_arrow"}
            </span>
            <span>{isStreaming ? "Cinta Activa" : "Iniciar Cinta"}</span>
          </button>
        </div>
      </div>
    </header>
  );
}