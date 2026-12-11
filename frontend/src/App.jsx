import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import TopBar from "./components/TopBar";
import KpiStrip from "./components/KpiStrip";
import ConveyorBelt from "./components/ConveyorBelt";
import VisualInspector from "./components/VisualInspector";
import DriftMonitor from "./components/DriftMonitor";
import TelemetryLog from "./components/TelemetryLog";
import {
  AVAILABLE_CHECKPOINT_CATEGORIES,
  CATEGORIES,
  evaluateDriftApi,
  fetchDriftStatus,
  fetchInspections,
  fetchMetricsSummary,
  fetchSampleImageFile,
  pickRandomAvailableCategory,
  submitHumanReviewApi,
  uploadInspectionFile,
} from "./api/qcClient";

const BENCHMARK_DEFAULTS = {
  cable: { p50_ms: 25.7, p95_ms: 31.3, throughput: 37.6, vram_mb: 34.5 },
  capsule: { p50_ms: 24.1, p95_ms: 29.8, throughput: 39.2, vram_mb: 34.5 },
  bottle: { p50_ms: 24.8, p95_ms: 30.4, throughput: 38.0, vram_mb: 34.5 },
  transistor: { p50_ms: 26.2, p95_ms: 32.1, throughput: 36.4, vram_mb: 34.5 },
  hazelnut: { p50_ms: 25.0, p95_ms: 30.8, throughput: 37.5, vram_mb: 34.5 },
  metal_nut: { p50_ms: 25.2, p95_ms: 31.0, throughput: 37.2, vram_mb: 34.5 },
  pill: { p50_ms: 24.5, p95_ms: 30.1, throughput: 38.4, vram_mb: 34.5 },
  screw: { p50_ms: 25.4, p95_ms: 31.2, throughput: 37.0, vram_mb: 34.5 },
  toothbrush: { p50_ms: 24.9, p95_ms: 30.5, throughput: 37.8, vram_mb: 34.5 },
  zipper: { p50_ms: 25.1, p95_ms: 30.9, throughput: 37.4, vram_mb: 34.5 },
  carpet: { p50_ms: 24.3, p95_ms: 29.9, throughput: 38.8, vram_mb: 34.5 },
  grid: { p50_ms: 24.4, p95_ms: 30.0, throughput: 38.6, vram_mb: 34.5 },
  leather: { p50_ms: 24.2, p95_ms: 29.7, throughput: 39.0, vram_mb: 34.5 },
  tile: { p50_ms: 24.6, p95_ms: 30.2, throughput: 38.2, vram_mb: 34.5 },
  wood: { p50_ms: 24.5, p95_ms: 30.1, throughput: 38.5, vram_mb: 34.5 },
  mixed: { p50_ms: 25.7, p95_ms: 31.3, throughput: 37.6, vram_mb: 34.5 },
};

function computeLocalMetrics(items) {
  let auto_ok = 0;
  let auto_defect = 0;
  let needs_review = 0;
  const latencies = [];

  for (const it of items) {
    if (it.status === "AUTO_OK") auto_ok += 1;
    else if (it.status === "AUTO_DEFECT") auto_defect += 1;
    else if (it.status === "NEEDS_REVIEW") needs_review += 1;
    if (typeof it.latency_ms === "number" && !Number.isNaN(it.latency_ms)) {
      latencies.push(it.latency_ms);
    }
  }

  latencies.sort((a, b) => a - b);
  const avg_latency_ms =
    latencies.length > 0
      ? latencies.reduce((acc, v) => acc + v, 0) / latencies.length
      : null;
  const p95_ms =
    latencies.length > 0
      ? latencies[Math.min(latencies.length - 1, Math.floor(latencies.length * 0.95))]
      : null;

  return {
    total: items.length,
    auto_ok,
    auto_defect,
    needs_review,
    avg_latency_ms,
    p95_ms,
  };
}

function scenarioToSubfolder(scenario) {
  if (scenario === "healthy") return "good";
  if (scenario === "defect") return "defect";
  return "";
}

function withTimeout(promise, ms = 5000) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error("Request timeout")), ms)
    ),
  ]);
}

