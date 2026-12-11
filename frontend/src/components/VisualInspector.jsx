import React, { useState } from "react";

export default function VisualInspector({ item, onReviewSubmit }) {
  const [mode, setMode] = useState("heatmap"); // 'original' | 'heatmap'
  const [opacity, setOpacity] = useState(75);
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);

  if (!item) {
    return (
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-6 text-center text-xs font-mono text-on-surface-variant">
        Selecciona una pieza en la cinta o en el registro para inspeccionarla.
      </div>
    );
  }

  const isDefect = item.status === "AUTO_DEFECT";
  const isReview = item.status === "NEEDS_REVIEW";
  const showOverlay = mode === "heatmap" && opacity > 0;
  const scoreVal = item.anomaly_score != null ? Number(item.anomaly_score).toFixed(3) : "—";
  const uncVal = item.uncertainty != null ? Number(item.uncertainty).toFixed(3) : "—";
  const latVal = item.latency_ms != null ? `${Number(item.latency_ms).toFixed(1)} ms` : "—";
  const canReview = isReview || isDefect;

  const badgeClass = isDefect
    ? "bg-error/20 border-error/40 text-error"
    : isReview
    ? "bg-amber-400/20 border-amber-400/40 text-amber-300 animate-pulse"
    : "bg-tertiary/20 border-tertiary/40 text-tertiary";

  const handleDecision = async (decision) => {
    if (!onReviewSubmit || submitting) return;
    setSubmitting(true);
    try {
      await onReviewSubmit(item.id, decision, note);
      setNote("");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="bg-surface-container border border-outline-subtle rounded-xl p-4 shadow-sm flex flex-col gap-3.5">
      {/* Cabecera y selector de vista */}
      <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2 border-b border-outline-subtle/60">
        <div className="flex items-center gap-2.5">
          <span
            className={`w-2.5 h-2.5 rounded-full ${
              isDefect ? "bg-error" : isReview ? "bg-amber-400 animate-pulse" : "bg-tertiary"
            }`}
          />
          <div>
            <div className="flex items-center gap-2">
              <span className="font-bold text-white text-base tracking-tight">
                Inspector Visual · Pieza #{item.id}
              </span>
              <span className="text-xs font-mono text-on-surface-variant">{item.filename}</span>
            </div>
            <div className="text-[11px] font-mono text-on-surface-variant">
              Checkpoint: {item.checkpoint_name} · Categoría: {item.category} · Latencia: {latVal}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center bg-surface-container-high border border-outline-subtle p-0.5 rounded-lg">
            <button
              type="button"
              onClick={() => {
                setMode("original");
                setOpacity(0);
              }}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                mode === "original"
                  ? "bg-surface-container-highest text-primary border border-primary/25"
                  : "text-on-surface-variant hover:text-white"
              }`}
            >
              Original
            </button>
            <button
              type="button"
              onClick={() => {
                setMode("heatmap");
                if (opacity === 0) setOpacity(75);
              }}
              className={`px-2.5 py-1 rounded text-xs font-medium transition-colors cursor-pointer ${
                mode === "heatmap"
                  ? "bg-surface-container-highest text-primary border border-primary/25"
                  : "text-on-surface-variant hover:text-white"
              }`}
            >
              Mapa de Error
            </button>
          </div>

          <label
            htmlFor={`heatmap-opacity-${item.id}`}
            className="flex items-center gap-1.5 bg-surface-container-high border border-outline-subtle px-2.5 py-1 rounded-lg"
          >
            <span className="text-[11px] font-mono text-on-surface-variant">Opacidad:</span>
            <input
              id={`heatmap-opacity-${item.id}`}
              name="heatmap_opacity"
              type="range"
              min={0}
              max={100}
              value={opacity}
              onChange={(e) => {
                const val = Number(e.target.value);
                setOpacity(val);
                if (val > 0 && mode !== "heatmap") setMode("heatmap");
              }}
              className="w-20 accent-primary cursor-pointer"
            />
            <span className="text-[11px] font-mono text-primary w-8 text-right">{opacity}%</span>
          </label>
        </div>
      </div>

      {/* Viewport principal */}
      <div className="relative w-full h-80 sm:h-96 rounded-xl bg-surface-container-lowest overflow-hidden border border-outline-subtle flex items-center justify-center select-none">
        <img
          src={item.image_url}
          alt={item.filename}
          className="w-full h-full object-contain bg-surface-container-lowest"
        />

        {/* Mapa de calor real si existe, o mapa de reconstrucción sintético */}
        {showOverlay && (
          item.heatmap_url ? (
            <img
              src={item.heatmap_url}
              alt={`Mapa de calor ${item.filename}`}
              style={{ opacity: opacity / 100 }}
              className="absolute inset-0 w-full h-full object-contain pointer-events-none transition-opacity duration-200"
            />
          ) : (
            <div
              style={{ opacity: opacity / 100 }}
              className="absolute inset-0 w-full h-full pointer-events-none transition-opacity duration-200"
            >
              <svg className="w-full h-full" viewBox="0 0 1000 600" preserveAspectRatio="none">
                <defs>
                  <radialGradient id="reconHotspot" cx="54%" cy="50%" r="24%">
                    <stop
                      offset="0%"
                      stopColor={isDefect || isReview ? "#ff5449" : "#4cd7f6"}
                      stopOpacity={isDefect || isReview ? "0.85" : "0.35"}
                    />
                    <stop
                      offset="50%"
                      stopColor={isReview ? "#fbbf24" : "#4cd7f6"}
                      stopOpacity={isDefect || isReview ? "0.45" : "0.15"}
                    />
                    <stop offset="100%" stopColor="#0a0e17" stopOpacity="0" />
                  </radialGradient>
                </defs>
                <rect x="0" y="0" width="1000" height="600" fill="url(#reconHotspot)" />
              </svg>
            </div>
          )
        )}

        {/* Badge superior de decisión */}
        <div className="absolute top-3 left-3 right-3 flex flex-wrap items-center justify-between gap-2 pointer-events-none">
          <div className="bg-background/80 backdrop-blur-md px-2.5 py-1 rounded border border-outline-subtle font-mono text-[11px] text-on-surface-variant">
            SCORE: <span className="text-white font-semibold">{scoreVal}</span> · MC σ:{" "}
            <span className="text-primary font-semibold">{uncVal}</span>
          </div>
          <div
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border font-mono text-xs font-bold backdrop-blur-md ${badgeClass}`}
          >
            <span className="material-symbols-outlined text-[16px]">
              {isDefect ? "dangerous" : isReview ? "priority_high" : "check_circle"}
            </span>
            <span>
              {isReview ? `${item.status} (σ=${uncVal})` : item.status}
            </span>
          </div>
        </div>
      </div>

      {/* Matriz de telemetría de 4 celdas */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-surface-container-high border border-outline-subtle p-3 rounded-lg">
        <div className="flex flex-col">
          <span className="text-[11px] font-mono text-on-surface-variant uppercase">
            Anomaly Score
          </span>
          <span
            className={`font-mono text-xl font-bold mt-0.5 ${
              isDefect ? "text-error" : isReview ? "text-amber-300" : "text-tertiary"
            }`}
          >
            {scoreVal}
          </span>
          <span className="text-[10px] font-mono text-on-surface-variant mt-0.5">
            Error de reconstrucción
          </span>
        </div>

        <div className="flex flex-col">
          <span className="text-[11px] font-mono text-on-surface-variant uppercase">
            Incertidumbre MC (σ)
          </span>
          <span
            className={`font-mono text-xl font-bold mt-0.5 ${
              isReview ? "text-amber-300" : "text-primary"
            }`}
          >
            {uncVal}
          </span>
          <span className="text-[10px] font-mono text-on-surface-variant mt-0.5">
            Dispersión MC Dropout
          </span>
        </div>

        <div className="flex flex-col">
          <span className="text-[11px] font-mono text-on-surface-variant uppercase">
            Latencia Inferencia
          </span>
          <span className="font-mono text-xl font-bold text-primary mt-0.5">{latVal}</span>
          <span className="text-[10px] font-mono text-on-surface-variant mt-0.5">
            Tiempo de tarea
          </span>
        </div>

        <div className="flex flex-col">
          <span className="text-[11px] font-mono text-on-surface-variant uppercase">
            Revisión Humana
          </span>
          <span className="font-mono text-xl font-bold text-white mt-0.5">
            {item.review_status || "NONE"}
          </span>
          <span className="text-[10px] font-mono text-on-surface-variant truncate mt-0.5">
            {item.review_note || "Trazabilidad HITL"}
          </span>
        </div>
      </div>

      {/* Acción Human-in-the-Loop para NEEDS_REVIEW y AUTO_DEFECT */}
      {canReview && (
        <div
          className={`bg-surface-container-low border rounded-xl p-3.5 flex flex-col gap-2.5 ${
            isReview ? "border-amber-400/35" : "border-error/35"
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <div
              className={`flex items-center gap-1.5 ${
                isReview ? "text-amber-300" : "text-error"
              }`}
            >
              <span className="material-symbols-outlined text-[18px]">pan_tool</span>
              <span className="text-xs font-semibold text-white">
                Decisión de Operador · Pieza #{item.id}
              </span>
            </div>
            <span
              className={`text-[11px] font-mono ${
                isReview ? "text-amber-300" : "text-error"
              }`}
            >
              {item.status}
            </span>
          </div>

          <p className="text-xs text-on-surface-variant">
            {isReview
              ? `La incertidumbre epistémica (σ = ${uncVal}) supera el margen automático y requiere validación manual.`
              : `Pieza marcada como AUTO_DEFECT (score = ${scoreVal}). Valida si aceptas la pieza como OK o confirmas el rechazo por defecto.`}
          </p>

          <div className="flex flex-wrap items-center gap-2 pt-0.5">
            <label htmlFor={`review-note-${item.id}`} className="sr-only">
              Nota de revisión
            </label>
            <input
              id={`review-note-${item.id}`}
              name="review_notes"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Nota de revisión (opcional)..."
              className="flex-1 min-w-50 bg-surface-container-highest border border-outline-subtle px-3 py-1.5 rounded-lg text-xs font-mono text-white placeholder:text-on-surface-variant/60 focus:outline-none focus:border-primary"
            />
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDecision("APPROVE")}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-tertiary/40 text-tertiary text-xs font-mono font-semibold transition-colors active:scale-95 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">check_circle</span>
              <span>Aceptar (AUTO_OK)</span>
            </button>
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleDecision("CONFIRM_DEFECT")}
              className="flex items-center gap-1 px-3 py-1.5 rounded-lg bg-error text-surface-container-lowest hover:bg-error/90 text-xs font-mono font-bold transition-all active:scale-95 cursor-pointer"
            >
              <span className="material-symbols-outlined text-[16px]">cancel</span>
              <span>Rechazar / Defecto</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}