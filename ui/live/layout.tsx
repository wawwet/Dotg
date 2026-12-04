import type { ReactNode } from "react";
import { Assembly } from "../components/assembly";
import { h } from "./compat";

type Link = { title: string; id: string; href?: string; action?: () => void };
const chatViews = new Set(["chat", "group", "saved-session", "conversation", "bot-settings", "bot-app", "new", "templates", "template-preview"]);

export function Topbar({ view, links, brand = "DotG", hidden = false }: { view: string; links: Link[]; brand?: string; hidden?: boolean }) {
  const active = chatViews.has(view) ? "chat" : view === "extensions" ? "apps" : view;
  return (
    <header className="hl-app-topbar" inert={hidden} data-hairline-component="topbar">
      <a className="hl-topbar-name" href="#/home">{brand}</a>
      <nav className="hl-topbar-nav" aria-label="Workspace">
        {links.map(({ title, id, href, action }) => href ? (
          <a className="hl-topbar-link" key={id} href={href} aria-current={active === id ? "page" : undefined}>{title}</a>
        ) : (
          <button type="button" className="hl-topbar-link" key={id} data-link={id} aria-current={active === id ? "page" : undefined} onClick={action}>{title}</button>
        ))}
      </nav>
    </header>
  );
}

export function RouteFrame({ view, children, inactive = false }: { view: string; children?: ReactNode; inactive?: boolean }) {
  return <div className="route-content hl-route" data-hairline-route={view} inert={inactive || undefined}>{children}</div>;
}

export function HomeHero({ title, accent, text, children }: { title: string; accent: string; text: string; children: ReactNode }) {
  return (
    <div className="hl-home-hero" aria-labelledby="hairline-home-title" data-hairline-component="hero">
      <div className="hl-home-copy">
        <h1 id="hairline-home-title" className="home-title">{title} <em>{accent}</em>.</h1>
        <p className="hl-home-sub">{text}</p>
      </div>
      <div className="hl-home-composer">{children}</div>
      <div className="hl-home-art" aria-hidden="true"><Assembly /></div>
    </div>
  );
}

/* The common action used by existing form, settings, chat and bot screens.
   The bridge normalizes the native props for existing htm call sites. */
export function Action({ icon, busy, children, native }: { icon?: ReactNode; busy?: boolean; children?: ReactNode; native: Record<string, unknown> }) {
  return h("button", { ...native, "data-hairline-component": "action", "data-busy": busy || undefined },
    icon, children);
}
