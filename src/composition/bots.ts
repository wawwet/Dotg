/** Publication connects a runtime identity to a saved definition, without
 * copying its prompt, model or tool selection into Bot settings. */
import { normalizeSettings } from "../domain/bot-settings.js";
import type { Bot, Store } from "../store/db.js";
import type { Library } from "../library/Library.js";
import type { Composition } from "./index.js";

const prefix = "composition-bot:";
const capabilities = ["library:read"] as const;
type Capability = (typeof capabilities)[number];

export interface CompositionBotConfig {
  readonly unitId: string;
  readonly instructions: string;
  readonly model: string;
  readonly tools: readonly Capability[];
}

export class CompositionBotError extends Error {
  constructor(readonly status: 400 | 404 | 409, message: string) { super(message); }
}

function invalid(message: string): never { throw new CompositionBotError(400, message); }

function botConfig(unitId: string, definition: Composition): CompositionBotConfig {
  const roots = definition.elements.filter(e => e.kind === "bot");
  if (roots.length !== 1 || roots[0].source.type !== "literal" || roots[0].source.value !== null)
    return invalid("A bot composition requires one bot element");
  const byId = new Map(definition.elements.map(e => [e.id, e]));
  const roles = definition.relations.filter(r => r.from === roots[0].id);
  if (roles.some(r => !["instructions", "model", "tool"].includes(r.role)))
    return invalid("Unsupported bot role");
  const literal = (role: string, kind: string, limit: number): string => {
    const matches = roles.filter(r => r.role === role);
    const target = matches.length === 1 ? byId.get(matches[0].to) : undefined;
    const src = target?.source;
    if (target?.kind !== kind || src?.type !== "literal" || typeof src.value !== "string" ||
        !src.value.trim() || src.value.length > limit || src.value.includes("\0"))
      return invalid("Invalid or missing bot " + role);
    return src.value;
  };
  const instructions = literal("instructions", "text", 32000);
  const model = literal("model", "model", 200);
  const tools = roles.filter(r => r.role === "tool").map(r => {
    const e = byId.get(r.to);
    if (e?.kind !== "tool" || e.source.type !== "capability" ||
        !capabilities.includes(e.source.id as Capability))
      return invalid("Unsupported bot tool");
    return e.source.id as Capability;
  });
  if (new Set(tools).size !== tools.length) return invalid("Duplicate bot tool");
  return Object.freeze({ unitId, instructions, model, tools: Object.freeze(tools) });
}

export class CompositionBots {
  constructor(private readonly store: Store, private readonly library: Library) {}

  unitId(botId: string): string | undefined {
    return this.store.getKV(prefix + botId) || undefined;
  }

  isPublished(botId: string): boolean { return !!this.unitId(botId); }

  isSource(unitId: string): boolean {
    return this.store.listKV(prefix).some(([key, source]) =>
      source === unitId && !!this.store.getBot(key.slice(prefix.length)));
  }

  private inspect(unitId: string): CompositionBotConfig {
    const definition = this.library.getAsset(unitId)?.composition;
    if (!definition) throw new CompositionBotError(404, "Saved bot composition is unavailable");
    return botConfig(unitId, definition);
  }

  definition(botId: string): CompositionBotConfig | undefined {
    const unitId = this.unitId(botId);
    return unitId ? this.inspect(unitId) : undefined;
  }

  publish(input: unknown, models: readonly string[]): Bot {
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        Object.keys(input).some(k => !["name", "unitId"].includes(k)))
      return invalid("Expected a bot name and composition Unit ID");
    const { name, unitId } = input as Record<string, unknown>;
    if (typeof name !== "string" || !/^[a-z][a-z0-9-]{1,39}$/.test(name) ||
        ["all", "everyone"].includes(name) ||
        typeof unitId !== "string" || !/^r:[0-9a-f]{40}$/.test(unitId))
      return invalid("Invalid bot name or composition Unit ID");
    return this.store.transaction(() => {
      const definition = this.inspect(unitId);
      if (!models.includes(definition.model)) return invalid("Bot composition model is not configured");
      if (this.store.listBots().some(b => b.name.trim().toLowerCase() === name || this.unitId(b.id) === unitId))
        throw new CompositionBotError(409, "Bot name or composition has already been published");
      const bot = this.store.createBot({ name, settings: normalizeSettings({
        permission: "readonly", memory: { enabled: false }, computerUse: { enabled: false },
      }) });
      this.store.setKV(prefix + bot.id, unitId);
      return bot;
    });
  }

  unpublish(botId: string): void { this.store.deleteKV(prefix + botId); }
}
