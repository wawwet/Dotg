import { useState } from "preact/hooks";
import { html } from "../ui.js";
import { MainSidNavItem } from "./item.js";
import { MainSidNavSessions } from "./sessions.js";
import { MainSidNavIcon } from "./icons.js";
import { useMainSidNavSlide } from "./motion.js";

// The retired Motion action was the old workspace board; it is removed.
// New side chat remains disabled in the source, and Connect stays the hint for
// external services; this component never fabricates feature routes.
export const mainSidNavPrimary = Object.freeze([
  { id: "files", label: "Files" },
  { id: "generations", label: "Generations" },
  { id: "skills", label: "Skills" },
  { id: "workflow", label: "Workflow" },
  { id: "new-side-chat", label: "New side chat", disabled: true },
]);

function MainSidNavGroup({ items, actions, selected }) {
  return html`<div class="mainsidnav-group">
    ${items.map((item) => html`<${MainSidNavItem} key=${item.id} item=${item}
      selected=${selected === item.id}
      onSelect=${item.id === "workflow" ? () => location.assign("/workflow/") : actions?.[item.id]} />`)}
  </div>`;
}

// One Krea-structured navigation for the desktop Sidebar and the mobile Menu.
// The viewport scrolls; the group retains its auto margins so it centres
// when short and naturally starts at the top when expanded beyond the viewport.
export function mainsidnav({ actions, selected = "", bots = [], selectedSession = "", onSession }) {
  const [expanded, setExpanded] = useState(false);
  const extraRef = useMainSidNavSlide(expanded);
  return html`<nav class="mainsidnav" data-component="mainsidnav" aria-label="Main navigation">
    <div class="mainsidnav-inner">
      <${MainSidNavGroup} items=${mainSidNavPrimary} actions=${actions} selected=${selected} />
      <button type="button" class="mainsidnav-expand" aria-expanded=${expanded}
        aria-controls="mainsidnav-extra" onClick=${() => setExpanded((x) => !x)}>
        <${MainSidNavIcon} name="more" />${expanded ? "Show less" : "Show more"}
      </button>
      <div id="mainsidnav-extra" class="mainsidnav-extra" ref=${extraRef}
        data-expanded=${expanded ? "true" : "false"} aria-hidden=${!expanded}
        inert=${!expanded || undefined}>
        <${MainSidNavSessions} expanded=${expanded} bots=${bots}
          selectedSession=${selectedSession} onSession=${onSession} />
      </div>
    </div>
  </nav>`;
}

