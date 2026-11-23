# Workflow — Workspace

Located in `src/workspace/workflow/`, alongside the reusable `board/` renderer.

Workflow is a Dotg domain owner that uses **the existing Meta Store and Graph**:
one workflow root Unit, contained step Units, and typed Meta Links for flow.
The existing `graph-ports` Facet defines validated input/output handles.
No Workflow database, independent Graph, execution queue, scheduler or UI runtime.

- `definition.ts`: shared resource contract and guarded step/port inputs
- `validation.ts`: dependency DAG, port compatibility and input occupancy
- `workflow.ts`: authorized owner editing and Formation adapter
- `projection.ts`: read-only Board graph without a second persisted graph
- `ui/cards.ts`: full original card renderer moved from Board, with Workflow kind mapping
- `ui/cards.css`: complete original card styling moved intact from Board
- `ui/README.md`: provenance of every visual declaration
- `index.ts`: public module exports

The trusted host registers Workflow as a Synapse provider, and registers
`workflowFormationOwner` with the original Formation. The same create/preview/commit
interface can be used by the web UI and agents when their authorized routes are
wired. The owner checks scope and revisions at commit. No changes are emitted
before a successful transaction.

`Board` stays independent. The current `/board/` page is an intentionally empty free canvas. Workflow
is a feature supplied above Board when enabled, not a standalone page. Execution remains with the
existing task/resource owners; there is **no new execution coordinator** until
a bounded owner-backed run lifecycle is specified and tested.
