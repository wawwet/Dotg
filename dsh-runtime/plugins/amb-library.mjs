// Library tools. Host validates bot identity, current work and write permissions.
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
    description: 'Search this bot’s real Library assets, including reusable creative components. Returns stable Synapse Unit IDs and exact workspace paths for files. Never guess identities.',
    parameters: {
      query: { type: 'string', description: 'Optional part of filename to search for.' },
      kind: { type: 'string', enum: ['image', 'video', 'audio', 'document', 'other', 'scene', 'character', 'environment', 'motion', 'effect', 'geometry', 'material', 'component', 'text', 'camera', 'composition'], description: 'Optional file kind.' },
      limit: { type: 'number', description: 'Maximum 50 results, default 20.' },
    },
    output: OUT,
    execute: run('search'),
  }))
  if (process.env.AMB_LIBRARY_READONLY !== '1') {
    ctx.tools.register(defineTool({
      name: 'library_create_component',
      description: 'Create an explicit creative element with existing Library inputs and an optional chosen implementation. Uses one Meta Unit and real Synapse dependencies. Creation configures an element, not an executed result. Use existing authorized Codraw or Media tools separately for execution. Never register code internals as elements. To show a saved composition in a chat reply, use a closed Markdown code fence with language composition and only its verified r: Unit ID inside. This displays it; it does not execute or add it to a board.',
      parameters: {
        name: { type: 'string', required: true },
        kind: { type: 'string', enum: ['character','environment','motion','effect','geometry','material','component','image','video','audio','text','camera','scene','composition'], required: true },
        implementation: {
          type: 'string',
          enum: ['model', 'code', 'asset', 'hybrid', 'composition'],
          description: 'Chosen execution method, not an assertion of execution.'
        },
        inputPorts: { type: 'array', items: { type: 'object', additionalProperties: false,
          properties: { id: { type: 'string', required: true }, type: { type: 'string', required: true }, multiple: { type: 'boolean' } } },
          description: 'Declare exact input roles and types from the selected tool capability or creative composition. Never guess model-specific fields.' },
        bindings: { type: 'array', items: { type: 'object', additionalProperties: false,
          properties: { sourceUnitId: { type: 'string', required: true }, sourceHandle: { type: 'string', required: true }, targetHandle: { type: 'string', required: true } } },
          description: 'Initial exact Synapse connections to the named input ports. Source Unit IDs must be admitted to this work.' },
        dependencyUnitIds: { type: 'array', items: { type: 'string' }, description: 'Required for legacy creative elements. Omit when authoring a composition definition.' },
        composition: { type: 'object', additionalProperties: true, description: 'For kind composition only. Version 1 definition, use arrays elements, relations, bindings, inputs, outputs. An element has id, kind, source and optional typed ports. Existing composition sources use exact admitted Unit IDs. Omit legacy fields.' },
      },
      output: OUT,
      execute: run('create_component'),
    }))
    ctx.tools.register(defineTool({
      name: 'library_connect_component',
      description: 'Connect exact declared output and input ports in the current work through Synapse. Use verified Unit IDs; an @ label alone is not a durable identity. Does not execute either element.',
      parameters: {
        inputUnitId: { type: 'string', required: true },
        sourceHandle: { type: 'string', required: true },
        targetUnitId: { type: 'string', required: true },
        targetHandle: { type: 'string', required: true }
      },
      output: OUT,
      execute: run('connect_component'),
    }))
    ctx.tools.register(defineTool({
      name: 'library_configure_component',
      description: 'Save descriptive creative settings on the existing element using its current revision. Does not execute the element or change its ports. Use actual tool capability metadata; do not invent model settings.',
      parameters: {
        unitId: { type: 'string', required: true },
        expectedRevision: { type: 'number', required: true },
        configuration: { type: 'object', additionalProperties: false, required: true,
          properties: {
            implementation: { type: 'string', enum: ['model', 'code', 'asset', 'hybrid', 'composition'], required: true },
            model: { type: 'string' },
            runtime: { type: 'string' },
            prompt: { type: 'string' },
            settings: { type: 'object', additionalProperties: true }
          }
        }
      },
      output: OUT,
      execute: run('configure_component'),
    }))
  }
  ctx.tools.register(defineTool({
    name: 'library_asset',
    description: 'Check that a stable Dotg Library asset ID still belongs to this bot and exists. Returns verified workspace path and Synapse Unit ID. To show a saved composition in a chat reply, use a closed Markdown code fence with language composition and only its verified r: Unit ID inside. This displays it; it does not execute or add it to a board.',
    parameters: {
      id: { type: 'string', required: true, description: 'Exact Library asset ID returned by library_search.' },
    },
    output: OUT,
    execute: run('asset'),
  }))
}
