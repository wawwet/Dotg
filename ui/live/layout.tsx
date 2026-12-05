import type { ReactNode } from "react";
import { Assembly } from "../components/assembly";

export function RouteFrame({ view, children, inactive = false }: { view: string; children?: ReactNode; inactive?: boolean }) {
  return <div className="route-content hl-route" data-hairline-route={view} inert={inactive || undefined}>{children}</div>;
}

export function HomeHero({ title, accent, text, examples, children }: { title: string; accent: string; text: string; examples?: ReactNode; children: ReactNode }) {
  return (
    <div className="hl-home-hero" aria-labelledby="hairline-home-title" data-hairline-component="hero">
      {examples}
      <div className="hl-home-copy">
        <h1 id="hairline-home-title" className="home-title">{title} <em>{accent}</em>.</h1>
        <p className="hl-home-sub">{text}</p>
      </div>
      <div className="hl-home-composer">{children}</div>
      <div className="hl-home-art" aria-hidden="true"><Assembly /></div>
    </div>
  );
}
