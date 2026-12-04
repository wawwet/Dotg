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
run independently. This change does not switch bot settings to a saved
composition or add an automatic workflow runner or new Board editor.
