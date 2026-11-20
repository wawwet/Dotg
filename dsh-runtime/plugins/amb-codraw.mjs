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
    description: 'List verified frames and rendered videos from a Codraw project placed on this chat session Board. Does not execute project code or create any renderer. Requires a placement ID from codraw_project.',
    parameters: {
      placementId: { type: 'string', required: true,
        description: 'Existing placement ID (p:<UUID>) returned by codraw_project.' },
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
