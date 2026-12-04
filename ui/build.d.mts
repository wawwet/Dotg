export function prepareUi(uiDir: string): Promise<{ runtime: string; modules: Record<string, string> }>;
export function writeUiModules(modules: Record<string, string>, dir: string): Promise<void>;
