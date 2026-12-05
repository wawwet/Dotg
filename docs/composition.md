# Composition

`src/composition/index.ts` is a portable, versioned contract. It has no
Session, Board, bot runtime, or provider dependency. Former `src/tools/`
adapters are now in `src/composition/`; the adapters still own invocation,
credentials, approvals, and runtime state.

- An element has a local ID, a kind, and a literal value, resource reference,
  capability reference, or reference to another saved composition.
- A relation adds a named role (for example, a text can be `instructions` in
  one composition and `prompt` in another). A binding connects typed ports
  and must not create a dataflow cycle. Visual placement is not a binding.
- Exported inputs and outputs map to internal ports. A nested composition
  declares the same interface as the existing definition; only its Unit ID
  is stored, not another copy of the definition.

Save with the existing trusted Library API:
`POST /amb/api/library/assets?bot=<bot>` with
`{ "name": "...", "kind": "composition", "composition": { ... } }`.
The v1 definition has `version: 1` and arrays named `elements`,
`relations`, `bindings`, `inputs`, and `outputs`. An exported port has an
`id`, `type`, and an `endpoint` of `{ "element": "...", "port": "..." }`.
The optional current `conversation` and `work` query parameters attach
the saved asset to that work and require references admitted there. Agents
can author the same definition via `library_create_component`, and read it
via `library_asset`. The workflow work API projects the same saved
definition rather than constructing a second graph.

Only shared, authorized resource Units may be dependencies of a reusable
Library composition. Meta stores the definition on the one Library Unit and
uses canonical dependency links; no second database or task state is
introduced. A definition is not a way to grant access to a tool or execute
a provider request. Existing Media and Framer execution entry points still
run independently. A published bot reads the saved instructions and model without copying
either to Bot settings. This does not add an automatic workflow runner or
a Board editor.

## Publish a bot from a composition

1. Save a composition with one `bot` element whose source is literal
   `null`. Add two relations from it: `instructions` to a `text` element
   holding the literal prompt, and `model` to a `model` element holding an
   exact configured chat model ID.
2. Optionally add a relation `tool` to a `tool` element with
   `{"type":"capability","id":"library:read"}` as its source. The initial
   pilot accepts only Library read access (or no tools). Tool calls require
   the existing DSH agent configuration; plain model chat can still use the
   saved instructions and model.
3. From the authorized local web host, send
   `POST /amb/api/bots/from-composition` with
   `{"name":"dotg-test","unitId":"<saved composition Unit ID>"}`.
   Add the returned bot ID to an existing group or create a group with it
   and another bot, then send `@dotg-test hello`. Mention routing uses the
   existing group dispatcher.

The published bot keeps a stable bot ID and a reference to the composition,
not a copied prompt or model. Names and definitions cannot be published
twice. Bot- or chat-level model overrides are disabled for the pilot.
Runtime is read-only; external apps, media, and memory are not enabled by
this pilot. Deleting the published bot removes the binding but leaves the
saved composition in the Library. An in-use definition cannot be deleted.

## Display a composition in chat or on a board

After reading or saving a shared composition with the Library tools, an
assistant can put its verified Unit ID in a closed Markdown fence with
language `composition`:

```composition
r:0123456789abcdef0123456789abcdef01234567
```

The authenticated Library preview returns a read-only display projection
of literal text, existing shared Library images/files, and nested
compositions. It never runs capabilities or changes a board. Place the
same composition from the Board's Library picker to see the same
projection; only the placement and its position are stored on the board.
Normal chat text stays selectable HTML. The Leafer bundle loads when a
composition reaches the viewport. Local-only Pages workspaces cannot
resolve Library references without an attached DotG backend.
