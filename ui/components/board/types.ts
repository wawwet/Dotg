export type Point = { x: number; y: number };
export type Camera = { x: number; y: number; zoom: number };
export type Mention = { unitId: string; label: string };
export type Resource = Mention & { name: string; kind: string };
export type Element = {
  id: string;
  unitId: string;
  asset: { id: string; name: string; kind: string; revision?: number; mimeText?: string; mentions?: Mention[] } | null;
};
export type BoardSummary = { id: string; name: string; revision: number };
export type Board = BoardSummary & { elements: Element[]; positions: Record<string, Point> };
export type BoardEdit =
  | { kind: "position"; elementId: string; position: Point }
  | { kind: "elements"; unitId: string; position: Point }
  | { kind: "text"; elementId?: string; assetRevision?: number; position?: Point; text: string; mentions: Mention[] };
export type BoardClient = {
  local?: boolean;
  list: () => Promise<BoardSummary[]>;
  read: (id: string) => Promise<Board>;
  create: (name: string) => Promise<Board>;
  edit: (board: Board, edit: BoardEdit) => Promise<Board>;
  options?: (query: string) => Promise<Resource[]>;
};

export function positionOf(board: Board, id: string): Point {
  const i = Math.max(0, board.elements.findIndex(item => item.id === id));
  return board.positions[id] ?? { x: 28, y: 28 + i * 184 };
}

export function toWorld(p: Point, camera: Camera): Point {
  return { x: (p.x - camera.x) / camera.zoom, y: (p.y - camera.y) / camera.zoom };
}
