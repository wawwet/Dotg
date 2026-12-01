import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");
const nav = read("web/ui/components/mainsidnav/index.js");
const motion = read("web/ui/components/mainsidnav/motion.js");
const menu = read("web/ui/screens/menu.js");
const sessions = read("web/ui/components/mainsidnav/sessions.js");
const viewer = read("web/ui/screens/saved-session.js");
const main = read("web/ui/main.js");
const item = read("web/ui/components/mainsidnav/item.js");
const icons = read("web/ui/components/mainsidnav/icons.js");
const css = read("web/ui/css/mainsidnav.css");
const sidebar = read("web/ui/screens/sidebar.js");
const route = read("web/src/routes/session-history.ts");
const model = read("src/session/history.ts");

describe("mainsidnav Sessions replacement in existing UI", () => {
  it("retains the remaining four primary tools and replaces the eight Show more icons", () => {
    for (const label of ["Files", "Generations", "Skills", "New side chat"])
      expect(nav).toContain('label: "' + label + '"');
    expect(nav).not.toContain('id: "motion", label: "Motion"');
    expect(nav).not.toContain("mainSidNavExtra");
    expect(nav).not.toContain('label: "Pinterest"');
    expect(nav).toContain('import { MainSidNavSessions } from "./sessions.js";');
    expect(nav).toContain("<${MainSidNavSessions}");
    expect(nav).toContain("expanded=${expanded}");
    expect(nav).toContain('"Show less" : "Show more"');
    expect(icons).toContain("export function MainSidNavIcon");
    expect(item).toContain("export function MainSidNavItem");
  });

  it("opens the new standalone Workflow from the shared navigation",()=>{
    expect(nav).toContain('{ id: "workflow", label: "Workflow" }');
    expect(nav).toContain('location.assign("/workflow/")');
    expect(icons).toContain("workflow: [");
  });

  it("keeps the existing animated Show more container and responsive primary rows", () => {
    expect(nav).toContain("useMainSidNavSlide(expanded)");
    expect(nav).toContain('aria-expanded=${expanded}');
    expect(nav).toContain('ref=${extraRef}');
    expect(nav).toContain('inert=${!expanded || undefined}');
    expect(motion).toContain("const DURATION = 400;");
    expect(motion).toContain("const GAP = 8;");
    expect(motion).toContain("const full = node.scrollHeight;");
    expect(css).toContain(".mainsidnav-extra {");
    expect(css).toContain("@container mainsidnav (min-width: 150px)");
    expect(css).toContain("container: mainsidnav / inline-size;");
  });

  it("reads owner-scoped canonical sessions, not flattened conversations or invented demos", () => {
    expect(sessions).toContain('import { fetchSessionsPage } from "../../lib/sessions.js"');
    expect(sessions).toContain("fetchSessionsPage(bot");
    expect(sessions).toContain("page.nextCursor");
    expect(sessions).toContain("AbortController");
    expect(sessions).toContain("session.conversationId");
    expect(sessions).toContain('class="mainsidnav-sessions-search"');
    expect(sessions).toContain('aria-expanded=${!folded}');
    expect(sessions).toContain('data-active=${session.id === selectedSession ? "true" : "false"}');
    expect(sessions).toContain("onSession?.(session)");
    expect(sessions).toContain("BotAvatar");
    expect(sessions).not.toContain("Sneaker Campaign");
    expect(model).toContain("sessionWorkId(");
    expect(route).toContain('if (seg[0] !== "sessions") return false;');
  });

  it("matches Sessions geometry while preserving the existing mobile opaque background", () => {
    expect(css).toContain("height: 48px;");
    expect(css).toContain("width: 36px;");
    expect(css).toContain("font-size: var(--fs-fixed-14px);");
    expect(css).toContain("font-size: var(--fs-fixed-12px);");
    expect(css).toContain("gap: 1px;");
    expect(css).toContain(".mainsidnav-sessions-list[hidden] { display: none; }");
    expect(css).toContain("background: var(--bg);");
    expect(css).toContain("padding-bottom: calc(var(--mobile-bottom-nav-h) + env(safe-area-inset-bottom, 0px));");
    expect(css).toContain(".mainsidnav-screen .mainsidnav-item {");
    expect(css).toContain("box-shadow: none;");
    expect(css).not.toContain("background: rgb(0 0 0 / 10%);");
    expect(css).not.toContain("backdrop-filter: blur(4px);");
    expect(css).toContain("z-index: var(--z-exact-18);");
    expect(css).toContain("z-index: var(--z-exact-19);");
    const visualTokens = fs.readFileSync(path.resolve(import.meta.dirname, "../web/ui/design/tokens/site-visual.css"), "utf8");
    for (const token of ["--fs-fixed-14px: 14px;","--fs-fixed-12px: 12px;","--z-exact-18: 18;","--z-exact-19: 19;"]) expect(visualTokens).toContain(token);
  });

  it("keeps the original full screen mobile menu as a screen and Sessions interactions accessible", () => {
    expect(menu).toContain("export function MenuScreen");
    expect(menu).toContain('import { mainsidnav } from "../components/mainsidnav/index.js";');
    expect(main).toContain('import { MenuScreen } from "./screens/menu.js";');
    expect(fs.existsSync(path.join(root, "web/ui/components/mainsidnav/menu.js"))).toBe(false);
    expect(menu).toContain('class="mainsidnav-screen"');
    expect(menu).toContain('class="mainsidnav-overlay"');
    expect(menu).toContain('event.key === "Escape"');
    expect(menu).toContain("onClose?.(); action();");
    expect(menu).toContain(".mainsidnav-expand, .mainsidnav-sessions");
    expect(menu).toContain("onSession=${pickSession}");
    expect(main).toContain("onSession=${openSidebarSession}");
    expect(main).not.toContain("MainSidNavSheet");
  });

  it("opens exact saved scope history without mixing manual boundaries", () => {
    expect(main).toContain('kind === "session" && a && b');
    expect(main).toContain('view: "saved-session"');
    expect(main).toContain('session.current && session.conversationId === session.botId + ":web:console"');
    expect(main).toContain('go("/session/"');
    expect(main).toContain("<${SavedSessionScreen}");
    expect(viewer).toContain('data-screen="saved-session"');
    expect(viewer).toContain('"/sessions/" + encodeURIComponent(sessionId)');
    expect(viewer).toContain('prefix + "/messages?"');
    expect(viewer).toContain("snapshotMessageId");
    expect(viewer).not.toContain('api("/conversations"');
    expect(sidebar).toContain('onSession=${onSelectSession}');
    expect(sidebar).toContain('data-slot="sidebar-content"');
  });
});
