import type { Store } from "./Store.js";
import type { Graph } from "./Graph.js";

/** One Dotg database, one canonical graph. Meta never duplicates Store. */
export class Meta {
  readonly graph: Graph;
  constructor(readonly store: Store) {
    this.graph = store.graph;
  }
}
