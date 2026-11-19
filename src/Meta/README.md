# Dotg Meta + Synapse

## Ownership

- **Meta** is Dotg's canonical identity, graph, and storage layer. Dotg's existing SQLite database remains the single durable source of truth; no new database, queue, runtime or parallel in-memory authority.
- **Synapse** sits **above Meta** and owns semantic references (`@`), relationship meaning, scoped context, lineage and impact queries. It does not own a separate graph, database, worker, task scheduler or UI.
- Agents, skills, tasks, collaboration, media and future project providers remain the owners of their content, execution, and resource-specific authorization.
- Cross-system edges are allowed only after both endpoints have been resolved and the initiating actor has suitable authority. A link is not itself a grant of access.

## Migration contract

The existing `src/store/` implementation and `dataDir/anymodel.db` must remain compatible. We will move canonical storage code into `src/Meta/` without changing the SQLite file, existing data schema semantics, or external consumers. Compatibility re-exports may remain temporarily while callers are migrated; they are **not** an alternate store.

The graph stores **references** to real entities (owner + native ID), not media bytes or duplicated bot/task/message/project records.

## Reference contract

A human-readable `@label` is a presentation alias, not a globally unique identifier. A selected mention must carry a stable entity ID and be re-authorized server-side, including after renames. Ambiguous manual text must not silently resolve.

## Query contract

All graph queries must have bounded depth/results, indexed traversal, and per-entity authorization. Unauthorized nodes and paths must not leak through existence checks, counts, errors or names. `Impact` reports potential consequences; it does not execute jobs.

## Phased implementation in this PR

1. Consolidate Dotg's existing Store files under Meta with compatibility shims.
2. Implement Meta's canonical graph persistence and graph operations in the same SQLite database.
3. Build Synapse reference/context/lineage/impact on top of Meta, with explicit owner providers.
4. Add tests for storage migration, graph semantics, ambiguous references, access control and crash recovery.

No Synapse workflow editor, duplicate graph engine, autonomous scheduler, or speculative project service.
