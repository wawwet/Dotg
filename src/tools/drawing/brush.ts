/**
 * First real frame drawing tool: a bounded, editable freehand brush.
 * Content coordinates are intrinsic 2D frame pixels, NEVER Board coordinates.
 * This file is browser-safe: Canvas2D rendering is optional and has no DOM
 * dependency until a host actually supplies a drawing context.
 */
import type { FrameTool } from "../../workspace/frames.js";

export const brush: FrameTool = Object.freeze({
  id: "draw.brush",
  version: 1,
  runtime: "canvas2d",
  capabilities: Object.freeze(["draw.stroke"]),
  accepts: Object.freeze(["2d"]),
  category: "write",
  inputSchema: Object.freeze({
    type: "object",
    additionalProperties: false,
    required: ["expectedRevision", "points", "color", "size"],
    properties: {
      expectedRevision: { type: "integer", minimum: 0 },
      points: { type: "array", minItems: 1, maxItems: 128, items: {
        type: "array", minItems: 2, maxItems: 2,
        items: { type: "number" },
      } },
      color: { type: "string", pattern: "^#[0-9a-fA-F]{6}$" },
      size: { type: "number", exclusiveMinimum: 0, maximum: 256 },
      opacity: { type: "number", minimum: 0, maximum: 1 },
    },
  }),
});

/** Flat pairs are compact JSON, so one stroke doesn't create a separate Unit. */
export interface BrushStroke {
  readonly points: readonly number[];
  readonly color: string;
  readonly size: number;
  readonly opacity: number;
}
export interface BrushInput {
  readonly expectedRevision: number;
  readonly points: readonly (readonly [number, number])[];
  readonly color: string;
  readonly size: number;
  readonly opacity?: number;
}
export interface BrushDrawing {
  readonly version: 1;
  readonly strokes: readonly BrushStroke[];
}

const MAX_POINTS = 128;
const MAX_STROKES = 48;
const COLOR = /^#[0-9a-fA-F]{6}$/;
const isRecord = (x: unknown): x is Record<string, unknown> =>
  !!x && typeof x === "object" && !Array.isArray(x) &&
  (Object.getPrototypeOf(x) === Object.prototype || Object.getPrototypeOf(x) === null);
const positive = (x: unknown, max: number): x is number =>
  typeof x === "number" && Number.isFinite(x) && x > 0 && x <= max;

export function frameSize(properties: Readonly<Record<string, unknown>>):
  { width: number; height: number } | undefined {
  if (positive(properties.width, 16384) && positive(properties.height, 16384))
    return { width: properties.width, height: properties.height };
}

/** Copy/validate all inputs, including array elements. No unknown metadata is trusted. */
export function brushInput(input: unknown, width: number, height: number): BrushInput {
  if (!isRecord(input) ||
      Object.keys(input).some(key => !["expectedRevision", "points", "color", "size", "opacity"].includes(key)) ||
      !Number.isSafeInteger(input.expectedRevision) || (input.expectedRevision as number) < 0 ||
      !Array.isArray(input.points) || input.points.length < 1 || input.points.length > MAX_POINTS ||
      typeof input.color !== "string" || !COLOR.test(input.color) ||
      !positive(input.size, 256) ||
      (input.opacity !== undefined &&
        (typeof input.opacity !== "number" || !Number.isFinite(input.opacity) ||
         input.opacity < 0 || input.opacity > 1)))
    throw new Error("Brush: invalid stroke input");
  if (!positive(width, 16384) || !positive(height, 16384))
    throw new Error("Brush: invalid frame dimensions");
  const points: Array<readonly [number, number]> = [];
  for (const point of input.points) {
    if (!Array.isArray(point) || point.length !== 2 ||
        typeof point[0] !== "number" || typeof point[1] !== "number" ||
        !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
        point[0] < 0 || point[0] > width || point[1] < 0 || point[1] > height)
      throw new Error("Brush: invalid point");
    points.push(Object.freeze([point[0], point[1]] as const));
  }
  return Object.freeze({
    expectedRevision: input.expectedRevision as number,
    points: Object.freeze(points),
    color: input.color as string, size: input.size as number,
    ...(input.opacity === undefined ? {} : { opacity: input.opacity as number }),
  });
}

export function strokeFrom(input: BrushInput): BrushStroke {
  return Object.freeze({
    points: Object.freeze(input.points.flatMap(p => [p[0], p[1]])),
    color: input.color, size: input.size, opacity: input.opacity ?? 1,
  });
}

/**
 * Brush geometry for any host surface (document, arbitrary HTML element,
 * image overlay, or Board). The host owns coordinates and persistence.
 * Unlike frame-bound brushInput(), there is no intrinsic 16k frame boundary.
 */
