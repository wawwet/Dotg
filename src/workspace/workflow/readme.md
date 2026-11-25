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
- Next: scene-level object/component relationships beyond static member/symbol extraction, incremental refresh, layout, viewer/interactions and workflow.json export. No changes to Board.

## Surface migration

The original viewer markup and full stylesheet, exact vendored ELK library with its license, and typed layered-layout adapter are now present under surface/. They are not yet mounted or published. No changes to free Board placement. All reference controls are retained in the template; activation and integration still need implementation.

The shared renderer now accepts optional view-only layout and inspector callbacks. Free Board behavior remains the default. The inspector port includes source identity, hierarchy, related resources, existing ports, previews and recent-work sections.
