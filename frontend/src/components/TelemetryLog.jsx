import React, { useMemo, useState } from "react";

function badgeStyle(status) {
  if (status === "AUTO_DEFECT") {
    return "bg-error/15 text-error border-error/25";
  }
  if (status === "NEEDS_REVIEW") {
    return "bg-amber-400/20 text-amber-300 border-amber-400/30";
  }
  if (status === "AUTO_OK") {
    return "bg-tertiary/15 text-tertiary border-tertiary/25";
  }
  return "bg-surface-container-highest text-on-surface-variant border-outline-subtle";
}

export default function TelemetryLog({ items, selectedId, onSelectItem }) {
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusFilter !== "ALL" && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        String(item.id).includes(q) ||
        item.filename.toLowerCase().includes(q) ||
        item.status.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q)
      );
    });
  }, [items, statusFilter, search]);

  return (
    <section className="bg-surface-container border border-outline-subtle rounded-xl p-4 shadow-sm flex flex-col gap-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-2 border-b border-outline-subtle/60">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-bold text-white text-base tracking-tight">Registro de Línea</span>
            <span className="w-2 h-2 rounded-full bg-tertiary animate-pulse" />
          </div>
          <div className="text-[11px] font-mono text-on-surface-variant">
            Historial de inspecciones y trazabilidad MC Dropout
          </div>
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value)}
          className="bg-surface-container-high border border-outline-subtle text-xs font-mono text-white px-2.5 py-1.5 rounded-lg focus:outline-none cursor-pointer"
        >
          <option value="ALL">Todos ({items.length})</option>
          <option value="AUTO_OK">AUTO_OK</option>
          <option value="AUTO_DEFECT">AUTO_DEFECT</option>
          <option value="NEEDS_REVIEW">NEEDS_REVIEW</option>
        </select>
      </div>

      <div className="relative">
        <input
            id="telemetry-log-search"
            name="telemetry_search"
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por ID, pieza, categoría o estado..."
            className="..."
            />
        <span className="material-symbols-outlined absolute left-2.5 top-2 text-on-surface-variant text-[16px]">
          search
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-outline-subtle bg-surface-container-lowest max-h-145 overflow-y-auto">
        <table className="w-full text-left font-mono text-xs">
          <thead className="sticky top-0 bg-surface-container-high text-on-surface-variant uppercase tracking-wider text-[10px] border-b border-outline-subtle z-10">
            <tr>
              <th className="py-2 px-3">ID</th>
              <th className="py-2 px-3">Pieza</th>
              <th className="py-2 px-3">Estado</th>
              <th className="py-2 px-3 text-right">Score</th>
              <th className="py-2 px-3 text-right">Incert. (σ)</th>
              <th className="py-2 px-3 text-right">Latencia</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-outline-subtle/50 text-[11px]">
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={6} className="py-6 text-center text-on-surface-variant">
                  Sin registros que coincidan con el filtro.
                </td>
              </tr>
            ) : (
              filtered.map((item) => {
                const isSelected = item.id === selectedId;
                return (
                  <tr
                    key={item.id}
                    onClick={() => onSelectItem(item)}
                    className={`cursor-pointer transition-colors ${
                      isSelected
                        ? "bg-surface-container-high border-l-2 border-primary"
                        : "hover:bg-surface-container-high/60"
                    }`}
                  >
                    <td className="py-2 px-3 font-bold text-white">#{item.id}</td>
                    <td className="py-2 px-3 text-on-surface-variant font-sans truncate max-w-35">
                      {item.filename}
                    </td>
                    <td className="py-2 px-3">
                      <span
                        className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${badgeStyle(
                          item.status
                        )}`}
                      >
                        {item.status}
                      </span>
                    </td>
                    <td className="py-2 px-3 text-right text-white font-semibold">
                      {item.anomaly_score != null ? item.anomaly_score.toFixed(3) : "—"}
                    </td>
                    <td className="py-2 px-3 text-right text-on-surface-variant">
                      {item.uncertainty != null ? item.uncertainty.toFixed(3) : "—"}
                    </td>
                    <td className="py-2 px-3 text-right text-on-surface-variant">
                      {item.latency_ms != null ? `${item.latency_ms.toFixed(1)} ms` : "—"}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <div className="flex items-center justify-between text-[11px] font-mono text-on-surface-variant pt-1 px-1">
        <span>Mostrando {filtered.length} de {items.length} piezas</span>
        <span>Clic en fila para inspeccionar</span>
      </div>
    </section>
  );
}