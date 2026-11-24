import { describe, expect, it } from "vitest";
import { FRAMER_SERVICE_CAPABILITIES, validateFramerRequest } from "../src/tools/framer/index.js";

const still = { width: 1920, height: 1080, contentKind: "2d" };
const timeline = { ...still, contentKind: "3d", timeline: { durationSeconds: 8, fps: 24 } };
const source = { runtime: "three", format: "html", entry: { assetId: "source:1", revision: "r1" },
  dependencies: [{ assetId: "texture:1", revision: "r2" }] };
const target = { frameUnitId: "unit:1", sourceRevision: "r1" };

describe("Framer creative capability contract", () => {
  it("declares authoring separately from execution and storage", () => {
    expect(FRAMER_SERVICE_CAPABILITIES.authoring).toEqual(["draw", "paint", "compose", "model", "animate", "effects"]);
    expect(FRAMER_SERVICE_CAPABILITIES.execution).toBe("codraw");
    expect(FRAMER_SERVICE_CAPABILITIES.storage).toBe("existing-library-and-synapse");
    expect(Object.isFrozen(FRAMER_SERVICE_CAPABILITIES.operations)).toBe(true);
    expect(FRAMER_SERVICE_CAPABILITIES).not.toHaveProperty("available");
  });
  it("accepts static and temporal compositions without a Board", () => {
    expect(() => validateFramerRequest({ operation: "create", title: "Drawing", composition: still })).not.toThrow();
    expect(() => validateFramerRequest({ operation: "create", title: "Film", composition: timeline, source })).not.toThrow();
    expect(() => validateFramerRequest({ operation: "create", title: "Sketch", composition: still, source: { ...source, runtime: "p5" } })).not.toThrow();
  });
  it("rejects invalid dimensions, timelines and placement fields", () => {
    for (const composition of [
      { ...still, width: 0 }, { ...still, height: 1.5 }, { ...still, width: Infinity },
      { ...still, contentKind: "motion" }, { ...still, x: 0 },
      { ...timeline, timeline: { durationSeconds: 8, fps: 0 } },
      { ...timeline, timeline: { durationSeconds: 0.001, fps: 24 } },
    ]) expect(() => validateFramerRequest({ operation: "create", title: "Bad", composition })).toThrow();
  });
  it("requires existing artifact references rather than inline code or mutable paths", () => {
    for (const invalid of [
      { ...source, entry: { path: "scene.html" } },
      { ...source, entry: { assetId: "source:1" } },
      { ...source, dependencies: [{ assetId: "texture:1" }] },
      { ...source, runtime: "unknown" }, { ...source, code: "alert(1)" },
    ]) expect(() => validateFramerRequest({ operation: "create", title: "Bad", composition: still, source: invalid })).toThrow();
  });
  it("requires an existing frame and optimistic revision for an edit", () => {
    expect(() => validateFramerRequest({ operation: "edit", frameUnitId: target.frameUnitId, expectedRevision: 2, source })).not.toThrow();
    expect(() => validateFramerRequest({ operation: "edit", frameUnitId: target.frameUnitId, source })).toThrow();
    expect(() => validateFramerRequest({ operation: "edit", frameUnitId: target.frameUnitId, expectedRevision: -1, source })).toThrow();
    expect(() => validateFramerRequest({ operation: "edit", frameUnitId: target.frameUnitId, expectedRevision: 2 })).toThrow();
  });
  it("separates inspection, live preview, rendering and export", () => {
    for (const request of [
      { operation: "inspect", frameUnitId: target.frameUnitId },
      { operation: "preview", ...target, mode: "interactive", timeSeconds: 0 },
      { operation: "preview", ...target, mode: "still", timeSeconds: 2 },
      { operation: "render", ...target, mode: "sequence" },
      { operation: "render", ...target, mode: "still", timeSeconds: 3 },
      { operation: "export", ...target, format: "mp4", rendered: { assetId: "render:1", revision: "r2" } },
    ]) expect(() => validateFramerRequest(request)).not.toThrow();
    for (const request of [
      { operation: "play", ...target },
      { operation: "render", frameUnitId: target.frameUnitId, mode: "still" },
      { operation: "preview", ...target, mode: "still", timeSeconds: -1 },
      { operation: "render", ...target, mode: "sequence", timeSeconds: 2 },
      { operation: "export", ...target, format: "mp4", timeSeconds: 2 },
      { operation: "export", ...target, format: "unknown" },
    ]) expect(() => validateFramerRequest(request)).toThrow();
  });
});
