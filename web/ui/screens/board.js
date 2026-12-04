// The real board uses Library and Synapse via the existing authenticated API.
// The static Pages build has no Board backend: its scratch workspace is local.
import { BoardPage, useMemo } from "/amb/vendor/hairline-live.mjs";
import { html } from "../components/ui.js";
import { api } from "../lib/api.js";
import { frontendOnly } from "../lib/runtime.js";

const prefix = "/boards";
function request(path, body) {
  return api(prefix + path, body === undefined ? undefined : { method: "POST", body });
}

function remoteClient(botId) {
  return {
    list: async () => (await request("")).boards,
    read: async (id) => (await request("/" + encodeURIComponent(id))).board,
    create: async (name) => (await request("", { name, botId })).board,
    edit: async (board, { kind, ...body }) => (await request(
      "/" + encodeURIComponent(board.id) + "/" + kind, { ...body, botId, revision: board.revision },
    )).board,
    options: async (query) => (await request("/mentions?" + new URLSearchParams({ bot: botId, q: query }))).items,
  };
}

const localKey = "dotg-board-scratch-v1";
const readAll = () => {
  const data = JSON.parse(localStorage.getItem(localKey) || "[]");
  if (!Array.isArray(data)) throw new Error("Local board data is unavailable.");
  return data;
};
const find = (list, id) => {
  const board = list.find(item => item.id === id);
  if (!board) throw new Error("Board not found.");
  return board;
};
const writeAll = (list) => localStorage.setItem(localKey, JSON.stringify(list));
const localClient = {
  local: true,
  list: async () => readAll().map(({ id, name, revision }) => ({ id, name, revision })),
  read: async (id) => find(readAll(), id),
  create: async (name) => {
    const list = readAll();
    const board = { id: crypto.randomUUID(), name, revision: 1, elements: [], positions: {} };
    writeAll([board, ...list]);
    return board;
  },
  edit: async (snapshot, action) => {
    const list = readAll();
    const board = find(list, snapshot.id);
    if (board.revision !== snapshot.revision) throw new Error("Board changed. Reload before editing.");
    const current = board.elements.find(e => e.id === action.elementId);
    if (action.kind === "position" && current) {
      board.positions[current.id] = action.position;
    } else if (action.kind === "text" && action.text.trim()) {
      const name = action.text.trim().slice(0, 64);
      if (action.elementId) {
        if (!current || current.asset.revision !== action.assetRevision) throw new Error("Text changed. Reload before editing.");
        current.asset = { ...current.asset, name, mimeText: action.text, revision: current.asset.revision + 1 };
      } else {
        if (board.elements.length >= 128) throw new Error("Board is full.");
        const id = crypto.randomUUID();
        board.elements.push({ id, unitId: id, asset: { id, name, kind: "text", mimeText: action.text, revision: 1 } });
        if (action.position) board.positions[id] = action.position;
      }
    } else throw new Error("Action not available in the local preview.");
    board.revision++;
    writeAll(list);
    return board;
  },
};

export function BoardScreen({ botId }) {
  const client = useMemo(() => frontendOnly ? localClient : remoteClient(botId), [botId]);
  return html`<${BoardPage} client=${client} />`;
}
