import type { Asset } from "../library/Asset.js";

export type PreviewItem =
  | { kind: "text" | "file"; label: string }
  | { kind: "image"; label: string; assetId: string }
  | { kind: "frame"; label: string; items: PreviewItem[] };
export type CompositionPreview = { unitId: string; title: string; items: PreviewItem[] };

export function projectComposition(unitId: string, resolve: (unitId: string) => Asset | undefined): CompositionPreview | undefined {
  if (!/^r:[a-f0-9]{40}$/.test(unitId)) return;
  const shared = (id: string) => {
    const item = resolve(id);
    return item?.botId === "user" && item.unitId === id ? item : undefined;
  };
  const root = shared(unitId);
  if (root?.kind !== "composition" || !root.composition) return;
  let remaining = 80;
  const walk = (asset: Asset, depth: number, visited: ReadonlySet<string>): PreviewItem[] => {
    if (!asset.composition || depth > 5 || visited.has(asset.unitId)) return [];
    const seen = new Set([...visited, asset.unitId]);
    const allowed = new Set(asset.dependencyUnitIds ?? []);
    return asset.composition.elements.flatMap((element): PreviewItem[] => {
      if (remaining <= 0) return [];
      remaining--;
      const source = element.source;
      if (source.type === "literal")
        return element.kind === "text" && typeof source.value === "string"
          ? [{ kind: "text", label: source.value.slice(0, 360) }] : [];
      // A definition is not authority. Only verified Library dependency links
      // may be dereferenced. Do not project tool names, settings or code.
      if (source.type === "capability" || !allowed.has(source.id)) return [];
      const input = shared(source.id);
      if (!input) return [];
      if (source.type === "composition")
        return input.kind === "composition" && !seen.has(input.unitId)
          ? [{ kind: "frame", label: input.name, items: walk(input, depth + 1, seen) }] : [];
      if (input.kind === "image" && input.storage === "file" && /^a:[a-f0-9]{40}$/.test(input.id))
        return [{ kind: "image", label: input.name, assetId: input.id }];
      if (input.kind === "text" && typeof input.properties.text === "string")
        return [{ kind: "text", label: input.properties.text.slice(0, 360) }];
      return [{ kind: "file", label: input.name }];
    });
  };
  return { unitId, title: root.name, items: walk(root, 0, new Set()) };
}
