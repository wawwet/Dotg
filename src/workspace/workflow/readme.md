# Workflow rebuild

Reference: [Floorplan upstream, pinned revision](https://github.com/haydenschmitty/floorplan/tree/94f81b463b7617e06d873ac71323ce71644c8399).

Rebuild Workflow from the original implementation, not from the existing Board port. Preserve the original visual design, behavior, algorithms and useful capabilities before adapting the integration to Dotg.

## Acceptance

- TypeScript source, strict type checking and lowercase file/directory names. Generated browser JavaScript is a build output, not a second source implementation.
- Feature parity: scanning, extraction, resolution, graph queries, validation, incremental refresh, blueprints, recent changes, health, hierarchical navigation, search, filters, flows, Ask, export, touch interaction and automatic layout.
- Preserve applicable original tests and fixtures; validate with Cloudflare's existing build/test pipeline. Retain upstream and third-party license notices when importing code.
- Keep the current Board unchanged until the replacement is validated.
- After parity, integrate with existing Dotg agent, Meta, Synapse, Library, Formation and Codraw authorities. Avoid parallel persistent identity, storage and execution systems. Preserve authorized graph access.
- Codraw's generated source-associated workflow document is distinct from Floorplan's upstream skill orchestration workflow.json.

This initial commit records the scope and location only. No port, dependencies, routes or runtime changes have been made.
