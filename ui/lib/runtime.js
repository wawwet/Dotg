// Browser runtime mode is declared only by the Cloudflare Pages Worker.
// The original Dotg Node/Electron application never sets this flag.
export const frontendOnly = globalThis.__DOTG_FRONTEND_ONLY__ === true;
