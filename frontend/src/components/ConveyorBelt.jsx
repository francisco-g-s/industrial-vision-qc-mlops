import React, { useEffect, useRef } from "react";

function statusStyles(status) {
  switch (status) {
    case "AUTO_DEFECT":
      return {
        badge: "bg-error/15 text-error border-error/25",
        score: "text-error font-bold",
        hover: "hover:border-error/45",
      };
    case "NEEDS_REVIEW":
      return {
        badge: "bg-amber-400/20 text-amber-300 border-amber-400/30",
        score: "text-amber-300 font-bold",
        hover: "hover:border-amber-400/50",
      };
    case "AUTO_OK":
      return {
        badge: "bg-tertiary/15 text-tertiary border-tertiary/25",
        score: "text-tertiary font-semibold",
        hover: "hover:border-tertiary/45",
      };
    case "QUEUED":
    case "PROCESSING":
      return {
        badge: "bg-primary/15 text-primary border-primary/30",
        score: "text-primary font-semibold",
        hover: "hover:border-primary/45",
      };
    default:
      return {
        badge: "bg-surface-container-highest text-on-surface-variant border-outline-subtle",
        score: "text-on-surface-variant",
        hover: "hover:border-primary/40",
      };
  }
}

export default function ConveyorBelt({
  items,
  selectedId,
  onSelectItem,
  onUploadFiles,
  onClear,
  isStreaming = false,
  intervalMs = 1000,
}) {
  const fileInputRef = useRef(null);
  const trackRef = useRef(null);

  // Mismo orden que la lista: la pieza más reciente va a la izquierda del todo
  // y las anteriores quedan hacia la derecha (con scroll horizontal para recorrer todas).
  const topId = items[0]?.id ?? null;
  const transitionMs = Math.max(150, Math.min(450, Math.round((Number(intervalMs) || 1000) * 0.25)));

  useEffect(() => {
    if (!trackRef.current) return;
    trackRef.current.scrollTo({ left: 0, behavior: "smooth" });
  }, [topId]);

  return (
    <section className="bg-surface-container border border-outline-subtle rounded-xl p-3.5 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
        <div className="flex items-center gap-2">
          <span
            className={`material-symbols-outlined text-primary text-[20px] ${
              isStreaming ? "animate-spin" : ""
            }`}
          >
            view_carousel
          </span>
          <span className="text-sm font-semibold text-white tracking-tight">
            Cinta transportadora
          </span>
          <span className="text-xs text-on-surface-variant font-mono">
            {items.length} piezas
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onUploadFiles && (
            <>
              <input
                ref={fileInputRef}
                id="belt-image-upload"
                name="belt_images"
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    onUploadFiles(e.target.files);
                    e.target.value = "";
                  }
                }}
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="flex items-center gap-1 px-2.5 py-0.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-outline-subtle text-xs font-mono text-on-surface-variant hover:text-white transition-colors cursor-pointer"
              >
                <span className="material-symbols-outlined text-[15px]">upload_file</span>
                <span>Cargar imágenes</span>
              </button>
            </>
          )}

          {onClear && (
            <button
              type="button"
              onClick={onClear}
              className="px-2.5 py-0.5 rounded-lg bg-surface-container-high hover:bg-surface-container-highest border border-outline-subtle text-xs font-mono text-on-surface-variant hover:text-white transition-colors cursor-pointer"
            >
              Limpiar cinta
            </button>
          )}
        </div>
      </div>

      {items.length === 0 ? (
        <div className="rounded-lg border border-outline-subtle bg-surface-container-low p-6 text-center text-xs font-mono text-on-surface-variant">
          Cinta vacía. Pulsa &ldquo;+ 1 Pieza&rdquo;, &ldquo;Cargar imágenes&rdquo; o &ldquo;Iniciar Cinta&rdquo;.
        </div>
      ) : (
        <div
          ref={trackRef}
          className="flex items-stretch gap-2.5 overflow-x-auto pb-2 scroll-smooth"
        >
          {items.map((item) => {
            const isSelected = String(item.id) === String(selectedId);
            const isInProgress =
              item.status === "QUEUED" || item.status === "PROCESSING";
            const st = statusStyles(item.status);

            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onSelectItem(item)}
                style={{ transitionDuration: `${transitionMs}ms` }}
                className={`w-44 sm:w-48 lg:w-[calc((100%-3.125rem)/6)] shrink-0 text-left rounded-lg p-2 transition-all ease-out flex flex-col gap-1.5 cursor-pointer ${
                  isSelected
                    ? "bg-surface-container-high border-2 border-primary ring-1 ring-primary/40 shadow-lg shadow-primary/10"
                    : `bg-surface-container-low hover:bg-surface-container-high border border-outline-subtle ${st.hover}`
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <div className="flex items-center gap-1 font-mono text-[11px] min-w-0">
                    <span className={isSelected ? "text-primary font-bold" : "text-white font-bold"}>
                      #{item.id}
                    </span>
                    <span className="text-on-surface-variant truncate text-[10px]">
                      {item.filename}
                    </span>
                  </div>
                  <span
                    className={`px-1 py-0.5 rounded text-[9px] font-mono font-bold border shrink-0 ${st.badge}`}
                  >
                    {item.status}
                  </span>
                </div>

                <div className="w-full h-28 rounded bg-surface-container-lowest overflow-hidden border border-outline-subtle/50 relative flex items-center justify-center">
                  {isInProgress && (
                    <div className="absolute inset-0 bg-primary/10 z-10 flex items-center justify-center pointer-events-none">
                      <span className="px-1.5 py-0.5 rounded bg-background/85 text-[9px] font-mono font-bold text-primary border border-primary/40">
                        INSPECCIONANDO
                      </span>
                    </div>
                  )}
                  <img
                    src={item.image_url}
                    alt={item.filename}
                    className="w-full h-full object-contain transition-transform duration-200"
                  />
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono pt-0.5">
                  <span className="text-on-surface-variant text-[10px]">
                    Score:{" "}
                    <span className={st.score}>
                      {item.anomaly_score != null ? Number(item.anomaly_score).toFixed(3) : "—"}
                    </span>
                  </span>
                  <span className="text-on-surface-variant text-[10px]">
                    σ:{" "}
                    {item.uncertainty != null ? Number(item.uncertainty).toFixed(3) : "—"}
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}