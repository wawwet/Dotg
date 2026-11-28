/** Descriptive creative settings stored with the existing Library asset.
 * A saved configuration is not a provider request or proof of execution. */
export const implementations = ['model', 'code', 'asset', 'hybrid', 'composition'] as const;
export type Implementation = typeof implementations[number];
export type SettingValue = string | number | boolean;
export interface CreativeConfiguration {
  readonly implementation: Implementation;
  readonly model?: string;
  readonly runtime?: string;
  readonly prompt?: string;
  readonly settings?: Readonly<Record<string, SettingValue>>;
}

export function creativeConfiguration(value: unknown): CreativeConfiguration {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw Error('Library: invalid creative configuration');
  const r = value as Record<string, unknown>;
  if (Object.keys(r).some(key => !['implementation', 'model', 'runtime', 'prompt', 'settings'].includes(key)) ||
      !implementations.includes(r.implementation as Implementation))
    throw Error('Library: invalid creative implementation');
  for (const key of ['model', 'runtime', 'prompt'] as const) {
    const v = r[key];
    if (v !== undefined && (typeof v !== 'string' || v.length > (key === 'prompt' ? 8192 : 200) || v.includes('\0')))
      throw Error('Library: invalid ' + key);
  }
  const settings: Record<string, SettingValue> = {};
  if (r.settings !== undefined) {
    if (!r.settings || typeof r.settings !== 'object' || Array.isArray(r.settings) || Object.keys(r.settings).length > 64)
      throw Error('Library: invalid creative settings');
    for (const [key, value] of Object.entries(r.settings)) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,79}$/.test(key) || ['constructor', 'prototype'].includes(key) ||
          !(typeof value === 'boolean' || typeof value === 'number' && Number.isFinite(value) ||
            typeof value === 'string' && value.length <= 256 && !value.includes('\0')))
        throw Error('Library: invalid setting');
      settings[key] = value;
    }
  }
  return {
    implementation: r.implementation as Implementation,
    ...(typeof r.model === 'string' && r.model ? { model: r.model } : {}),
    ...(typeof r.runtime === 'string' && r.runtime ? { runtime: r.runtime } : {}),
    ...(typeof r.prompt === 'string' ? { prompt: r.prompt } : {}),
    ...(Object.keys(settings).length ? { settings } : {})
  };
}

/** Existing assets already store implementation in properties. */
export function readCreativeConfiguration(properties: Readonly<Record<string, unknown>>): CreativeConfiguration | undefined {
  try {
    return creativeConfiguration({
      implementation: properties.implementation,
      ...(properties.model !== undefined ? { model: properties.model } : {}),
      ...(properties.runtime !== undefined ? { runtime: properties.runtime } : {}),
      ...(properties.prompt !== undefined ? { prompt: properties.prompt } : {}),
      ...(properties.settings !== undefined ? { settings: properties.settings } : {})
    });
  } catch {
    return undefined;
  }
}
