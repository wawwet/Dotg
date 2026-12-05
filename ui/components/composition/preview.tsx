import { useEffect, useRef, useState } from "react";
import { Button } from "../../modules/button";
import type { CompositionPreview as PreviewData } from "../../../src/composition/preview.js";
import type { mountComposition } from "./scene";

const source = "/amb/vendor/composition-view.mjs";
const previews = new Map<string, Promise<PreviewData>>();
function readPreview(id: string): Promise<PreviewData> {
  const pending = previews.get(id);
  if (pending) return pending;
  const request = fetch("/amb/api/library/assets/" + encodeURIComponent(id) + "/preview",
    { credentials: "same-origin" }).then(async response => {
    if (!response.ok) throw new Error("Composition unavailable");
    const data = await response.json();
    if (data.preview?.unitId !== id || !Array.isArray(data.preview.items)) throw new Error("Composition unavailable");
    return data.preview as PreviewData;
  }).finally(() => previews.delete(id));
  previews.set(id, request);
  return request;
}

export function CompositionPreview({ unitId, compact = false }: { unitId: string; compact?: boolean }) {
  const view = useRef<HTMLDivElement>(null);
  const scene = useRef<ReturnType<typeof mountComposition> | null>(null);
  const [title, setTitle] = useState("");
  const [status, setStatus] = useState<"pending" | "ready" | "failed">("pending");
  useEffect(() => {
    const host = view.current;
    if (!host) return;
    let live = true;
    let active = false;
    let generation = 0;
    const cleanup = () => { scene.current?.destroy(); scene.current = null; };
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting === active) return;
      active = entry.isIntersecting;
      const ticket = ++generation;
      if (!active) { cleanup(); return; }
      setStatus("pending");
      void Promise.all([readPreview(unitId), import(/* @vite-ignore */ source) as Promise<{ mountComposition: typeof mountComposition }>])
        .then(([preview, module]) => {
          if (!live || !active || ticket !== generation) return;
          scene.current = module.mountComposition(host, preview, compact);
          setTitle(preview.title);
          setStatus("ready");
        }, () => {
          if (live && active && ticket === generation) setStatus("failed");
        }).catch(() => { if (live && active && ticket === generation) setStatus("failed"); });
    });
    observer.observe(host);
    return () => { live = false; observer.disconnect(); cleanup(); };
  }, [compact, unitId]);
  return <div className="composition-preview" data-composition-unit={unitId} data-compact={compact || undefined} data-status={status}>
    <div ref={view} className="composition-scene" role="img" aria-label={title || "Composition"} />
    {status !== "ready" && <span className="composition-status">{status === "failed" ? "Composition unavailable" : "Loading composition…"}</span>}
    {!compact && status === "ready" && <div className="composition-controls" aria-label="Composition zoom">
      <Button type="button" variant="ghost" onClick={() => scene.current?.zoom(-.25)} aria-label="Zoom out">−</Button>
      <Button type="button" variant="ghost" onClick={() => scene.current?.zoom(0)}>Reset</Button>
      <Button type="button" variant="ghost" onClick={() => scene.current?.zoom(.25)} aria-label="Zoom in">+</Button>
    </div>}
  </div>;
}
