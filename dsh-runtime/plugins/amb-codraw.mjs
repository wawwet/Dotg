// Codraw production project tool. The host owns identity, file paths,
// Library indexing, Synapse authorization and Session attachment.
import { defineTool } from '@deepseek-ai/dsh-tools'

export const name = 'amb-codraw'
export const inject = ['tools']

const OUT = {
  schema: { type: 'object', additionalProperties: false, properties: {
    text: { type: 'string', required: true },
  } },
  render: (_args, result) => [{ type: 'text', text: result.text }],
}

export function apply(ctx) {
  const url = process.env.AMB_BRIDGE_URL
  const token = process.env.AMB_BRIDGE_TOKEN
  const botId = process.env.AMB_BOT_ID ?? ''
  if (!url || !token || !botId) return

  ctx.tools.register(defineTool({
    name: 'framer',
    description: 'Discover and use Framer creative capabilities (styles, fonts, sounds, motion, effects, references). Call discover first and use capabilityId and parameters from the shared catalog. Authoring selections are not applied effects; incorporate them in the scene source. Author editable creative scenes (2D, 3D, motion and shaders) with Codraw. Create or edit HTML/JS source, inspect a saved revision, or request data-only preview. The agent writes code; the browser renders it. Never run server capture scripts for Framer. Commit parameterValues with edit and expectedRevision. Publish only an existing authorized Library PNG or WebM using outputUnitId and optional format. Never claim a render before it exists. Use operation workflow to discover scoped resources, find creative elements, trace actual relationships and explicitly read committed source members without dumping the entire source. Inspect before editing; reuse frameUnitId and expectedRevision. Browser execution and explicit user-side export are outside the agent tool.',
    parameters: {
      operation: { type: 'string', enum: ['discover', 'describe', 'use', 'create', 'inspect', 'edit', 'preview', 'publish', 'workflow'], required: true },
      workflowQuery: { type: 'object', description: 'Read-only current work/source context. Start {action:"overview"} to discover real resource IDs; use {action:"overview",frameUnitId} for a scene. Follow with action find (search, optional kind), show/impact/lineage (id), path (from,to), or read (id, optional offset,length). Reuse returned workId and for frame queries frameUnitId,sourceRevision,expectedRevision. Overview supports paging offset,length and returns sourceMembers for a selected frame. Read uses id f:<member path> from that manifest and returns exact committed text in chunks up to 8192 characters. Display IDs are not Unit IDs. The graph is creative elements and relationships, not source analysis or runtime proof.', additionalProperties: true },
      group: { type: 'string', description: 'Optional capability group for discover.' },
      capabilityId: { type: 'string', description: 'Capability ID returned by discover, for describe/use.' },
      parameters: { type: 'object', description: 'Use the parameter schema returned by the catalog.', additionalProperties: true },
      title: { type: 'string', description: 'Required for create.' },
      frameUnitId: { type: 'string', description: 'Existing creative scene Unit ID, except create.' },
      expectedRevision: { type: 'number', description: 'Required for edit: latest asset revision.' },
      sourceRevision: { type: 'string', description: 'Committed source revision, required for preview/publish; optional for inspect.' },
      composition: { type: 'object', description: 'Intrinsic width, height, contentKind (2d, 3d, shader), optional timeline {durationSeconds, fps}. Required for create.', additionalProperties: true },
      runtime: { type: 'string', enum: ['canvas2d', 'p5', 'three', 'shader', 'svg', 'react'], description: 'Source authoring runtime; does not guarantee it is installed.' },
      sourceHtml: { type: 'string', description: 'Legacy complete HTML source (max 256 KiB). Choose this or source for create; optional on edit. Source is stored, not executed by the host.' },
      source: { type: 'object', description: 'Structured Source: entry, files [{path,content}], optional parameters, values, capabilities, dependencies and assets. Use instead of sourceHtml.', additionalProperties: true },
      sourcePatch: {
        type: 'object',
        description: [
          'Targeted edit of an existing structured Source.',
          'Use {workId,sourceRevision,edits:[{file,memberDigest,start,end,expected,replacement}],mediaOutputs?:[{operationUnitId,outputUnitId,inputUnitId?,inputUnitIds?}]}.',
          'Read exact source spans first via workflow; offsets refer to original UTF-16 text.',
          'Only combine with operation edit, frameUnitId and expectedRevision.',
          'Use existing generate_image/generate_video and wait for completed results.',
          'Discover canonical operation and output Unit IDs via workflow.',
          'For referenced source edits use inputUnitId or inputUnitIds (not both) for the actual declared source assets used by the operation.',
          'For adding newly generated media, input references may be omitted; this does not assert that the provider had no inputs.',
          'Multiple completed outputs can be adopted in one source revision.',
          'This edit verifies current-work output lineage and requested input links, retains original assets, and does not generate or render.'
        ].join(' '),
        additionalProperties: true
      },
      parameterValues: { type: 'object', description: 'Edit or preview: patch declared Source parameter values (number, boolean or string). Edit requires expectedRevision; preview is transient.', additionalProperties: true },
      frame: { type: 'number', description: 'Zero-based timeline frame to preview or publish; defaults to 0.' },
      outputUnitId: { type: 'string', description: 'Publish only: existing session-linked Library PNG or WebM Unit ID.' },
      format: { type: 'string', enum: ['png','webm'], description: 'Publish only: output format, defaults to png. WebM starts at frame zero.' },
    },
    output: OUT,
    execute: async (args, exec) => {
      const res = await fetch(url + '/dsh/codraw', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({ botId, sessionId: String(exec.agent?.session?.id ?? ''), op: 'framer', args }),
        signal: exec.signal,
      })
      if (!res.ok) throw new Error('Framer bridge returned ' + res.status)
      const data = await res.json()
      if (data.error) throw new Error(String(data.error))
      return { text: String(data.text ?? '') }
    },
  }))
  ctx.tools.register(defineTool({
    name: 'codraw_project',
    description: 'Create a Codraw film project for the current Dotg chat. The host creates the production files inside this bot workspace and registers the scene and state in Library and Session. No duplicate scripts, git repository or separate agent. Choose quick for one-file films or film for the full production workflow. Do not use for an unrelated task.',
    parameters: {
      title: { type: 'string', required: true, description: 'Project title (1–160 characters).' },
      mode: { type: 'string', enum: ['quick', 'film'], required: true,
        description: 'Quick: one film.html; film: the six-stage scene project.' },
    },
    output: OUT,
    execute: async (args, exec) => {
      const res = await fetch(url + '/dsh/codraw', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          botId, sessionId: String(exec.agent?.session?.id ?? ''),
          op: 'create', args,
        }),
        signal: exec.signal,
      })
      if (!res.ok) throw new Error('Codraw bridge returned ' + res.status)
      const data = await res.json()
      if (data.error) throw new Error(typeof data.error === 'string' ? data.error : String(data.error.message ?? 'Codraw failed'))
      return { text: String(data.text ?? '') }
    },
  }))
}