export function surfaceStroke(input: Omit<BrushInput, "expectedRevision">): BrushStroke {
  if (!input || !Array.isArray(input.points) ||
      input.points.length < 1 || input.points.length > MAX_POINTS ||
      typeof input.color !== "string" || !COLOR.test(input.color) ||
      !positive(input.size, 256) ||
      (input.opacity !== undefined &&
        (typeof input.opacity !== "number" || !Number.isFinite(input.opacity) ||
         input.opacity < 0 || input.opacity > 1)))
    throw new Error("Brush: invalid surface stroke");
  const points: Array<readonly [number, number]> = [];
  for (const point of input.points) {
    if (!Array.isArray(point) || point.length !== 2 ||
        typeof point[0] !== "number" || typeof point[1] !== "number" ||
        !Number.isFinite(point[0]) || !Number.isFinite(point[1]) ||
        Math.abs(point[0]) > 10_000_000 || Math.abs(point[1]) > 10_000_000)
      throw new Error("Brush: invalid surface point");
    points.push(Object.freeze([point[0], point[1]] as const));
  }
  return strokeFrom({ expectedRevision: 0, points, color: input.color,
    size: input.size, opacity: input.opacity });
}

/** Stored strokes are validated before being reused or painted. */
export function readStrokes(properties: Readonly<Record<string, unknown>>):
  readonly BrushStroke[] {
  const drawing = properties.drawing;
  if (drawing === undefined) return Object.freeze([]);
  if (!isRecord(drawing) || drawing.version !== 1 || !Array.isArray(drawing.strokes) ||
      drawing.strokes.length > MAX_STROKES)
    throw new Error("Brush: invalid drawing content");
  const size = frameSize(properties);
  if (!size) throw new Error("Brush: invalid frame dimensions");
  const out: BrushStroke[] = [];
  for (const value of drawing.strokes) {
    if (!isRecord(value) || !Array.isArray(value.points) ||
        value.points.length < 2 || value.points.length > MAX_POINTS * 2 ||
        value.points.length % 2 !== 0 ||
        typeof value.color !== "string" || !COLOR.test(value.color) ||
        !positive(value.size, 256) ||
        typeof value.opacity !== "number" || !Number.isFinite(value.opacity) ||
        value.opacity < 0 || value.opacity > 1)
      throw new Error("Brush: invalid saved stroke");
    const points: number[] = [];
    for (let i = 0; i < value.points.length; i += 2) {
      const x = value.points[i], y = value.points[i + 1];
      if (typeof x !== "number" || typeof y !== "number" ||
          !Number.isFinite(x) || !Number.isFinite(y) ||
          x < 0 || x > size.width || y < 0 || y > size.height)
        throw new Error("Brush: invalid saved point");
      points.push(x, y);
    }
    out.push(Object.freeze({
      points: Object.freeze(points),
      color: value.color, size: value.size, opacity: value.opacity,
    }));
  }
  return Object.freeze(out);
}

export function appendStroke(properties: Readonly<Record<string, unknown>>,
  stroke: BrushStroke): BrushDrawing {
  const previous = readStrokes(properties);
  if (previous.length >= MAX_STROKES) throw new Error("Brush: drawing stroke limit reached");
  return Object.freeze({ version: 1,
    strokes: Object.freeze([...previous, stroke]) });
}

/** Structural Canvas2D contract, compatible with CanvasRenderingContext2D. */
export interface BrushCanvas {
  strokeStyle: string | CanvasGradient | CanvasPattern;
  fillStyle: string | CanvasGradient | CanvasPattern;
  globalAlpha: number;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  save(): void;
  restore(): void;
  beginPath(): void;
  moveTo(x: number, y: number): void;
  lineTo(x: number, y: number): void;
  arc(x: number, y: number, radius: number, start: number, end: number): void;
  stroke(): void;
  fill(): void;
}

/** Draw directly to an owner-provided Canvas2D context; never mutate Board. */
export function paintStrokes(ctx: BrushCanvas, strokes: readonly BrushStroke[]): void {
  for (const stroke of strokes) {
    ctx.save();
    try {
      ctx.globalAlpha = stroke.opacity;
      ctx.lineWidth = stroke.size;
      ctx.lineCap = "round";
      ctx.lineJoin = "round";
      ctx.strokeStyle = stroke.color;
      ctx.fillStyle = stroke.color;
      ctx.beginPath();
      if (stroke.points.length === 2) {
        ctx.arc(stroke.points[0]!, stroke.points[1]!, stroke.size / 2, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.moveTo(stroke.points[0]!, stroke.points[1]!);
        for (let i = 2; i < stroke.points.length; i += 2)
          ctx.lineTo(stroke.points[i]!, stroke.points[i + 1]!);
        ctx.stroke();
      }
    } finally { ctx.restore(); }
  }
}
