// Read-only library tools. Host validates bot identity and workspace ownership.
import { defineTool } from '@deepseek-ai/dsh-tools'
export const name = 'amb-library'
export const inject = ['tools']
const OUT = {
  schema: { type: 'object', additionalProperties: false, properties: { text: { type: 'string', required: true } } },
  render: (_args, result) => [{ type: 'text', text: result.text }],
}
export function apply(ctx) {
  const url = process.env.AMB_BRIDGE_URL
  const token = process.env.AMB_BRIDGE_TOKEN
  if (!url || !token) return
  const botId = process.env.AMB_BOT_ID ?? ''
  const run = (op) => async (args, exec) => {
    const res = await fetch(url + '/dsh/library', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json' },
      body: JSON.stringify({ botId, sessionId: String(exec.agent?.session?.id ?? ''), op, args }),
      signal: exec.signal,
    })
    if (!res.ok) throw new Error('library bridge returned ' + res.status)
    const data = await res.json()
    if (data.error) throw new Error(String(data.error))
    return { text: String(data.text ?? '') }
  }
  ctx.tools.register(defineTool({
    name: 'library_search',
    description: 'Search this bot’s real image, video, audio and document assets in the Dotg Library. Returns stable Synapse Unit IDs and exact workspace paths. Only files this bot owns are visible; never guess asset names.',
    parameters: {
      query: { type: 'string', description: 'Optional part of filename to search for.' },
      kind: { type: 'string', enum: ['image', 'video', 'audio', 'document', 'other'], description: 'Optional file kind.' },
      limit: { type: 'number', description: 'Maximum 50 results, default 20.' },
    },
    output: OUT,
    execute: run('search'),
  }))
  ctx.tools.register(defineTool({
    name: 'library_asset',
    description: 'Check that a stable Dotg Library asset ID still belongs to this bot and exists. Returns verified workspace path and Synapse Unit ID.',
    parameters: {
      id: { type: 'string', required: true, description: 'Exact Library asset ID returned by library_search.' },
    },
    output: OUT,
    execute: run('asset'),
  }))
}
