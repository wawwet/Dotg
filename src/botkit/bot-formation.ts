/**
 * Bot edits through the same one Formation door as every other resource.
 * The user edits bots (board, settings, chat); the bots table stays canonical.
 */
import type { Store, Bot } from "../meta/Store.js";
import type { AccessContext } from "../meta/Policy.js";
import { resourceNodeId, USER_SCOPE } from "../synapse/Integration.js";
import type { FormationIntent, FormationOwner } from "../formation/contracts.js";

const PATCH_KEYS = ["name", "systemPrompt", "defaultModel", "settings"] as const;

export function botFormationOwner(store: Store, sync?: (botId: string) => void): FormationOwner {
  function botOf(targetUnitId: string): Bot | undefined {
    return store.listBots().find((b) => resourceNodeId("agents", b.id) === targetUnitId);
  }
  function request(intent: FormationIntent, actor: AccessContext): { bot: Bot; patch?: Partial<Bot> } {
    if (actor.actorId !== USER_SCOPE || !actor.scopes.includes(USER_SCOPE))
      throw new Error("Bot: unauthorized Formation operation");
    if (intent.kind !== "bot.update") throw new Error("Bot: unauthorized Formation operation");
    const bot = botOf(intent.targetUnitId);
    if (!bot) throw new Error("Bot: unavailable Formation target");
    const value = intent.input;
    if (!value || typeof value !== "object" || Array.isArray(value) ||
        !("patch" in value) || Object.keys(value).some((key) => key !== "patch"))
      throw new Error("Bot: invalid Formation input");
    const patch = (value as { patch: unknown }).patch;
    if (!patch || typeof patch !== "object" || Array.isArray(patch) ||
        Object.keys(patch).length === 0 ||
        Object.keys(patch).some((key) => !(PATCH_KEYS as readonly string[]).includes(key)))
      throw new Error("Bot: invalid Formation patch");
    const edit = patch as Record<string, unknown>;
    if (edit.name !== undefined && typeof edit.name !== "string") throw new Error("Bot: invalid Formation patch");
    if (edit.systemPrompt !== undefined && typeof edit.systemPrompt !== "string") throw new Error("Bot: invalid Formation patch");
    if (edit.defaultModel !== undefined && typeof edit.defaultModel !== "string") throw new Error("Bot: invalid Formation patch");
    if (edit.settings !== undefined && (typeof edit.settings !== "object" || edit.settings === null || Array.isArray(edit.settings)))
      throw new Error("Bot: invalid Formation patch");
    const merged: Partial<Bot> = {
      ...(edit.name !== undefined ? { name: edit.name as string } : {}),
      ...(edit.systemPrompt !== undefined ? { systemPrompt: edit.systemPrompt as string } : {}),
      ...(edit.defaultModel !== undefined ? { defaultModel: edit.defaultModel as string } : {}),
      ...(edit.settings !== undefined
        ? { settings: { ...bot.settings, ...(edit.settings as object) } as Bot["settings"] }
        : {}),
    };
    return { bot, patch: merged };
  }
  return Object.freeze<FormationOwner>({
    owner: "agents",
    preview(intent, actor) {
      request(intent, actor);
      // The revision callers hold is the Unit's (from observe); the bots
      // table revision is internal. They advance together via sync.
      return { revision: store.graph.unit(intent.targetUnitId, actor)?.revision ?? 0 };
    },
    commit(intent, actor) {
      const { bot, patch } = request(intent, actor);
      const updated = store.updateBot(bot.id, patch!);
      if (!updated) throw new Error("Bot: unavailable Formation target");
      sync?.(bot.id);
      return { revision: store.graph.unit(intent.targetUnitId, actor)?.revision ?? updated.revision,
        output: { botId: bot.id } };
    },
  });
}
