# Workflow — creative work

Workflow is a view of admitted creative resources, not a source-code map.

- Meta owns identities; Synapse owns canonical relationships and ports.
- Library owns creative elements, existing media and reusable components.
- Session defines the authorized current work.
- Framer/Codraw own source revisions, parameters, timeline and published outputs.
- Media owns model operations and actual result lineage.

The same existing Board surface displays creative cards, real image/video/audio
previews, connection filters, navigation, Ask/Change and revision controls.
The free Board is unchanged. No new store, graph runtime or scheduler exists.

## Projection

The whole-work graph contains admitted resources and their canonical links.
A selected frame adds explicit inputs from its committed Source definition
and existing planned operations (clearly marked as plans). These input edges
are revision-specific declarations, not fabricated Meta Links. Implementation
files are not displayed as elements. Source code is not parsed; file contents,
functions, imports, geometry constructors and CSS internals never drive cards.

`workflow` overview for a frame returns the committed source member manifest
separately from the creative graph. A bounded explicit read uses
`id: "f:<member path>"`, work identity and revision guards. Targeted source
patches, immutable history, parameter values and publication remain with
Framer. No graph observation proves successful rendering.

## Demo

`/workflow/demo/` is an explicitly detached read-only fixture using the same
projection and the complete original Codraw source. It never creates live
Meta Units or model receipts. Ordinary Workflow remains empty without a work.

## Element creation

New element uses the existing scoped Library assets endpoint. It records the
chosen implementation (model, code, asset, hybrid or composition) as metadata
on the element and real depends_on links to selected inputs. It is not an
automatic execution or a generated result. Media previews use existing saved
files; a Codraw element can preview an admitted publication for its selected
revision. Connections to publications are owner-recorded associations.

A live Library card has an output handle. Drag to empty space to configure a
new element with that input already selected. Drag to another configured
element to add a canonical `depends_on` link. Dropping on an existing saved
file or committed frame offers a new element with both inputs instead of
silently changing the file or source. Click or keyboard activation opens the
same creation dialog. The temporary wire is only a gesture; no optimistic
edge or fake output is created. The owner rejects foreign work IDs, self
connections, cycles, and excessive dependency traversals. The demo remains
read-only. Connections configure inputs, not execution.

The Workflow directory is presentation only. Session owns admitted work
resources and projections; Synapse owns relationships, ports and snapshot
queries. Codraw owns revision-aware source requests and reads. The browser
stages the same shared read-only query module; no independent graph store.
