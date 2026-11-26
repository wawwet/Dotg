import { createHash } from "node:crypto";
import type { Unit } from "../meta/Unit.js";
import { assertToken } from "../meta/Contract.js";
import { createFacet } from "../meta/Facet.js";

export interface GraphPort {
  readonly id: string;
  readonly type: string;
  readonly multiple?: boolean;
}
export interface ResourcePorts {
  readonly inputs: readonly GraphPort[];
  readonly outputs: readonly GraphPort[];
}

function object(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : undefined;
}

function validToken(value: unknown): value is string {
  try { 
    assertToken(value, 'port'); 
    return true; 
  } catch { 
    return false; 
  }
}
/** Read existing Meta graph-ports Facet; never synthesize ports from a resource's name. */
export function resourcePorts(unit: Unit): ResourcePorts | undefined {
  const facet = unit.facets['graph-ports'];
  if (!facet || facet.version !== 1) 
    return undefined;
  const raw = object(facet.data);
  if (!raw) 
    return undefined;
  const read = (direction: 'inputs' | 'outputs') => {
    const ports = object(raw[direction]) ?? {};
    return Object.entries(ports).flatMap(([id, value]) => {
      const p = object(value);
      if (!validToken(id) || !p || !validToken(p.type)) 
        return [];
      return [{
        id,
        type: p.type,
        ...(direction === 'inputs' && p.multiple === true ? { multiple: true } : {})
      }];
    }).sort((a, b) => a.id.localeCompare(b.id));
  };
  return { inputs: read('inputs'), outputs: read('outputs') };
}

// The owner declares the interface. This validates the existing Facet format;
// it does not infer model capabilities or create outputs.
export function portFacet(input: unknown) {
  const value = object(input);
  if (!value || Object.keys(value).some(key => key !== 'inputs' && key !== 'outputs'))
    throw Error('Synapse: invalid resource ports');
  const read = (direction: 'inputs' | 'outputs') => {
    const list = value[direction];
    if (!Array.isArray(list) || list.length > 64)
      throw Error('Synapse: invalid port list');
    const result: Record<string, { type: string; multiple?: boolean }> = {};
    for (const item of list) {
      const port = object(item);
      if (!port || Object.keys(port).some(key => !['id', 'type', 'multiple'].includes(key)))
        throw Error('Synapse: invalid port');
      assertToken(port.id, 'port id');
      assertToken(port.type, 'port type');
      if (Object.hasOwn(result, port.id) ||
          (port.multiple !== undefined && (direction !== 'inputs' || typeof port.multiple !== 'boolean')))
        throw Error('Synapse: invalid or duplicate port');
      result[port.id] = {
        type: port.type,
        ...(port.multiple === true ? { multiple: true } : {})
      };
    }
    return result;
  };
  return createFacet(1, { inputs: read('inputs'), outputs: read('outputs') });
}

export function creativeLinkId(sourceUnitId: string, sourceHandle: string, targetUnitId: string, targetHandle: string): string {
  return "l:" + createHash("sha256")
    .update(JSON.stringify(["workflow-flow", sourceUnitId, sourceHandle, targetUnitId, targetHandle]))
    .digest("hex").slice(0, 40);
}
