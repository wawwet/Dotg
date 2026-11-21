import { useState } from "preact/hooks";
import { html } from "../ui.js";
import { MainSidNavItem } from "./item.js";
import { useMainSidNavSlide } from "./motion.js";

// Order and wording are exactly the provided navigation snapshot.
// New side chat is disabled in the source, and Connect stays the hint for
// external services; this component never fabricates feature routes.
export const mainSidNavPrimary = Object.freeze([
  { id: "files", label: "Files" },
  { id: "generations", label: "Generations" },
  { id: "motion", label: "Motion" },
  { id: "skills", label: "Skills" },
  { id: "new-side-chat", label: "New side chat", disabled: true },
]);

export const mainSidNavExtra = Object.freeze([
  { id: "image", label: "Image" },
  { id: "video", label: "Video" },
  { id: "enhancer", label: "Enhancer" },
  { id: "realtime", label: "Realtime" },
  { id: "edit", label: "Edit" },
  { id: "node-editor", label: "Node Editor" },
  { id: "pinterest", label: "Pinterest", hint: "Connect" },
  { id: "are-na", label: "Are.na", hint: "Connect" },
]);

function MainSidNavGroup({ items, actions, selected }) {
  return html`<div class="mainsidnav-group">
    ${items.map((item) => html`<${MainSidNavItem} key=${item.id} item=${item}
      selected=${selected === item.id}
      onSelect=${actions?.[item.id]} />`)}
  </div>`;
}

// One Krea-structured navigation for the desktop Sidebar and the mobile Menu.
// The viewport scrolls; the group retains its auto margins so it centres
// when short and naturally starts at the top when expanded beyond the viewport.
export function mainsidnav({ actions, selected = "" }) {
  const [expanded, setExpanded] = useState(false);
  const extraRef = useMainSidNavSlide(expanded);
  return html`<nav class="mainsidnav" data-component="mainsidnav" aria-label="Main navigation">
    <div class="mainsidnav-inner">
      <${MainSidNavGroup} items=${mainSidNavPrimary} actions=${actions} selected=${selected} />
      <button type="button" class="mainsidnav-expand" aria-expanded=${expanded}
        aria-controls="mainsidnav-extra" onClick=${() => setExpanded((x) => !x)}>
        ${expanded ? "Show less" : "Show more"}
      </button>
      <div id="mainsidnav-extra" class="mainsidnav-extra" ref=${extraRef}
        data-expanded=${expanded ? "true" : "false"} aria-hidden=${!expanded}
        inert=${!expanded || undefined}>
        <${MainSidNavGroup} items=${mainSidNavExtra} actions=${actions} selected=${selected} />
      </div>
    </div>
  </nav>`;
}

