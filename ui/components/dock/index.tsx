import { useLayoutEffect, useRef, useState, type MouseEvent } from "react";
import { DockIcon, type DockTab } from "./icons";

const items = [
  { id: "home", label: "Home", href: "#/home", views: ["home", "needs"] },
  { id: "chat", label: "Chat", href: "#/chat", views: ["chat", "group", "app", "saved-session", "conversation"] },
  { id: "customize", label: "Customize", href: "#/extensions", views: ["extensions", "apps", "templates", "template-preview", "preview", "new", "scheduled", "settings", "bot-settings"] },
] as const;

const plainClick = (e: MouseEvent<HTMLAnchorElement>) =>
  e.button === 0 && !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey;

/** The visible viewport can differ from the CSS viewport in mobile browsers. */
function useDockViewport() {
  const dock = useRef<HTMLElement>(null);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const viewport = window.visualViewport;
    const element = dock.current;
    if (!viewport || !element) return;
    const root = document.documentElement;
    const update = () => {
      element.style.setProperty("--hl-dock-viewport-left", `${viewport.offsetLeft}px`);
      element.style.setProperty("--hl-dock-viewport-width", `${viewport.width}px`);
      element.style.setProperty("--hl-dock-viewport-height", `${viewport.height}px`);
      element.style.setProperty("--hl-dock-viewport-bottom", `${viewport.offsetTop + viewport.height}px`);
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
  return { dock, keyboardOpen: open };
}

export function Dock({ view, actions }: { view: string; actions: Record<DockTab, () => void> }) {
  const { dock, keyboardOpen } = useDockViewport();
  return (
    <nav ref={dock} className="hl-dock" hidden={keyboardOpen} aria-label="Main navigation" data-hairline-component="mobile-dock">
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
