import { useEffect, type MouseEvent } from "react";

const items = [
  { id: "home", label: "Home", href: "#/home", views: ["home", "needs"] },
  { id: "chat", label: "Chat", href: "#/chat", views: ["chat", "group", "app", "saved-session", "conversation"] },
  { id: "customize", label: "Customize", href: "#/extensions", views: ["extensions", "apps", "templates", "template-preview", "preview", "new", "scheduled", "settings", "bot-settings"] },
] as const;

type Tab = typeof items[number]["id"];

function DockIcon({ tab }: { tab: Tab }) {
  return <svg className={`hl-dock-icon hl-dock-icon--${tab}`} aria-hidden="true" viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    {tab === "home" ? <path d="m3 10 7.55-6.55a2.2 2.2 0 0 1 2.9 0L21 10v8.8a2.2 2.2 0 0 1-2.2 2.2h-4.1v-4.3a2.7 2.7 0 0 0-5.4 0V21H5.2A2.2 2.2 0 0 1 3 18.8Z" />
      : tab === "chat" ? <>
        <path d="M12 2.7a4.3 4.3 0 0 1 3.2 1.4 4.6 4.6 0 0 1 4.3 3.7 4.5 4.5 0 0 1 1 6 4.6 4.6 0 0 1-3.2 5.3A4.5 4.5 0 0 1 12 21a4.5 4.5 0 0 1-5.3-1.9 4.6 4.6 0 0 1-3.2-5.3 4.5 4.5 0 0 1 1-6 4.6 4.6 0 0 1 4.3-3.7A4.3 4.3 0 0 1 12 2.7Z" fill="currentColor" />
        <path className="hl-dock-chat-eyes" d="M8 12q1-1.5 2 0m4 0q1-1.5 2 0" />
      </> : <><circle cx="6.75" cy="6.75" r="3.2" /><circle cx="17.25" cy="6.75" r="3.2" /><circle cx="6.75" cy="17.25" r="3.2" /><circle cx="17.25" cy="17.25" r="3.2" /></>}
  </svg>;
}

const plainClick = (e: MouseEvent<HTMLAnchorElement>) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** The visual viewport shrinks for a software keyboard without changing the layout viewport on some phones. */
function useKeyboardInset() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      const editorFocused = document.activeElement?.matches('input:not([type="button"],[type="file"],[type="checkbox"],[type="radio"],[type="range"]), textarea, [contenteditable="true"], [contenteditable="plaintext-only"]');
      const inset = Math.max(0, root.clientHeight - viewport.height - viewport.offsetTop);
      const keyboard = !!editorFocused && viewport.scale === 1 && inset >= 120;
      root.toggleAttribute("data-dock-keyboard", keyboard);
      if (keyboard) root.style.setProperty("--hl-dock-keyboard-inset", `${Math.round(inset)}px`);
      else root.style.removeProperty("--hl-dock-keyboard-inset");
    };
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    window.addEventListener("focusin", update);
    window.addEventListener("focusout", update);
    update();
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      window.removeEventListener("focusin", update);
      window.removeEventListener("focusout", update);
      root.removeAttribute("data-dock-keyboard");
      root.style.removeProperty("--hl-dock-keyboard-inset");
    };
  }, []);
}

export function MobileDock({ view, actions }: { view: string; actions: Record<Tab, () => void> }) {
  useKeyboardInset();
  return (
    <nav className="hl-dock" aria-label="Main navigation" data-hairline-component="mobile-dock">
      {items.map(({ id, label, href, views }) => (
        <a key={id} className="hl-dock-item" href={href} draggable={false} aria-label={label} title={label}
          aria-current={views.some(v => v === view) ? "page" : undefined}
          onClick={e => { if (plainClick(e)) { e.preventDefault(); actions[id](); } }}>
          <DockIcon tab={id} />
        </a>
      ))}
    </nav>
  );
}
