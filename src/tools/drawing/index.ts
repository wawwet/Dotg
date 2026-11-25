/**
 * FrameToolSource adapter for Dotg's existing Library and Synapse owners.
 * This is not a registry, renderer or persistence layer. The one tool's
 * drawing data remains inside the canonical Meta-backed Library asset.
 */
import type { Library } from "../../library/Library.js";
import type { Asset } from "../../library/Asset.js";
import { jsonValue } from "../../meta/Contract.js";
import type { Synapse } from "../../synapse/Synapse.js";
import { synapseActor } from "../../synapse/Integration.js";
import { resourceOf } from "../../meta/Resource.js";
import type { FrameTarget, FrameTool, FrameToolSource } from "../../workspace/frames.js";
import { appendStroke, brush, brushInput, frameSize, readStrokes, strokeFrom } from "./brush.js";

function editable(target: FrameTarget): boolean {
  const asset = target.asset;
  if (asset.kind !== "frame" || asset.storage !== "meta" ||
      target.contentKind !== "2d" || asset.properties.contentKind !== "2d" ||
      !frameSize(asset.properties)) return false;
  try { readStrokes(asset.properties); return true; }
  catch { return false; }
}

export function drawingTools(library: Library, synapse: Synapse): FrameToolSource {
  function authorized(target: FrameTarget): boolean {
    if (!editable(target)) return false;
    const actor = synapseActor(target.asset.botId);
    const unit = synapse.meta.graph.unit(target.asset.unitId, actor);
    const ref = unit && resourceOf(unit);
    return !!ref && synapse.providers.writable(actor.actorId, ref);
  }

  function fresh(target: FrameTarget): Asset {
    const asset = library.getAsset(target.asset.id, target.asset.botId);
    if (!asset || asset.unitId !== target.asset.unitId ||
        !editable({ ...target, asset }) || !authorized({ ...target, asset }))
      throw new Error("Brush: unavailable or unauthorized frame");
    return asset;
  }

  function checked(target: FrameTarget, input: unknown) {
    const asset = fresh(target);
    const dimensions = frameSize(asset.properties)!;
    const parsed = brushInput(input, dimensions.width, dimensions.height);
    if (asset.revision !== parsed.expectedRevision)
      throw new Error("Brush: stale asset revision");
    return { asset, parsed };
  }

  return {
    list: () => Object.freeze([brush]),
    supports: (target, tool: FrameTool) => tool.id === brush.id && editable(target),
    allow: (target, tool, capability) =>
      tool.id === brush.id && capability === "draw.stroke" && authorized(target),
    validate: (target, tool, capability, input) => {
      if (tool.id !== brush.id || capability !== "draw.stroke")
        throw new Error("Brush: unsupported operation");
      checked(target, input);
    },
    mount: async (target, tool) => {
      if (tool.id !== brush.id || !authorized(target))
        throw new Error("Brush: unavailable or unauthorized frame");
      return {
        async invoke(capability, input): Promise<unknown> {
          if (capability !== "draw.stroke") throw new Error("Brush: unsupported operation");
          // Do not trust the asset snapshot from mount time; the Library owns
          // optimistic revision checks and persists the only authoritative copy.
          const { asset, parsed } = checked(target, input);
          const drawing = appendStroke(asset.properties, strokeFrom(parsed));
          const updated = library.updateAsset(asset.id, asset.botId, {
            properties: { ...asset.properties, drawing: jsonValue(drawing) },
          }, parsed.expectedRevision);
          return Object.freeze({
            assetUnitId: updated.unitId,
            revision: updated.revision,
            strokes: drawing.strokes.length,
          });
        },
        async release(): Promise<void> {
          // No Canvas2D instance is retained by this host adapter.
          // A browser drawing host owns its own CanvasRenderingContext2D.
        },
      };
    },
  };
}
