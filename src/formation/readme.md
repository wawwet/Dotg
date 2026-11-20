# Formation — shared UI/agent authoring boundary

Formation is a small coordinator of **intents, observation, preview, commit and
notifications**. It does not draw, render, parse arbitrary HTML, create a graph,
own files, mount tools or write a parallel store. The four implementation files
are lowercase: `formation.ts`, `intent.ts`, `observe.ts`, `contracts.ts`.

This follows the four responsibilities of Artfull Formation, adapted to Dotg's
actual ownership: `Store.graph` is the canonical Meta graph, `Synapse` checks
the original resource provider, `Library` owns its assets, `Board` owns
placements, and `Session` holds conversation scope. The user and agent can
issue identical intents through a trusted host.

## Current public methods

- `observe(targetUnitId, actor)`: authorized read of one canonical Unit and
  its owner; no writes.
- `preview(intent, actor)`: read and validate an edit via its original owner;
  record the expected revision; no writes.
- `commit(plan, actor)`: reject foreign/replayed/other-actor plans, recheck
  Synapse write permission and owner revision, then let the original owner
  commit. Emit a notification after success.
- `apply(intent, actor)`: preview then commit.
- `subscribe(listener)`: in-process notifications of Formation commits.
- `changed(event)`: the **trusted host** can announce an owner edit performed
  elsewhere. This is an advisory notification, not a persistent log or an
  authorization bypass; never expose this method to untrusted clients.

The host supplies the trusted actor; the request cannot impersonate an agent
or bot. Input is bounded, frozen JSON (see `Meta.jsonValue`). The owner
adapter performs domain-specific validation and optimistic commits. Only
the immutable intent, expected resource revision and target ID enter Formation.
The target must be a real, Synapse-authorized resource Unit.

### An actual Board operation

```ts
const actor = synapseActor(botId); // trusted host, NOT the HTTP input
const placement = board.get(botId, conversationId, placementId)!;
const scope = board.current(botId, conversationId)!;
const result = await formation.apply({
  targetUnitId: scope.id, kind: "placement.update",
  expectedRevision: placement.revision,
  input: { conversationId, placementId, patch: { x: 250 } },
}, actor);
```

`Library` supports the owner operation `asset.update` for Meta-backed
assets using an `AssetPatch` in `input.patch`. Real files and Board data
are **not** copied into Formation.

## Application integration

`src/app.ts` constructs one `Formation`, with the existing `Library` and
`Board` adapters. Other resource owners may be injected by the trusted host;
new domains do not require a new Formation engine or a new global registry.
The same API is available to UI and agent services once their existing host
routes are connected to it.

## Scope / honest limitations

- This step installs the **core authoring boundary**, including actual
  owner-backed Library/Board editing, revision conflicts and local events.
- It does not yet redirect legacy Board HTTP writes or agent file writes
  through Formation. Those existing owner APIs still work; an external write
  will not automatically notify Formation unless the trusted owner wires
  `changed` (or an existing owner subscription).
- There is no durable event log, distributed push channel, automatic HTML
  reverse editing, file watcher, or Cinecode source patcher in this core.
- In-progress pointer movements and render frames remain transient in their
  native runtimes. Only committed operations use this boundary.
- Untrusted JavaScript/HTML content remains subject to host sandbox rules;
  Formation does not execute it.

## Acceptance checks

`test/formation.test.ts` verifies original Meta identity, same intents
for UI/agent, preview without writes, successful Library and Board commits,
stale revision rejection, Synapse scope isolation, forged/replayed plans,
input validation and listener failure isolation.
