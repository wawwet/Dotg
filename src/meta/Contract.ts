/** Artfull data contracts: bounded, JSON-safe values without executable payloads. */
export type JsonValue = null | boolean | number | string | readonly JsonValue[] | { readonly [key: string]: JsonValue };

const FORBIDDEN_KEYS = new Set(["__proto__", "prototype", "constructor"]);
const TOKEN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

export function assertToken(value: unknown, label: string): asserts value is string {
  if (typeof value !== "string" || !TOKEN.test(value) || FORBIDDEN_KEYS.has(value)) {
    throw new Error(`Meta: invalid ${label}`);
  }
}

/** Deep-copy and freeze a bounded JSON tree so callers can never mutate stored data. */
export function jsonValue(input: unknown): JsonValue {
  const ancestors = new WeakSet<object>();
  let count = 0;
  function copy(value: unknown, depth: number): JsonValue {
    if (++count > 20000 || depth > 24) throw new Error("Meta: data budget exceeded");
    if (value === null || typeof value === "boolean") return value;
    if (typeof value === "number") {
      if (!Number.isFinite(value)) throw new Error("Meta: non-finite data");
      return value;
    }
    if (typeof value === "string") {
      if (value.length > 65536) throw new Error("Meta: string budget exceeded");
      return value;
    }
    if (!value || typeof value !== "object") throw new Error("Meta: data must be JSON");
    if (ancestors.has(value)) throw new Error("Meta: cyclic data");
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > 4096) throw new Error("Meta: array budget exceeded");
        return Object.freeze(value.map(v => copy(v, depth + 1)));
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) {
        throw new Error("Meta: non-plain data object");
      }
      const properties = Object.entries(value);
      if (properties.length > 1024) throw new Error("Meta: object budget exceeded");
      const result: Record<string, JsonValue> = {};
      for (const [key, item] of properties) {
        if (key.length > 128 || FORBIDDEN_KEYS.has(key)) throw new Error("Meta: unsafe data key");
        result[key] = copy(item, depth + 1);
      }
      return Object.freeze(result);
    } finally {
      ancestors.delete(value);
    }
  }
  return copy(input, 0);
}

export interface FacetContract {
  readonly name: string;
  readonly version: number;
  /** Throws for an invalid value. Never mutates it. */
  validate(value: JsonValue): void;
}

export class ContractRegistry {
  readonly #contracts = new Map<string, FacetContract>();

  constructor(contracts: readonly FacetContract[] = []) {
    for (const contract of contracts) {
      assertToken(contract.name, "contract name");
      if (!Number.isSafeInteger(contract.version) || contract.version < 1 ||
          typeof contract.validate !== "function" || this.#contracts.has(contract.name)) {
        throw new Error("Meta: invalid or duplicate facet contract");
      }
      this.#contracts.set(contract.name, Object.freeze({ ...contract }));
    }
  }

  validate(name: string, version: number, data: JsonValue): void {
    const contract = this.#contracts.get(name);
    if (!contract) throw new Error(`Meta: unregistered facet ${name}`);
    if (version !== contract.version) throw new Error(`Meta: unsupported facet version ${name}`);
    contract.validate(data);
  }

  names(): readonly string[] {
    return Object.freeze([...this.#contracts.keys()]);
  }
}
