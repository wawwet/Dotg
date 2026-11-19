# Synapse

Semantic context and relationships **above** Dotg Meta; **not** another graph or scheduler.

- Meta owns the one durable SQLite graph, identity and indexed traversal.
- Synapse owns resource-owner authorization, stable selected references, semantic context, lineage and potential impact.
- Providers use native Dotg IDs and authority. A link never grants access.
- Query traversal excludes inaccessible vertices *before* following their edges.
- Impact is informational; it never executes or reschedules a task.
- A plain @-alias is not a stable identifier. Conversation input must carry a selected unitId until durable alias lookup is implemented.

Integration with chat UI, skills, projects and media will be added against existing owner APIs, not imaginary services.
