# Synapse for Dotg

This module adapts the **graph planning and execution-scope concepts** of
`wawwet/Artfull/src/synapse` to Dotg's existing task architecture.

## Ownership: one authority per responsibility

| Concern | Owner |
|---|---|
| Bots, agent sessions, model routing, tool permissions, approvals | existing Dotg `src/agent` and `src/tools` |
| Skills / MCP tools | existing `src/skills` and `src/tools/apps` |
| Canonical tasks, runs, retries, job slots, costs, artefacts | existing `src/tasks/TaskService` and `src/store/Store` |
| Workflow DAG definition, typed revision, edges and layout | `src/synapse/Workflow.ts`, persisted only through **existing** Store KV |
| Task references for workflow steps | `taskId` pointers in workflow nodes; results never copied |
| Visual graph editor | `web/ui/screens/synapse.js` using Dotg's existing Preact and HTM |
| Film production | the Cinecode kit in `cincode/` once PR #15 is merged and runtime dependencies are ready |

Synapse **does not** have a separate task queue, scheduler, renderer, file tree,
SQL table, agent runtime, skills installer, approvals service, or duplicate media output store.
Do not copy Artfull Meta, Formation or its `Scheduler.ts` into Dotg.

## Runtime behavior

1. User creates a flow for an existing Dotg bot.
2. Defines steps (briefs) and dependency edges in the visual editor. Each step is a *plan*,
   not an already-created Dotg task.
3. `POST /amb/api/synapse/{id}/advance` (explicit user action) creates all ready
   steps via the existing `TaskService.create`. Dotg owns actual execution.
4. The existing Dotg TaskService `onChange` callback automatically advances
   dependent steps when a prerequisite reaches the existing `ready` stage;
   the user can also invoke advance manually to resume. Upstream task IDs, workspaces,
   and short summaries are passed as references, not duplicated output files.
5. Started steps cannot be deleted, changed or given different prerequisites.
   Retrying, cancelling or approving a task uses Dotg's *existing* task surfaces.
6. Every save checks `revision` to avoid lost edits. Repeated advances cannot
   create multiple task records for the same step. Deleting a flow does **not**
   delete or cancel any existing Dotg tasks.

The editor shows genuine task state from Dotg; it does not manufacture a render
or output. The API is unavailable on a static-only frontend, by design.

## First release boundaries

The flow is initially started by an explicit user action. Subsequent steps
continue from Dotg's existing task lifecycle hook, without introducing a new
timer, scheduler, or worker. It is not yet a full Artfull node/typed-port/3D canvas implementation:
custom provider nodes, streaming artifact previews, collaborative graph edits,
automatic continuation, camera and Cinecode render adapters are future,
separately testable integrations. No need to operate a second worker to add them.

Upstream: https://github.com/wawwet/Artfull/tree/main/src/synapse
