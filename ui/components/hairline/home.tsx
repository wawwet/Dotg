// Hairline apps/site chrome and hero structure, wired to DotG's own routes.
// Copyright (c) 2026 Lucas Marques. MIT; see license.txt.
import type { CSSProperties, ReactNode } from "react";
import { Assembly } from "./assembly.js";

const at = (i: number) => ({ "--i": i }) as CSSProperties;

export function HairlineHome({ children }: { children: ReactNode }) {
  return (
    <div className="hairline-home">
      <header className="hairline-topbar">
        <a href="#/home" className="hairline-wordmark">DotG</a>
        <nav aria-label="Workspace">
          <a href="#/chat">Chat</a>
          <a href="#/skills">Skills</a>
          <a href="#/apps">Apps</a>
          <a href="#/settings">Settings</a>
        </nav>
      </header>
      <section className="hairline-content" aria-labelledby="dotg-title">
        <div className="hairline-hero">
          <h1 id="dotg-title" style={at(0)}>Work that comes <em>together.</em></h1>
          <p className="hairline-sub" style={at(1)}>A workspace for your agents, ideas, and creative projects.</p>
          <div className="hairline-actions" style={at(2)}>
            <button className="btn" type="button" onClick={() => {
              const target = document.querySelector<HTMLElement>(".home-composer");
              target?.scrollIntoView({ block: "start" });
              target?.querySelector<HTMLElement>("textarea, [contenteditable=true]")?.focus({ preventScroll: true });
            }}>Write a prompt</button>
            <a className="btn primary" href="#/chat">Open chat</a>
          </div>
          <div className="hairline-art" style={at(3)}><Assembly /></div>
        </div>
        {children}
      </section>
    </div>
  );
}
