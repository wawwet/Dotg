# Workflow — creative work presentation

Workflow is a UI over the existing Session, Synapse, Meta and Library owners.
There is no Workflow core directory, scheduler, datastore or source analyzer.

- Session admits the work's real resources and reads their shared projection.
- Synapse resolves stable references, validates exact port connections and
  exposes semantic relations. Meta persists the existing graph-ports Facet
  and Link records.
- Library creates and stores creative assets and real media. An input port
  declares a role and data type; a binding points at an exact output handle.
- Codraw and Media retain their own execution, capabilities and actual outputs.
- The browser renders cards, named ports, previews and relationships using
  the existing Board. The same owner calls are available to agents.

A new creative card declares its input ports and optional initial bindings.
New wires connect output to a specific compatible input; never infer a
binding from a card body. A stable Unit ID survives UI navigation, and
Library assets are discoverable in the existing @ picker. The legacy
untyped dependency adapter remains for existing clients, not new UI wires.

The input declaration is not a complete per-model capability schema.
Provider-specific request fields must still be validated by the actual
tool. A saved link or configured output does not prove successful execution.

The existing Framer source manifest, revision checks, explicit source reads
and security checks are retained by their owners. Detached demos and exported
snapshots remain read-only.

Creative cards show the owner-confirmed media output above descriptive
configuration. Model selections and enumerated options are read from Media's
existing capability catalog; Codraw authoring targets come from Framer.
Settings are saved through the existing Library Unit with a revision guard.
Named ports use the same layout rows for sockets and cubic edge endpoints.
Configuration is not execution; provider-specific input roles still have to
be declared explicitly, and no unconfirmed output is shown as generated.

The lower dock is shared with Board in `src/workspace/ui/dock.ts` and
`dock.css`. Its host callbacks open existing Library creation and agent UI.
Unsupported asset kinds and unavailable host actions remain disabled.

Manual movement reuses the Board pointer lifecycle. The selected card moves
freely without resizing; its typed edges follow the exact sockets. Positions
are view-local and retained during in-page refreshes, not written to the
creative resource or Synapse relation. Closing or reloading the page resets
manual placement to the automatic arrangement.
