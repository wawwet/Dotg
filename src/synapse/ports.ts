import type { Unit } from "../meta/Unit.js";
import { assertToken } from "../meta/Contract.js";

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
