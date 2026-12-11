const BACKEND_ORIGIN =
  import.meta.env.VITE_API_ORIGIN ||
  (window.location.port === "8000"
    ? ""
    : `${window.location.protocol}//${window.location.hostname}:8000`);

export const DEFAULT_API_BASE =
  import.meta.env.VITE_API_BASE || `${BACKEND_ORIGIN}/api`;

// 8 categorías con checkpoint (.pt) entrenado y disponible
export const AVAILABLE_CHECKPOINT_CATEGORIES = [
  "bottle",
  "cable",
  "capsule",
  "hazelnut",
  "metal_nut",
  "pill",
  "tile",
  "wood",
];

export function pickRandomAvailableCategory() {
  const pool =
    AVAILABLE_CHECKPOINT_CATEGORIES.length > 0
      ? AVAILABLE_CHECKPOINT_CATEGORIES
      : ["cable"];
  const randomIdx = Math.floor(Math.random() * pool.length);
  return pool[randomIdx];
}

const RAW_CATEGORIES = [
  { value: "cable", label: "Cable", checkpoint: "cable_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "capsule", label: "Capsule", checkpoint: "capsule_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
  { value: "bottle", label: "Bottle", checkpoint: "bottle_ae.pt", threshold: 0.21, mcCutoff: 0.075 },
  { value: "transistor", label: "Transistor", checkpoint: "transistor_ae.pt", threshold: 0.23, mcCutoff: 0.085 },
  { value: "hazelnut", label: "Hazelnut", checkpoint: "hazelnut_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "metal_nut", label: "Metal Nut", checkpoint: "metal_nut_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "pill", label: "Pill", checkpoint: "pill_ae.pt", threshold: 0.21, mcCutoff: 0.08 },
  { value: "screw", label: "Screw", checkpoint: "screw_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "toothbrush", label: "Toothbrush", checkpoint: "toothbrush_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "zipper", label: "Zipper", checkpoint: "zipper_ae.pt", threshold: 0.22, mcCutoff: 0.08 },
  { value: "carpet", label: "Carpet", checkpoint: "carpet_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
  { value: "grid", label: "Grid", checkpoint: "grid_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
  { value: "leather", label: "Leather", checkpoint: "leather_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
  { value: "tile", label: "Tile", checkpoint: "tile_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
  { value: "wood", label: "Wood", checkpoint: "wood_ae.pt", threshold: 0.2, mcCutoff: 0.075 },
];

export const CATEGORIES = [
  ...RAW_CATEGORIES.map((cat) => ({
    ...cat,
    available: AVAILABLE_CHECKPOINT_CATEGORIES.includes(cat.value),
  })),
  {
    value: "mixed",
    label: "Línea Mixta",
    checkpoint: AVAILABLE_CHECKPOINT_CATEGORIES.map((c) => `${c}_ae.pt`).join(" + "),
    threshold: 0.22,
    mcCutoff: 0.08,
    available: AVAILABLE_CHECKPOINT_CATEGORIES.length > 0,
  },
];

export const SCENARIOS = [
  { value: "balanced", label: "Mix Industrial Equilibrado" },
  { value: "healthy", label: "Lote Sano (good)" },
  { value: "defect", label: "Defecto Claro" },
];

function getCookie(name) {
  const value = `; ${document.cookie}`;
  const parts = value.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(";").shift();
  return "";
}

export function resolveMediaUrl(url) {
  if (!url) return null;
  if (
    url.startsWith("http://") ||
    url.startsWith("https://") ||
    url.startsWith("data:") ||
    url.startsWith("blob:")
  ) {
    return url;
  }
  const mediaBase = DEFAULT_API_BASE.replace(/\/api\/?$/, "") || BACKEND_ORIGIN;
  return `${mediaBase}${url.startsWith("/") ? "" : "/"}${url}`;
}

export function normalizeInspection(raw, fallbackCategory = "cable") {
  const status = raw.status || "QUEUED";
  const resolvedCat = raw.category || fallbackCategory;

  return {
    id: raw.id,
    filename: raw.filename || raw.source_name || raw.image_name || `pieza_${raw.id}.png`,
    category: resolvedCat,
    status,
    anomaly_score:
      typeof raw.anomaly_score === "number" ? raw.anomaly_score : raw.anomaly_score ?? null,
    uncertainty:
      typeof raw.uncertainty === "number" ? raw.uncertainty : raw.uncertainty ?? null,
    latency_ms:
      typeof raw.latency_ms === "number" ? raw.latency_ms : raw.latency_ms ?? null,
    checkpoint_name: raw.checkpoint_name || `${resolvedCat}_ae.pt`,
    error_message: raw.error_message || "",
    review_status:
      raw.review_decision ||
      raw.review_status ||
      (status === "NEEDS_REVIEW" ? "PENDING" : "NONE"),
    review_note: raw.review_notes || raw.review_note || "",
    image_url: resolveMediaUrl(raw.image_url || raw.image),
    heatmap_url: resolveMediaUrl(raw.heatmap_url || raw.heatmap),
    created_at: raw.created_at || "",
  };
}

export async function fetchInspections({ category = "all", status = "", limit = 40 } = {}) {
  const params = new URLSearchParams({ limit: String(limit) });
  if (category && category !== "all" && category !== "mixed") {
    params.set("category", category);
  }
  if (status) {
    params.set("status", status);
  }
  const res = await fetch(`${DEFAULT_API_BASE}/inspections/?${params.toString()}`);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  const rawList = Array.isArray(data) ? data : data.results || data.items || [];
  const defaultFallback = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
  const results = rawList.map((item) =>
    normalizeInspection(
      item,
      category === "all" || category === "mixed" ? defaultFallback : category
    )
  );
  return {
    count: data.count ?? results.length,
    results,
  };
}

export async function clearInspectionsApi(category = "all") {
  const params = new URLSearchParams();
  if (category && category !== "all" && category !== "mixed") {
    params.set("category", category);
  }
  const qs = params.toString();
  const res = await fetch(`${DEFAULT_API_BASE}/inspections/${qs ? `?${qs}` : ""}`, {
    method: "DELETE",
    headers: {
      "X-CSRFToken": getCookie("csrftoken"),
    },
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function fetchMetricsSummary(category = "all") {
  const params = new URLSearchParams();
  const normalized = category === "mixed" ? "all" : category;
  if (normalized) {
    params.set("category", normalized);
  }
  const query = params.toString();
  const res = await fetch(
    `${DEFAULT_API_BASE}/metrics/summary/${query ? `?${query}` : ""}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return {
    total: data.counts?.total ?? data.total,
    auto_ok: data.counts?.auto_ok ?? data.auto_ok,
    auto_defect: data.counts?.auto_defect ?? data.auto_defect,
    needs_review: data.counts?.needs_review ?? data.needs_review,
    avg_latency_ms: data.latency_ms?.avg ?? data.avg_latency_ms,
    p95_ms: data.latency_ms?.last ?? data.reference_benchmark?.p95_ms ?? data.p95_ms,
  };
}

export async function fetchDriftStatus(category = "cable") {
  const fallbackCat = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
  const cat = category === "mixed" || category === "all" ? fallbackCat : category;
  const res = await fetch(
    `${DEFAULT_API_BASE}/drift/status/?category=${encodeURIComponent(cat)}`
  );
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = await res.json();
  return data.latest || null;
}

export async function evaluateDriftApi(category = "cable", windowSize = 40) {
  const fallbackCat = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
  const cat = category === "mixed" || category === "all" ? fallbackCat : category;
  const res = await fetch(`${DEFAULT_API_BASE}/drift/evaluate/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": getCookie("csrftoken"),
    },
    body: JSON.stringify({ category: cat, window_size: windowSize }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function submitHumanReviewApi(inspectionId, decision, note = "") {
  const mappedDecision =
    decision === "APPROVE" || decision === "APPROVED_OK" ? "APPROVED_OK" : "CONFIRMED_DEFECT";
  const res = await fetch(`${DEFAULT_API_BASE}/inspections/${inspectionId}/review/`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-CSRFToken": getCookie("csrftoken"),
    },
    body: JSON.stringify({
      review_decision: mappedDecision,
      review_notes: note,
    }),
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return res.json();
}

export async function uploadInspectionFile(file, category = "cable", sourceFrame = null) {
  const fallbackCat = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
  const resolvedCategory = category === "mixed" ? fallbackCat : category;
  const formData = new FormData();
  formData.append("image", file, file.name);
  formData.append("category", resolvedCategory);
  formData.append("source_name", file.name);
  if (sourceFrame !== null && sourceFrame !== undefined) {
    formData.append("source_frame", String(sourceFrame));
  }

  const res = await fetch(`${DEFAULT_API_BASE}/inspections/`, {
    method: "POST",
    headers: {
      "X-CSRFToken": getCookie("csrftoken"),
    },
    body: formData,
  });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const created = await res.json();
  return normalizeInspection(created, resolvedCategory);
}

export async function fetchSampleImageFile({
  category = "cable",
  split = "test",
  subfolder = "",
  index = null,
}) {
  const fallbackCat = AVAILABLE_CHECKPOINT_CATEGORIES[0] || "cable";
  const cat = category === "mixed" ? fallbackCat : category;
  const params = new URLSearchParams({
    category: cat,
    split,
    random: "1",
  });
  if (subfolder) params.set("subfolder", subfolder);
  if (index !== null && index !== undefined) params.set("index", String(index));

  const res = await fetch(`${DEFAULT_API_BASE}/sample-image/?${params.toString()}`);
  const contentType = res.headers.get("content-type") || "";
  if (!res.ok || !contentType.startsWith("image/")) {
    throw new Error(`Muestra no disponible (HTTP ${res.status})`);
  }
  const blob = await res.blob();
  if (!blob || blob.size === 0) {
    throw new Error("Imagen de muestra vacía");
  }
  const ext = contentType.includes("jpeg") || contentType.includes("jpg") ? "jpg" : "png";
  const suffix = `${Date.now()}_${Math.floor(Math.random() * 1000)}`;
  const prefix = subfolder ? `${cat}_${subfolder}` : cat;
  return new File([blob], `${prefix}_${suffix}.${ext}`, {
    type: blob.type || contentType,
  });
}