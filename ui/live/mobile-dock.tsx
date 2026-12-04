import { useEffect, useState, type MouseEvent } from "react";
import { DockIcon, type DockTab } from "./mobile-dock-icons";

const items = [
  { id: "home", label: "Home", href: "#/home", views: ["home", "needs"] },
  { id: "chat", label: "Chat", href: "#/chat", views: ["chat", "group", "app", "saved-session", "conversation"] },
  { id: "customize", label: "Customize", href: "#/extensions", views: ["extensions", "apps", "templates", "template-preview", "preview", "new", "scheduled", "settings", "bot-settings"] },
] as const;

const plainClick = (e: MouseEvent<HTMLAnchorElement>) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** The visual viewport shrinks for a software keyboard without changing the layout viewport on some phones. */
function useKeyboardOpen() {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      const editorFocused = document.activeElement?.matches('input:not([type="button"],[type="file"],[type="checkbox"],[type="radio"],[type="range"]), textarea, [contenteditable="true"], [contenteditable="plaintext-only"]');
      const inset = Math.max(0, root.clientHeight - viewport.height - viewport.offsetTop);
      const keyboard = !!editorFocused && viewport.scale === 1 && inset >= 120;
      setOpen(keyboard);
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
    };
  }, []);
  return open;
}

export function MobileDock({ view, actions }: { view: string; actions: Record<DockTab, () => void> }) {
  const keyboardOpen = useKeyboardOpen();
  return (
    <nav className="hl-dock" hidden={keyboardOpen} aria-label="Main navigation" data-hairline-component="mobile-dock">
      {items.map(({ id, label, href, views }) => {
        const active = views.some(v => v === view);
        return <a key={id} className="hl-dock-item" href={href} draggable={false} aria-label={label} title={label}
          aria-current={active ? "page" : undefined}
          onClick={e => { if (plainClick(e)) { e.preventDefault(); actions[id](); } }}>
          <DockIcon tab={id} active={active} />
        </a>;
      })}
    </nav>
  );
}
