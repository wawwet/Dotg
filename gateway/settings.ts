/**
 * Settings seam for the decoupled gateway.
 *
 * Upstream (freellmapi) read operator toggles from its SQLite `settings`
 * table via db/index.ts getSetting(). That database is part of the old
 * project and is not wired into Dotg, so the read path now sits behind a
 * narrow seam:
 *
 *   1. a registered SettingsSource (register one when Dotg grows a real
 *      settings store — see the open storage decision for the gateway), then
 *   2. an environment variable named after the key in UPPER_SNAKE_CASE
 *      ('validate_tool_arguments' -> VALIDATE_TOOL_ARGUMENTS), then
 *   3. undefined.
 *
 * Every caller treats undefined as its documented default, which matches
 * upstream behaviour on a fresh database, so the gateway runs correctly with
 * no source registered at all.
 */

export interface SettingsSource {
  get(key: string): string | undefined;
}

let source: SettingsSource | null = null;

/** Register (or clear, with null) the backing settings store. */
export function setSettingsSource(next: SettingsSource | null): void {
  source = next;
}

function envKeyFor(key: string): string {
  return key.toUpperCase().replace(/[^A-Z0-9]+/g, '_');
}

export function getSetting(key: string): string | undefined {
  const fromSource = source?.get(key);
  if (fromSource !== undefined) return fromSource;
  const fromEnv = process.env[envKeyFor(key)];
  return fromEnv === undefined || fromEnv.trim() === '' ? undefined : fromEnv;
}
