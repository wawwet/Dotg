# Workflow

Unified Source-first Workflow: understand and compose creative work using one view of Codraw source and authorized work resources. No repository scanner, independent graph store, scheduler or execution engine.

- Codraw owns the verified immutable Source revision, members, dimensions, parameters, timeline and declared dependencies/assets.
- Library and Meta own resource identity and canonical persistence; Synapse authorizes each referenced resource and returns real Meta Links.
- Formation remains the only edit/commit path for existing scenes.
- Workflow is a read-only revision-associated JSON document returned by the existing Framer create/edit/inspect response, not a second source of truth. It can be serialized as workflow.json; no separate file is written yet.
- The only source scanners are JS/TS/JSX/TSX, HTML scripts and references, and CSS imports/assets. Other declared members (including shaders) remain opaque. Import resolution is confined to admitted members and explicit dependencies; no filesystem traversal, network requests, code evaluation or repository discovery.
- Source dependencies and entry membership are derived view edges, never persisted Meta Links. Canonical semanticLinks are returned separately and retain their real IDs. Source inference cannot grant access.
- Existing read-only graph queries, naming, page safety and reusable glob/literal utilities retained. Original copyright/permission notice retained in license.

## Status

- Source projection and owner-response integration implemented. The same projection includes up to 100 currently attached resources, their real Meta revisions and existing graph-ports, and canonical Synapse links (including workflow-flow). Historical source revisions retain their own source members; resource context is explicitly the current work, not a historical execution snapshot.
- Resource queries support search, details, canonical port links and dependency paths. No execution status, model invocation or authoring capability is inferred from a resource or link. Tests added; strict checking and Cloudflare execution pending.
- Next: scene-level object/component relationships beyond static member/symbol extraction, incremental refresh, remaining Surface parity and canonical workflow authoring. Free Board placement remains unchanged; optional shared renderer hooks are now used by Workflow.

## Surface migration

The original viewer markup (index.html) and full stylesheet, exact vendored ELK library with its license, and typed layered-layout adapter are now present under surface/. The build now stages and mounts them at /workflow/. No changes to free Board placement. All reference controls are retained in the template; activation and integration still need implementation.

The shared renderer now accepts optional view-only layout and inspector callbacks. Free Board behavior remains the default. The inspector port includes source identity, hierarchy, related resources, existing ports, previews and recent-work sections.

The page opens a current work by botId, conversationId and workId, or opens a committed scene through the existing authorized Framer inspect result when frameUnitId is supplied. Library previews use real file catalog IDs resolved by the owner, never guessed Unit IDs. Search, filters, panel resize, theme, declared flows, JSON view export, refresh and diagnostic view are wired. Ask and Change use the scoped agent stream; full owner-enforced edit policy, multi-resource undo, durable recent-work history, additional health checks, visual authoring and browser verification remain pending. No claim of visual or browser verification.

The source shell has one authored HTML entry. Existing free-Board retirement tests now prohibit old entry points and check that ELK remains exclusive to the Workflow feature. New tests cover the Pages route, checked browser staging, vendor integrity and inspector sections. The original font binaries were not available through the text-only repository connector; CSS retains its font-family declarations and fallbacks.

Original theme icons, three-state toggle, glossary vocabulary and matching/tooltip styling, and the guided tour card are now ported to typed modules. Images/video/audio can appear on resource cards and in the inspector through the same Library catalog reference. The tour explains the source/resource structure, not an observed execution. It is manually started for now.

See [surface/parity.md](surface/parity.md) for the capability-by-capability migration ledger.

Ask and Change now use the existing scoped session stream (active work only). The server validates the frame, work, selected graph item and committed revisions before passing a normal request to the existing agent. Ask requests explanatory behavior, not a security sandbox. Change uses existing owner tools and approvals; UI reports whether a new committed revision is observed after the turn, not inferred success. No direct edit or undo endpoint has been added.

Recent work compares two observed authorized views in memory, using real member digests and resource revisions; it does not invent timestamps, actor attribution or a persisted history. Health uses actual source diagnostics with Show on map, Fix (prefills an unsent Change request), and temporary exact-revision dismissal. The old projection is cleared if refresh authorization fails. Card details now have an explicit Change action.

Screens uses the original searchable menu to show the selected frame, reachable source members, declared Library assets and direct canonical relationships as an alternate view of the same graph. Source-only Undo restores an existing immutable source revision through Framer.edit and the existing Formation revision check. It does not undo media generation, external actions, or other resources. Undo is available for an observed change only while the frame revision remains the one observed after that change.

Export uses the original modal styling and an explicit detached snapshot whitelist. The generated HTML inlines the same checked surface and Board modules and ELK; offline mode hides Ask/Change and refresh, and CSP blocks network requests. Source bytes, canonical resource IDs, digests and preview catalog IDs are not exported. Visible names and paths can still be sensitive. The reference Cloud module is a product waitlist, not a collaboration engine; its external email collection is intentionally not ported. Actual Dotg collaboration remains separate work.

