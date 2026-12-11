import React from "react";

export default function KpiStrip({ metrics, activeCheckpoint, benchmark }) {
  const total = Math.max(metrics.total || 0, 1);
  const okPct = ((metrics.auto_ok / total) * 100).toFixed(1);
  const defectPct = ((metrics.auto_defect / total) * 100).toFixed(1);
  const reviewPct = ((metrics.needs_review / total) * 100).toFixed(1);

  return (
    <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3.5">
      {/* AUTO_OK */}
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 flex flex-col justify-between hover:border-tertiary/40 transition-colors">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
            AUTO_OK
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-tertiary/15 text-tertiary border border-tertiary/25">
            {okPct}%
          </span>
        </div>
        <div className="my-1.5 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold tracking-tight text-white">
            {Number(metrics.auto_ok || 0).toLocaleString()}
          </span>
          <span className="text-xs font-mono text-tertiary">Aprobadas</span>
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1 border-t border-outline-subtle/50">
          <span>Score bajo umbral · baja incert.</span>
          <span className="font-mono text-[11px] text-tertiary">OK</span>
        </div>
      </div>

      {/* AUTO_DEFECT */}
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 flex flex-col justify-between hover:border-error/40 transition-colors">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
            AUTO_DEFECT
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-error/15 text-error border border-error/25">
            {defectPct}%
          </span>
        </div>
        <div className="my-1.5 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold tracking-tight text-error">
            {Number(metrics.auto_defect || 0).toLocaleString()}
          </span>
          <span className="text-xs font-mono text-error/85">Anomalías</span>
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1 border-t border-outline-subtle/50">
          <span>Rechazo automático por score</span>
          <span className="font-mono text-[11px] text-error">DEFECT</span>
        </div>
      </div>

      {/* NEEDS_REVIEW */}
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 flex flex-col justify-between hover:border-amber-400/40 transition-colors">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
            NEEDS_REVIEW
          </span>
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[11px] font-mono font-medium bg-amber-400/15 text-amber-300 border border-amber-400/25">
            {reviewPct}% tasa
          </span>
        </div>
        <div className="my-1.5 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold tracking-tight text-amber-300">
            {Number(metrics.needs_review || 0).toLocaleString()}
          </span>
          <span className="text-xs font-mono text-amber-300/80">Revisión HITL</span>
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1 border-t border-outline-subtle/50">
          <span>Incertidumbre MC elevada</span>
          <span className="font-mono text-[11px] text-amber-300">REVIEW</span>
        </div>
      </div>

      {/* LATENCIA EN VIVO */}
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 flex flex-col justify-between hover:border-primary/40 transition-colors">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
            LATENCIA EN VIVO
          </span>
          <span className="text-xs font-mono text-primary font-medium">
            p95: {metrics.p95_ms ? `${metrics.p95_ms.toFixed(1)} ms` : "—"}
          </span>
        </div>
        <div className="my-1.5 flex items-baseline gap-2">
          <span className="font-mono text-3xl font-bold tracking-tight text-primary">
            {metrics.avg_latency_ms ? metrics.avg_latency_ms.toFixed(1) : "—"}
          </span>
          {metrics.avg_latency_ms ? (
            <span className="text-sm font-mono text-on-surface-variant">ms media</span>
          ) : null}
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1 border-t border-outline-subtle/50">
          <span>Pipeline actual ({metrics.total || 0} piezas)</span>
          <span className="inline-flex items-center gap-1 text-[11px] font-mono text-tertiary">
            <span className="w-1.5 h-1.5 rounded-full bg-tertiary" />
            Sync OK
          </span>
        </div>
      </div>

      {/* CHECKPOINT / BENCHMARK */}
      <div className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 flex flex-col justify-between hover:border-secondary/40 transition-colors">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-mono uppercase tracking-wider text-on-surface-variant">
            MODELO ACTIVO
          </span>
          <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-surface-container-high text-secondary border border-outline-subtle">
            AE + MC DROPOUT
          </span>
        </div>
        <div className="my-1.5">
          <div className="font-mono text-sm font-bold text-white truncate" title={activeCheckpoint}>
            {activeCheckpoint}
          </div>
          <div className="text-xs font-mono text-on-surface-variant mt-0.5">
            Ref: <span className="text-white">{benchmark.p50_ms} ms</span> ·{" "}
            <span className="text-tertiary">{benchmark.throughput} img/s</span>
          </div>
        </div>
        <div className="flex items-center justify-between text-xs text-on-surface-variant pt-1 border-t border-outline-subtle/50">
          <span>p95 ref: {benchmark.p95_ms} ms</span>
          <span className="font-mono text-[11px] text-secondary">VRAM {benchmark.vram_mb} MB</span>
        </div>
      </div>
    </section>
  );
}