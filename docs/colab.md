# Colab

Colab coordinates shared resource edits and synchronizes observed work without
owning the Board, Chat, runtime, Library, or Meta Graph. The existing bot-to-bot
handoff in `src/collab/service.ts` and its provider requirements are unchanged.

- `operations.ts` absorbs the former Formation boundary. It resolves an
  authorized Meta Unit through Synapse, validates and previews the intent,
  verifies the actor and revision at commit, and delegates the write to the
  canonical resource owner. Essential and Framer/Codraw use the same instance.
- `workspace.ts` stores workspace IDs, participants, and resource references in
  the existing Meta SQLite connection. Membership does not grant permission
  to read or edit a resource; each requested resource is resolved through its
  existing authorization path.
- `events.ts` replays durable, monotonically sequenced invalidations. For
  attached Meta resources, relevant Unit and Link writes record invalidations
  in the same transaction. Rollbacks do not publish an invalidation. The
  notification deliberately contains only a cursor and timestamp; clients
  re-read the authorized resource view.

The trusted web host exposes `GET/POST /amb/api/collab/workspaces`,
`GET /amb/api/collab/workspaces/:id`, and `PUT/DELETE` on
`/resources/:unitId` and `/members/:botId` under that workspace. Use
`/events?after=n` for paginated replay (start at zero) or `/stream?after=n`
for SSE. The stream also accepts `Last-Event-ID` on reconnect. Neither
the resource API nor the event stream requires a chat or Modelflare login.
Local host authorization still applies. The operation tests and HTTP
integration exercise the service without a chat or a model provider.

Clients must attach the relevant canonical resource IDs and subscribe to use
workspace synchronization. This change does not wire the Board or Chat UI,
execute compositions, or replicate filesystem-only changes that do not update
the canonical Meta graph. The old authoring test suite is now
`test/collab-operations.test.ts`.
