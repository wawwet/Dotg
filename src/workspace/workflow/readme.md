# Workflow rebuild

Reference revision: `94f81b463b7617e06d873ac71323ce71644c8399`. Original copyright and permission notice retained in `license`.

Rebuild Workflow from the original implementation, not from the existing Board port. Preserve the original visual design, behavior, algorithms and useful capabilities before adapting the integration to Dotg.

## Acceptance

- TypeScript source, strict type checking and lowercase file/directory names. Generated browser JavaScript is a build output, not a second source implementation.
- Feature parity: scanning, extraction, resolution, graph queries, validation, incremental refresh, blueprints, recent changes, health, hierarchical navigation, search, filters, flows, Ask, export, touch interaction and automatic layout.
- Preserve applicable original tests and fixtures; validate with Cloudflare's existing build/test pipeline. Retain upstream and third-party license notices when importing code.
- Keep the current Board unchanged until the replacement is validated.
- After parity, integrate with existing Dotg agent, Meta, Synapse, Library, Formation and Codraw authorities. Avoid parallel persistent identity, storage and execution systems. Preserve authorized graph access.
- Codraw's generated source-associated workflow document is distinct from the reference implementation's upstream skill orchestration workflow.json.

## Migration status

- Typed graph query projection, naming and page-safety utilities imported.
- Shared scan utilities (glob matching, file classification, repository discovery, JSON/comment/import scanning), data-declared route extraction, and edge-function routing ported with TypeScript contracts.
- Dependency resolver ported across all original language branches, with explicit input/result contracts, guarded config reads and 11 focused regression cases. Type checking and runtime tests are pending execution.
- Extraction migration started: shared literal/comment scanners, HTTP call extraction, method-keyed route tables, Python, Go, Rust, Swift, JVM, Nest route extraction and simple language imports ported. Seven focused regression cases added.
- JS/TS extraction ported, including module bindings, routing, middleware, data routes, Firebase, Supabase, call wrappers and URL builders. Five focused regression cases added. Liquid theme extraction and shared documentation enrichment ported with four focused regression cases. Full C# and PHP extraction and unified extractor dispatch remain pending. Full scanner, builder, viewer, layout, orchestration, assets and full original test migration remain pending. No production route or runtime wiring yet.
- Strict checking and full behavioral parity must be demonstrated before release.
