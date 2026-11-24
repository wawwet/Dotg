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
    description: 'Discover and use Framer creative capabilities (styles, fonts, sounds, motion, effects, references). Call discover first and use capabilityId and parameters from the shared catalog. Authoring selections are not applied effects; incorporate them in the scene source. Author editable creative scenes (2D, 3D, motion and shaders) with Codraw. Create or edit full HTML/JS scene source, inspect a saved revision, prepare a single PNG capture with the existing Codraw script, or publish an agent-produced PNG. Source must expose READY, renderFrame(index), captureFrame(index, mime, quality). Prepare returns a plan only: use the existing permission-gated shell and installed Codraw skill for actual capture. Never claim a render before it exists. Inspect before editing; reuse frameUnitId and expectedRevision. Interactive preview and video export are not integrated here.',
    parameters: {
      operation: { type: 'string', enum: ['discover', 'describe', 'use', 'create', 'inspect', 'edit', 'prepare', 'publish'], required: true },
      group: { type: 'string', description: 'Optional capability group for discover.' },
      capabilityId: { type: 'string', description: 'Capability ID returned by discover, for describe/use.' },
      parameters: { type: 'object', description: 'Use the parameter schema returned by the catalog.', additionalProperties: true },
      title: { type: 'string', description: 'Required for create.' },
      frameUnitId: { type: 'string', description: 'Existing creative scene Unit ID, except create.' },
      expectedRevision: { type: 'number', description: 'Required for edit: latest asset revision.' },
      sourceRevision: { type: 'string', description: 'Committed source revision, required for prepare/publish; optional for inspect.' },
      composition: { type: 'object', description: 'Intrinsic width, height, contentKind (2d, 3d, shader), optional timeline {durationSeconds, fps}. Required for create.', additionalProperties: true },
      runtime: { type: 'string', enum: ['canvas2d', 'p5', 'three', 'shader'], description: 'Source authoring runtime; does not guarantee it is installed.' },
      sourceHtml: { type: 'string', description: 'Complete HTML source (max 256 KiB). Required for create; optional on edit. Source is stored, not executed by the host.' },
      frame: { type: 'number', description: 'Zero-based timeline frame to capture or publish; defaults to 0.' },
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
  ctx.tools.register(defineTool({
    name: 'codraw_previews',
    description: 'List verified frames and rendered videos from a Codraw project attached to this chat Session. Does not execute project code or create a renderer. Requires the project Unit ID from codraw_project.',
    parameters: {
      projectUnitId: { type: 'string', required: true,
        description: 'Existing project Unit ID returned by codraw_project.' },
      limit: { type: 'number', description: 'Maximum 80 render artifacts to list.' },
    },
    output: OUT,
    execute: async (args, exec) => {
      const res = await fetch(url + '/dsh/codraw', {
        method: 'POST',
        headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
        body: JSON.stringify({
          botId, sessionId: String(exec.agent?.session?.id ?? ''),
          op: 'preview', args,
        }),
        signal: exec.signal,
      })
      if (!res.ok) throw new Error('Codraw bridge returned ' + res.status)
      const data = await res.json()
      if (data.error) throw new Error(String(data.error))
      return { text: String(data.text ?? '') }
    },
  }))

}
