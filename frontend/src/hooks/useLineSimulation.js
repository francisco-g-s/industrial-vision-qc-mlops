import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_API_BASE,
  fetchSampleImageFile,
  resolveMediaUrl,
} from "../api/qcClient";

const DEFAULT_MIX_CATEGORIES = [
  "bottle",
  "cable",
  "capsule",
  "hazelnut",
  "metal_nut",
  "pill",
  "screw",
  "toothbrush",
  "transistor",
  "zipper",
  "carpet",
  "grid",
  "leather",
  "tile",
  "wood",
];

function getCsrfToken() {
  const match = document.cookie.match(/(?:^|;\s*)csrftoken=([^;]*)/);
  return match ? decodeURIComponent(match[1]) : "";
}

function scenarioToSubfolder(scenario) {
  if (scenario === "healthy") return "good";
  if (scenario === "defect") return "defect";
  return "";
}

export function useLineSimulation({
  category = "cable",
  scenario = "balanced",
  mixCategories = DEFAULT_MIX_CATEGORIES,
  intervalMs = 1500,
  queuedFiles = [],
  onCreated,
  onAfterSend,
  onError,
}) {
  const [isStreaming, setIsStreaming] = useState(false);
  const [sendingPiece, setSendingPiece] = useState(false);

  const frameCounterRef = useRef(1);
  const queueIndexRef = useRef(0);
  const sendingRef = useRef(false);

  const onCreatedRef = useRef(onCreated);
  const onAfterSendRef = useRef(onAfterSend);
  const onErrorRef = useRef(onError);
  const queuedFilesRef = useRef(queuedFiles);
  const mixCategoriesRef = useRef(mixCategories);

  useEffect(() => {
    onCreatedRef.current = onCreated;
  }, [onCreated]);

  useEffect(() => {
    onAfterSendRef.current = onAfterSend;
  }, [onAfterSend]);

  useEffect(() => {
    onErrorRef.current = onError;
  }, [onError]);

  useEffect(() => {
    queuedFilesRef.current = Array.isArray(queuedFiles) ? queuedFiles : [];
    queueIndexRef.current = 0;
  }, [queuedFiles]);

  useEffect(() => {
    mixCategoriesRef.current =
      Array.isArray(mixCategories) && mixCategories.length > 0
        ? mixCategories
        : DEFAULT_MIX_CATEGORIES;
  }, [mixCategories]);

  const sendSinglePiece = useCallback(
    async (explicitFile = null, { stopOnError = false } = {}) => {
      if (sendingRef.current) return null;
      sendingRef.current = true;
      setSendingPiece(true);

      try {
        const frameNumber = frameCounterRef.current++;
        const pool = mixCategoriesRef.current;
        const resolvedCategory =
          category === "all" || category === "mixed"
            ? pool[(frameNumber - 1) % pool.length] || "cable"
            : category;

        let fileToUpload = explicitFile;
        const currentQueue = queuedFilesRef.current;

        if (!fileToUpload) {
          if (currentQueue.length > 0) {
            fileToUpload = currentQueue[queueIndexRef.current % currentQueue.length];
            queueIndexRef.current += 1;
          } else {
            const subfolder = scenarioToSubfolder(scenario);
            fileToUpload = await fetchSampleImageFile({
              category: resolvedCategory,
              split: "test",
              subfolder,
            });
          }
        }

        const formData = new FormData();
        formData.append("image", fileToUpload, fileToUpload.name);
        formData.append("category", resolvedCategory);
        formData.append("source_name", fileToUpload.name);
        formData.append("source_frame", String(frameNumber));

        const csrfToken = getCsrfToken();
        const res = await fetch(`${DEFAULT_API_BASE}/inspections/`, {
          method: "POST",
          headers: csrfToken ? { "X-CSRFToken": csrfToken } : undefined,
          body: formData,
        });

        if (!res.ok) {
          const errText = await res.text();
          throw new Error(`Error al crear inspección (HTTP ${res.status}): ${errText}`);
        }

        const rawCreated = await res.json();
        const created = {
          ...rawCreated,
          image_url: resolveMediaUrl(rawCreated.image_url || rawCreated.image),
          heatmap_url: resolveMediaUrl(rawCreated.heatmap_url || rawCreated.heatmap),
        };

        if (onCreatedRef.current) onCreatedRef.current(created);
        if (onAfterSendRef.current) await onAfterSendRef.current();
        return created;
      } catch (err) {
        if (stopOnError) {
          setIsStreaming(false);
        }
        if (onErrorRef.current) onErrorRef.current(err);
        return null;
      } finally {
        sendingRef.current = false;
        setSendingPiece(false);
      }
    },
    [category, scenario]
  );

  useEffect(() => {
    if (!isStreaming) return;

    sendSinglePiece(null, { stopOnError: false });
    const delay = Math.max(400, Number(intervalMs) || 1500);
    const timer = setInterval(() => {
      sendSinglePiece(null, { stopOnError: false });
    }, delay);

    return () => clearInterval(timer);
  }, [isStreaming, intervalMs, sendSinglePiece]);

  return {
    isStreaming,
    setIsStreaming,
    sendingPiece,
    sendSinglePiece,
  };
}