export default function App() {
  // "mixed" (Línea Mixta) seleccionada por defecto al entrar
  const [category, setCategory] = useState("mixed");
  const [scenario, setScenario] = useState("balanced");
  const [intervalMs, setIntervalMs] = useState(1000);
  const [isStreaming, setIsStreaming] = useState(false);

  const [backendOnline, setBackendOnline] = useState(false);
  const [items, setItems] = useState([]);
  const [selectedId, setSelectedId] = useState(null);
  const [apiMetrics, setApiMetrics] = useState(null);
  const [drift, setDrift] = useState(null);
  const [isEvaluatingDrift, setIsEvaluatingDrift] = useState(false);
  const [toast, setToast] = useState(null);

  const categoryRef = useRef(category);
  categoryRef.current = category;

  const scenarioRef = useRef(scenario);
  scenarioRef.current = scenario;

  const backendOnlineRef = useRef(backendOnline);
  backendOnlineRef.current = backendOnline;

  const selectedIdRef = useRef(selectedId);
  selectedIdRef.current = selectedId;

  const itemsRef = useRef(items);
  itemsRef.current = items;

  const minAllowedIdRef = useRef(null);
  const sampleIndexRef = useRef(0);
  const syncInFlightRef = useRef(false);
  const stepInFlightRef = useRef(false);

  const notify = useCallback((msg) => {
    setToast(msg);
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const filterAfterClear = useCallback((list) => {
    const cutoff = minAllowedIdRef.current;
    if (cutoff == null) return list;
    return list.filter((it) => typeof it.id === "number" && it.id > cutoff);
  }, []);

  const syncFromBackend = useCallback(
    async (cat = categoryRef.current) => {
      if (syncInFlightRef.current) return false;
      syncInFlightRef.current = true;
      const queryCategory = cat === "mixed" ? "all" : cat;

      try {
        const listRes = await withTimeout(
          fetchInspections({ category: queryCategory, limit: 40 }),
          10000
        );

        const remoteList = filterAfterClear(listRes.results || []);
        setBackendOnline(true);
        setItems(remoteList.slice(0, 40));

        if (remoteList.length > 0) {
          const currentSel = selectedIdRef.current;
          const stillExists = remoteList.some((it) => String(it.id) === String(currentSel));
          if (!currentSel || !stillExists) {
            setSelectedId(remoteList[0].id);
          }
        } else {
          setSelectedId(null);
        }

        fetchMetricsSummary(queryCategory)
          .then((m) => {
            if (m && minAllowedIdRef.current == null) setApiMetrics(m);
          })
          .catch(() => {});

        fetchDriftStatus(cat)
          .then((d) => {
            setDrift(d || null);
          })
          .catch(() => {});

        return true;
      } catch {
        setBackendOnline(false);
        return false;
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [filterAfterClear]
  );

  // Carga inicial y al cambiar de categoría desde la fuente de verdad (backend)
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const ok = await syncFromBackend(category);
      if (cancelled) return;
      if (!ok) {
        setItems([]);
        setSelectedId(null);
        setApiMetrics(null);
        setDrift(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [category, syncFromBackend]);

// Polling periódico solo cuando la cinta está activa o hay piezas pendientes
  useEffect(() => {
    if (!backendOnline) return;

    const hasPendingItems = items.some(
      (it) =>
        it.status === "PENDING" ||
        it.status === "PROCESSING" ||
        it.status === "QUEUED"
    );

    if (!isStreaming && !hasPendingItems) return;

    const pollMs = isStreaming ? 2000 : 3000;
    const timer = setInterval(() => {
      if (!stepInFlightRef.current) {
        syncFromBackend(categoryRef.current);
      }
    }, pollMs);

    return () => clearInterval(timer);
  }, [backendOnline, isStreaming, items, syncFromBackend]);

  const handleStepOne = useCallback(async () => {
    if (stepInFlightRef.current) return;
    stepInFlightRef.current = true;

    const selectedCat = categoryRef.current;
    const scen = scenarioRef.current;

    try {
      if (!backendOnlineRef.current) {
        notify("Backend no disponible: no se generan predicciones locales.");
        return;
      }

      if (AVAILABLE_CHECKPOINT_CATEGORIES.length === 0) {
        notify("No hay checkpoints configurados en AVAILABLE_CHECKPOINT_CATEGORIES.");
        return;
      }

      const idx = sampleIndexRef.current++;
      // Selección aleatoria entre todas las categorías disponibles en Línea Mixta
      const cat =
        selectedCat === "mixed"
          ? pickRandomAvailableCategory()
          : selectedCat;
      const subfolder = scenarioToSubfolder(scen);

      const file = await fetchSampleImageFile({
        category: cat,
        split: "test",
        subfolder,
      });
      const created = await uploadInspectionFile(file, cat, idx);

      if (minAllowedIdRef.current != null && created.id <= minAllowedIdRef.current) {
        minAllowedIdRef.current = created.id - 1;
      }

      setItems((prev) => [
        created,
        ...prev.filter((it) => it.id !== created.id).slice(0, 39),
      ]);
      setSelectedId(created.id);
      await syncFromBackend(selectedCat);
    } catch (err) {
      notify(err?.message || "Error al procesar la muestra en el backend.");
    } finally {
      stepInFlightRef.current = false;
    }
  }, [notify, syncFromBackend]);

  // Avance automático cuando "Iniciar Cinta" está activo
  useEffect(() => {
    if (!isStreaming) return;
    const delay = Math.max(400, Number(intervalMs) || 1000);
    const timer = setInterval(() => {
      handleStepOne();
    }, delay);
    return () => clearInterval(timer);
  }, [isStreaming, intervalMs, handleStepOne]);

  const handleUploadFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return;

      if (!backendOnlineRef.current) {
        notify("Backend no disponible: conecta el servicio para evaluar imágenes.");
        return;
      }

      const cat = categoryRef.current;
      let uploadedCount = 0;

      for (let i = 0; i < files.length; i += 1) {
        const file = files[i];
        try {
          const created = await uploadInspectionFile(file, cat, i);
          if (minAllowedIdRef.current != null && created.id <= minAllowedIdRef.current) {
            minAllowedIdRef.current = created.id - 1;
          }
          setItems((prev) => [
            created,
            ...prev.filter((it) => it.id !== created.id).slice(0, 39),
          ]);
          setSelectedId(created.id);
          uploadedCount += 1;
        } catch (err) {
          notify(err?.message || `Error al subir "${file.name}".`);
        }
      }

      if (uploadedCount > 0) {
        await syncFromBackend(cat);
        notify(
          uploadedCount === 1
            ? `Enviada "${files[0].name}" para inferencia real.`
            : `Enviadas ${uploadedCount} piezas para inferencia real.`
        );
      }
    },
    [notify, syncFromBackend]
  );

  const handleClearBelt = useCallback(() => {
    const maxId = Math.max(
      minAllowedIdRef.current ?? 0,
      ...itemsRef.current.map((it) => (typeof it.id === "number" ? it.id : 0))
    );
    minAllowedIdRef.current = maxId;
    setIsStreaming(false);
    setItems([]);
    setSelectedId(null);
    setApiMetrics(null);
    notify("Cinta limpiada. Solo se mostrarán las piezas nuevas reales.");
  }, [notify]);

  const handleEvaluateDrift = useCallback(async () => {
    if (!backendOnlineRef.current) {
      notify("Backend no disponible: no se puede evaluar drift.");
      return;
    }

    setIsEvaluatingDrift(true);
    const cat = categoryRef.current;
    try {
      const res = await withTimeout(evaluateDriftApi(cat, 40), 5000);
      if (res.skipped) {
        notify("Aún hay pocas muestras reales para evaluar drift en el backend.");
      } else {
        setDrift(res);
        notify(
          res.drift_detected
            ? `Drift detectado (p=${Number(res.p_value).toFixed(4)})`
            : `Sin drift significativo (p=${Number(res.p_value).toFixed(4)})`
        );
      }
    } catch (err) {
      notify(err?.message || "No se pudo evaluar el drift en el servidor.");
    } finally {
      setIsEvaluatingDrift(false);
    }
  }, [notify]);

  const handleReviewSubmit = useCallback(
    async (inspectionId, decision, note) => {
      if (!backendOnlineRef.current) {
        notify("Backend no disponible: no se puede guardar la revisión.");
        return;
      }

      try {
        const updated = await withTimeout(
          submitHumanReviewApi(inspectionId, decision, note),
          3000
        );
        setItems((prev) =>
          prev.map((it) => (it.id === inspectionId ? { ...it, ...updated } : it))
        );
        notify(`Revisión registrada para pieza #${inspectionId}.`);
      } catch (err) {
        notify(err?.message || "No se pudo registrar la revisión.");
      }
    },
    [notify]
  );

  const selectedItem = useMemo(
    () => items.find((i) => i.id === selectedId) || items[0] || null,
    [items, selectedId]
  );

  const metrics = useMemo(() => {
    const local = computeLocalMetrics(items);
    if (!apiMetrics || minAllowedIdRef.current != null) return local;
    return {
      total: apiMetrics.total ?? local.total,
      auto_ok: apiMetrics.auto_ok ?? local.auto_ok,
      auto_defect: apiMetrics.auto_defect ?? local.auto_defect,
      needs_review: apiMetrics.needs_review ?? local.needs_review,
      avg_latency_ms: apiMetrics.avg_latency_ms ?? local.avg_latency_ms,
      p95_ms: apiMetrics.p95_ms ?? local.p95_ms,
    };
  }, [apiMetrics, items]);

  const activeCheckpoint = useMemo(() => {
    if (selectedItem?.checkpoint_name) return selectedItem.checkpoint_name;
    const catMeta = CATEGORIES.find((c) => c.value === category);
    if (catMeta?.checkpoint) return catMeta.checkpoint;
    const fallbackCat = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
    return `${fallbackCat}_ae.pt`;
  }, [selectedItem, category]);

  const benchmark = BENCHMARK_DEFAULTS[category] || BENCHMARK_DEFAULTS.cable;

  return (
    <div className="min-h-screen flex flex-col bg-background text-on-surface">
      <TopBar
        backendOnline={backendOnline}
        category={category}
        onCategoryChange={(nextCat) => {
          minAllowedIdRef.current = null;
          setIsStreaming(false);
          setCategory(nextCat);
          setApiMetrics(null);
        }}
        scenario={scenario}
        onScenarioChange={setScenario}
        intervalMs={intervalMs}
        onIntervalChange={setIntervalMs}
        isStreaming={isStreaming}
        onToggleStream={() => setIsStreaming((v) => !v)}
        onStepOne={handleStepOne}
        onEvaluateDrift={handleEvaluateDrift}
        isEvaluatingDrift={isEvaluatingDrift}
      />

      <main className="flex-1 w-full max-w-[1920px] mx-auto px-4 lg:px-6 py-4 flex flex-col gap-4">
        <KpiStrip metrics={metrics} activeCheckpoint={activeCheckpoint} benchmark={benchmark} />

        <ConveyorBelt
          items={items}
          selectedId={selectedItem?.id}
          onSelectItem={(it) => setSelectedId(it.id)}
          onUploadFiles={handleUploadFiles}
          onClear={handleClearBelt}
          isStreaming={isStreaming}
          intervalMs={intervalMs}
        />

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          <div className="lg:col-span-7 flex flex-col gap-4">
            <VisualInspector item={selectedItem} onReviewSubmit={handleReviewSubmit} />
            <DriftMonitor drift={drift} onEvaluate={handleEvaluateDrift} />
          </div>

          <div className="lg:col-span-5 flex flex-col gap-4">
            <TelemetryLog
              items={items}
              selectedId={selectedItem?.id}
              onSelectItem={(it) => setSelectedId(it.id)}
            />
          </div>
        </div>
      </main>

      {toast && (
        <div className="fixed bottom-4 right-4 z-50 px-3.5 py-2 rounded-lg bg-surface-container-highest border border-primary/40 text-xs font-mono text-white shadow-lg">
          {toast}
        </div>
      )}
    </div>
  );
}