The frame inspector now offers Edit source for structured source revisions. It edits declared values and references to admitted Library media, reviews the proposed patch in Blueprint, then uses one existing Framer.edit / Formation commit. No source file replacement, asset copy, separate plan persistence or invented operation nodes. The Blueprint review is not yet a full pre-build planning tool.

Canonical Meta connections now retain their Link IDs and handles through Board projection/navigation, including hierarchy connectors. Inspector uses the original endpoints and declared port types instead of inferred names. This is read-only inspection; the legacy Workflow provider remains read-only and no synthetic operation owner or executor has been introduced.

Media operations are admitted through the existing paid-work journal. New host-scoped requests carry a trusted work binding, get a Media-owned Meta identity, and link admitted input Library files and saved outputs through Synapse. Workflow reads journal state, never request bodies or credentials. Legacy unbound receipts keep recovery compatibility but are not adopted into a new work; work changes prevent new attachment. No old Workflow provider is revived, no new runner, and no execution from graph edges. A job whose work changes before completion may have saved files in Library without a session output link; indexing failures are advisory, not a reason to retry paid work.

Operation cards now reuse the first verified owner-linked Library output preview (when available); their details list actual reference inputs and saved outputs. Multiple output files retain independent identities. No image is copied into the operation or confused with an input. Unbound legacy receipts and new-work completions are not attached to the wrong work.

Structured Source revisions can now contain bounded declarative image/video operations: local IDs, requested model, prompt and explicit Library/upstream references. Operations are validated for declared asset membership and real asset kind at commit, unique IDs, and acyclic dependencies. They project into the same Workflow as planned nodes, not Meta Units or paid jobs. Framer.edit can replace the declaration list while preserving source members. Provider capabilities and actual execution are not inferred from declarations.

The existing Blueprint review now supports New operation and Edit operation, model catalog suggestions, prompt entry, Library and upstream input selection, and removal with dependent-reference protection. The chosen input relationships are committed with the operation list using the same revision-checked edit. The model list is advisory, not an availability or capability guarantee. No run button or direct provider execution is added yet.

## Web entry

/workflow/ is directly accessible from shared navigation and starts empty without a selected work. The build never scans or publishes the engine starter. Open work selects an existing current session without requiring any frame. GET /amb/api/sessions/:workId/workflow reads the same authorized resource context used by Framer through Session, Meta, Synapse, Library and the scoped Media Journal. Its projection contains only real resource nodes and canonical Links, not invented source files or revisions. The inspector can open an admitted scene through its existing Framer inspect route. Source-only Ask/Change and parameter editing remain restricted to that source view; the whole-work projection is read-only in this phase. No new persistent owner or execution runtime.

## Reusable creative identity
A character, motion, effect, environment, geometry, material or generic component is an explicitly created normal Library asset (one Meta Unit and library-asset Facet), not a Workflow-specific object. Its existing inputs are represented by canonical depends_on Links; getAsset and agent Library reads derive dependencyUnitIds from authorized graph traversal. A current-work creation requires actual attached Library dependencies. Both the existing Library HTTP asset route (conversation and work query parameters) and library_create_component call the same owner adapter. Session.attach reuses the identity across works, without copying bytes; a new work only projects edges when both endpoints are admitted. The analyzer does not create Units for files, symbols or inferred scene components. Source declarations remain revision-bound derived evidence; automatic scene-object extraction, editing dependency links and model/code capability execution on reusable components are later work. An asset creation and session attachment use existing separate owner transactions, as for Codraw scenes.

## Source intelligence
The committed source projection now extracts direct top-level const bindings to explicitly imported declared Three.js constructors, basic canvas bindings and direct drawing calls, and declared timeline/parameters. HTML inline scripts retain exact offsets. Creative nodes carry source Unit, revision, member digest, UTF-16 start/end offsets and line range (or a definition field). Derived constructor/scene/render/canvas relations include source evidence, never Meta Link IDs. Coverage is always partial; unsupported slash/template/JSX syntax stops the affected script conservatively. No runtime discovery, arbitrary nested callbacks, cross-module object inference, SVG/p5/React-specific extraction or automatic promotion is claimed. Inspector and selected Ask/Change use the same evidence. Technical analysis remains available. No execution or persistence.

The existing Show technical detail switch now selects the full technical view when creative evidence exists. Default view shows only creative and resource nodes and their induced edges. Clicking a source location reveals the full view. If no creative nodes are recognized, the technical projection remains accessible by default rather than presenting an empty or invented scene. Detached export retains visible names and graph structure, not private revision-bound evidence.
