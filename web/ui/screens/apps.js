// 「应用与技能」页（头像菜单 › 应用与技能）：「应用」标签把常用应用连上，机器人就能替你读写其中的内容；
// 「技能」标签是技能库（components/skills.js），只展示和导航，安装在对话里完成。
// 集成目录还展示参考设计的品牌标志：仅内置连接器能实际连接，其余仅供识别、不可发起假授权。已有 10 个原生连接器、自定义 MCP 和技能流程保持原样。
// 页面和发现页同一种结构：占满主区、内容列居中、顶上一条通栏的拖动区。连接、管理、自定义连接器都是弹窗（components/app-dialogs.js）。
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { html, Button, Icon, Menu, Seg, Skeleton, Spinner } from "../components/ui.js";
import { SkillsPanel } from "../components/skills.js";
import { loadLibrary, libraryNow, matchesSkill } from "../lib/skill-library.js";
import { IntegrationMark } from "../components/integration-mark.js";
import { ATTENTION, appsStore, builtinMethod, builtinName, loadApps, matchesApp, methodLabel, openConnect, openCustom, openManage, orderCatalog, stateText, stateTone } from "../lib/apps.js";
import { toast, useStore } from "../lib/store.js";
import { fillChat } from "../lib/usage.js";
import { has, t, useLang } from "../lib/i18n.js";
import { frontendOnly } from "../lib/runtime.js";

/** 卡片上的状态：已连接（多个账号时带数量）、或者要处理的状态带一个提醒点 */
function CardState({ view }) {
  const attention = ATTENTION.includes(view.state);
  const tools = view.accounts.reduce((n, a) => Math.max(n, a.tools), 0);
  // 内置应用：已连接 + 账号名（多个账号时是数量）；自定义连接器：已连接 + 工具数；其余是状态
  const text = view.state !== "connected" || view.custom ? stateText(view.state, tools) : view.accounts.length > 1 ? t("apps.card.connectedAccounts", { n: view.accounts.length }) : `${t("apps.state.connected")}${view.accounts[0]?.label ? ` · ${view.accounts[0].label}` : ""}`;
  return html`<span className=${`apps-state ${stateTone(view.state)}`}>${attention && html`<span className="dot warn"></span>`}${view.state === "testing" && html`<${Spinner} />`}${text}</span>`;
}

/** Krea-style compact rows keep the existing Dotg connection and management actions. */
function BuiltinCard({ entry, view, lang, reference }) {
  const name = builtinName(entry, lang);
  const linked = !!(view && view.accounts.length > 0);
  const open = () => (linked ? openManage(entry.id) : openConnect(entry.id));
  const action = t(linked ? "apps.card.manage" : "apps.card.connect");
  return html`<div className="apps-card" role="group" aria-label=${name}>
    <button type="button" className="apps-card-main" disabled=${frontendOnly} onClick=${open} aria-label=${action + " " + name}>
      <${IntegrationMark} app=${entry.id} name=${name} />
      <span className="apps-card-info">
        <span className="apps-card-name">${name}</span>
        <span className="apps-card-desc">${reference?.description || (has(`apps.catalog.${entry.id}.desc`) ? t(`apps.catalog.${entry.id}.desc`) : methodLabel(builtinMethod(entry)))}</span>
      </span>
    </button>
    <button type="button" className="apps-card-action" disabled=${frontendOnly} onClick=${open} title=${action + " " + name} aria-label=${action + " " + name}>
      ${linked ? html`<${Icon} name="check" size="md" />` : html`<${Icon} name="plus" size="md" />`}
    </button>
    ${linked && html`<span className="apps-card-status"><${CardState} view=${view} /></span>`}
  </div>`;
}

function CustomCard({ view }) {
  const c = view.config || {};
  const open = () => openManage(view.key);
  return html`<div className="apps-card" role="group" aria-label=${view.name}>
    <button type="button" className="apps-card-main" disabled=${frontendOnly} onClick=${open} aria-label=${t("apps.card.manage") + " " + view.name}>
      ${view.iconDataUrl ? html`<span className="apps-mark branded" aria-hidden="true"><img src=${view.iconDataUrl} alt="" draggable="false" /></span>` : html`<${IntegrationMark} name=${view.name} />`}
      <span className="apps-card-info">
        <span className="apps-card-name">${view.name}</span>
        <span className="apps-card-desc">${view.description || (t(c.transport === "stdio" ? "apps.custom.type.local" : "apps.custom.type.remote") + " · " + methodLabel(view.accounts[0]?.method || "none"))}</span>
      </span>
    </button>
    <button type="button" className="apps-card-action" disabled=${frontendOnly} onClick=${open} title=${t("apps.card.manage")} aria-label=${t("apps.card.manage") + " " + view.name}><${Icon} name="check" size="md" /></button>
    <span className="apps-card-status"><${CardState} view=${view} /></span>
  </div>`;
}

function Skeletons() {
  return html`<div className="apps-krea-grid">${[0, 1, 2, 3, 4, 5].map((i) => html`<div key=${i} className="apps-card apps-card-skeleton"><${Skeleton} w="42px" h="42px" /><span className="apps-card-info"><${Skeleton} w="45%" /><${Skeleton} w="82%" /></span></div>`)}</div>`;
}

/** Visual grouping from the supplied DOM. Missing backend connectors remain display-only. */
const INTEGRATION_SECTIONS = [
  {
    "title": "Productivity",
    "rows": [
      {
        "id": "krea",
        "name": "KREA",
        "description": "Control how the agent uses built-in tools"
      },
      {
        "id": "linear",
        "name": "Linear",
        "description": "Search, create, and update issues, projects, and comments in Linear."
      },
      {
        "id": "notion",
        "name": "Notion",
        "description": "Search and read pages and databases in your Notion workspace."
      },
      {
        "id": "airtable",
        "name": "Airtable",
        "description": "Search, read, and update records, tables, and bases in Airtable, and read record comments."
      },
      {
        "id": "google-docs",
        "name": "Google Docs",
        "description": "Create, read, and edit documents in Google Docs."
      },
      {
        "id": "google-sheets",
        "name": "Google Sheets",
        "description": "Read, write, and update spreadsheets in Google Sheets."
      }
    ]
  },
  {
    "title": "Communication",
    "rows": [
      {
        "id": "slack",
        "name": "Slack",
        "description": "Search messages, read channels, threads, and DMs, and send messages in your Slack workspace."
      },
      {
        "id": "gmail",
        "name": "Gmail",
        "description": "Search, read, draft, and send email in Gmail."
      },
      {
        "id": "whatsapp",
        "name": "WhatsApp Business",
        "description": "Send messages and manage conversations through the WhatsApp Business Platform."
      },
      {
        "id": "manychat",
        "name": "ManyChat",
        "description": "Send messages to ManyChat subscribers, tag them, and read their custom fields across your chat channels."
      }
    ]
  },
  {
    "title": "Files & storage",
    "rows": [
      {
        "id": "google-drive",
        "name": "Google Drive",
        "description": "Search, read, and create files and folders in Google Drive."
      },
      {
        "id": "dropbox",
        "name": "Dropbox",
        "description": "Search, read, upload, and organize files in Dropbox."
      },
      {
        "id": "onedrive",
        "name": "Microsoft OneDrive",
        "description": "Search, read, upload, and manage files in Microsoft OneDrive."
      },
      {
        "id": "box",
        "name": "Box",
        "description": "Search, read, upload, and share files and folders in Box."
      },
      {
        "id": "frameio",
        "name": "Frame.io",
        "description": "Search assets, and create assets, projects, and comments in Frame.io."
      }
    ]
  },
  {
    "title": "Marketing & social",
    "rows": [
      {
        "id": "pinterest",
        "name": "Pinterest",
        "description": "Manage Pinterest ad campaigns, ad groups, ads, catalogs, boards, and pins, and pull performance reporting."
      },
      {
        "id": "arena",
        "name": "Are.na",
        "description": "Browse and manage Are.na channels and blocks, search public content, and organize research."
      },
      {
        "id": "meta",
        "name": "Meta Ads",
        "description": "Create and manage Meta (Facebook & Instagram) ad campaigns, ad sets, ads, creatives, audiences, and performance insights."
      },
      {
        "id": "youtube",
        "name": "YouTube",
        "description": "Search videos, manage playlists, and upload to your YouTube channel."
      },
      {
        "id": "tiktok",
        "name": "TikTok Ads",
        "description": "Create and manage TikTok ad campaigns, ad groups, and ads, and pull performance reporting."
      }
    ]
  },
  {
    "title": "Developer",
    "rows": [
      {
        "id": "webflow",
        "name": "Webflow",
        "description": "Update designs, components, styles, pages, assets, and CMS content in Webflow."
      },
      {
        "id": "github",
        "name": "GitHub",
        "description": "Search, read, and manage issues, pull requests, and repositories on GitHub."
      },
      {
        "id": "supabase",
        "name": "Supabase",
        "description": "Query and manage data in your Supabase project."
      },
      {
        "id": "figma",
        "name": "Figma",
        "description": "Read Figma files, nodes, components, styles, and variables, export images, and manage comments."
      }
    ]
  }
];
const REF_IDS = new Set(INTEGRATION_SECTIONS.flatMap((section) => section.rows.map((item) => item.id)));
const matchesReference = (item, query) => !query.trim() || (item.name + " " + item.description).toLowerCase().includes(query.trim().toLowerCase());

/** Reference-only entries never pretend to have an OAuth/MCP connector. */
function ReferenceCard({ item }) {
  const info = "No built-in connector is configured for this integration";
  return html`<div className="apps-card apps-reference-only" role="group" aria-label=${item.name + ". " + info}>
    <button type="button" className="apps-card-main" disabled title=${info} aria-label=${item.name + ". " + info}>
      <${IntegrationMark} app=${item.id} name=${item.name} />
      <span className="apps-card-info">
        <span className="apps-card-name">${item.name}</span>
        <span className="apps-card-desc">${item.description}</span>
      </span>
    </button>
    ${item.id !== "krea" && html`<button type="button" className="apps-card-action" disabled title=${info} aria-label=${info}><${Icon} name="plus" size="md" /></button>`}
  </div>`;
}

const filterPill = (on, label, n, onClick) => html`<button type="button" role="radio" aria-checked=${on} className=${`skill-pill${on ? " on" : ""}`} onClick=${onClick}>${label}<span className="skill-pill-n">${n}</span></button>`;

/**
 * 「应用与技能」页：顶上标题、说明和同时搜应用和技能的搜索框，下面「应用 {n} | 技能 {n}」两个标签（默认「应用」）。
 * 地址：#/apps（应用）、#/apps/connected（应用 · 已连接）、#/skills（技能）。两个标签各自保留筛选和滚动位置。
 * 搜索时两个标签的数量变成命中数，自动停在命中多的标签（一样多时不动）；用户手动切过就不再自动跳，直到清空。
 * 搜索时筛选临时回到「全部」，清空后恢复原来的标签、筛选和滚动位置。
 */
export function AppsScreen({ initialTab = "all", bot }) {
  const lang = useLang();
  const s = useStore(appsStore);
  const [tab, setTab] = useState(initialTab === "skills" ? "skills" : initialTab === "custom" ? "plugins" : "apps");
  const navRef = useRef(null);
  const skillMenuAnchor = useRef(null);
  const [skillMenuOpen, setSkillMenuOpen] = useState(false);
  const [navPill, setNavPill] = useState({ left: 0, width: 99 });
  const [filter, setFilter] = useState(initialTab === "connected" ? "connected" : "all");
  const [q, setQ] = useState("");
  const [category, setCategory] = useState("all");
  const [author, setAuthor] = useState("");
  const [lib, setLib] = useState(libraryNow);
  const [libError, setLibError] = useState(false);
  const scroller = useRef(null);
  const searchBox = useRef(null);
  const scrolls = useRef({ apps: 0, skills: 0, plugins: 0 });
  const restoreTo = useRef(null);
  /** 开始搜索前的样子（清空后恢复）；manual：搜索期间用户手动切过标签 */
  const before = useRef(null);
  const manual = useRef(false);
  useEffect(() => {
    loadApps();
    // 测试、授权在后台变化（测试中 → 已连接）：停在这一页时隔一会儿取一次
    const timer = setInterval(loadApps, 15_000);
    return () => clearInterval(timer);
  }, []);
  const readLibrary = () => {
    setLibError(false);
    loadLibrary().then(setLib, () => setLibError(true));
  };
  useEffect(readLibrary, []);
  // 地址变了（头像菜单、机器人设置的「浏览技能库」、前进后退）：停到对应的标签
  useEffect(() => {
    if (initialTab === "skills") show("skills");
    else if (initialTab === "custom") show("plugins");
    else {
      show("apps");
      setFilter(initialTab === "connected" ? "connected" : "all");
    }
  }, [initialTab]);
  // / 或 ⌘F（Ctrl+F）聚焦搜索框
  useEffect(() => {
    const key = (e) => {
      const typing = e.target && (e.target.tagName === "INPUT" || e.target.tagName === "TEXTAREA" || e.target.isContentEditable);
      const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? e.metaKey : e.ctrlKey;
      if ((e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) || (mod && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "f")) {
        if (document.querySelector(".scrim:not([hidden])")) return;
        e.preventDefault();
        searchBox.current?.focus();
        searchBox.current?.select();
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  // Match Krea's 150ms moving pill using measured tab widths, not guessed offsets.
  useLayoutEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const measure = () => {
      const active = nav.querySelector('[aria-current="page"]');
      if (!active) return;
      const next = { left: active.offsetLeft, width: active.offsetWidth };
      setNavPill((prev) => prev.left === next.left && prev.width === next.width ? prev : next);
    };
    measure();
    const observer = typeof ResizeObserver !== "undefined" ? new ResizeObserver(measure) : null;
    observer?.observe(nav);
    window.addEventListener("resize", measure);
    return () => { observer?.disconnect(); window.removeEventListener("resize", measure); };
  }, [tab]);

  // 切标签后回到这个标签上次的滚动位置
  useLayoutEffect(() => {
    if (restoreTo.current === null || !scroller.current) return;
    scroller.current.scrollTop = restoreTo.current;
    restoreTo.current = null;
  });

  /** 切到某个标签（记下当前标签的滚动位置）；byUser：用户点的，写进地址，搜索期间不再自动跳 */
  const show = (next, byUser = false) => {
    setSkillMenuOpen(false);
    setTab((cur) => {
      if (cur !== next) {
        scrolls.current[cur] = scroller.current?.scrollTop ?? 0;
        restoreTo.current = scrolls.current[next] ?? 0;
      }
      return next;
    });
    if (!byUser) return;
    if (q.trim()) manual.current = true;
    const want = next === "skills" ? "#/skills" : next === "plugins" ? "#/apps/custom" : filter === "connected" ? "#/apps/connected" : "#/apps";
    if (location.hash !== want) location.hash = want.slice(1);
  };
  const onSearch = (v) => {
    const was = !!q.trim();
    const now = !!v.trim();
    if (!was && now) {
      before.current = { tab, filter, category, author, scrolls: { ...scrolls.current, [tab]: scroller.current?.scrollTop ?? 0 } };
      manual.current = false;
      setFilter("all");
      setCategory("all");
      setAuthor("");
    }
    setQ(v);
    if (was && !now) restore();
  };
  const restore = () => {
    const b = before.current;
    before.current = null;
    manual.current = false;
    if (!b) return;
    scrolls.current = b.scrolls;
    setFilter(b.filter);
    setCategory(b.category);
    setAuthor(b.author);
    setTab(b.tab);
    restoreTo.current = b.scrolls[b.tab] ?? 0;
  };
  const clearSearch = () => {
    setQ("");
    restore();
  };

  const viewOf = (key) => s.apps.find((a) => a.key === key);
  const builtin = useMemo(() => orderCatalog(s.catalog, lang), [s.catalog, lang]);
  const custom = s.apps.filter((a) => a.custom);
  const linked = (e) => {
    const v = viewOf(e.id);
    return !!(v && v.accounts.length);
  };
  const hitBuiltin = builtin.filter((e) => matchesApp(q, { entry: e, view: viewOf(e.id), lang }));
  const hitCustom = custom.filter((v) => matchesApp(q, { entry: null, view: v, lang }));
  const connectedOnly = filter === "connected";
  const customOnly = tab === "plugins";
  const shownBuiltin = customOnly ? [] : connectedOnly ? hitBuiltin.filter(linked) : hitBuiltin;
  const shownCustom = connectedOnly && !customOnly ? hitCustom.filter((v) => v.enabled) : hitCustom;
  const referenceMatches = INTEGRATION_SECTIONS.flatMap((group) => group.rows).filter((item) => !builtin.some((e) => e.id === item.id) && matchesReference(item, q));
  const allCount = hitBuiltin.length + hitCustom.length + referenceMatches.length;
  const connectedCount = hitBuiltin.filter(linked).length + hitCustom.filter((v) => v.enabled).length;
  const searching = !!q.trim();
  const skillHits = lib ? lib.skills.filter((x) => matchesSkill(x, q, lib)).length : 0;
  const appsN = s.loaded ? allCount : "—";
  const skillsN = libError ? "—" : lib ? skillHits : "…";
  // 搜索时自动停在命中多的标签（一样多时不动；手动切过就不跳）
  useEffect(() => {
    if (customOnly || !searching || manual.current || !s.loaded || !lib) return;
    if (allCount > skillHits && tab !== "apps") show("apps");
    else if (skillHits > allCount && tab !== "skills") show("skills");
  }, [q, allCount, skillHits, s.loaded, !!lib]);
  const full = s.customCount >= s.maxCustom;
  const nothing = !shownBuiltin.length && !shownCustom.length && (connectedOnly || !referenceMatches.length);
  const bothEmpty = tab !== "plugins" && searching && !allCount && !skillHits && !!lib;
  const grouped = INTEGRATION_SECTIONS.map((group) => ({
    ...group,
    items: group.rows.map((reference) => ({
      reference,
      native: shownBuiltin.find((entry) => entry.id === reference.id),
      known: builtin.some((entry) => entry.id === reference.id),
    })).filter(({ reference, native, known }) => native || (!connectedOnly && !known && matchesReference(reference, q))),
  })).filter((group) => group.items.length > 0);
  const other = shownBuiltin.filter((entry) => !REF_IDS.has(entry.id));

  // Every action enters the existing per-bot skill workflow; never creates
  // a competing skills store or pretends the static Cloudflare preview has one.
  const skillAction = (kind) => {
    setSkillMenuOpen(false);
    if (frontendOnly) {
      toast("Connect the Dotg backend to create or import skills.", "warn");
      return;
    }
    if (!bot?.id) {
      toast("Open a bot first to create or import a skill.", "warn");
      return;
    }
    if (kind === "zip") {
      location.hash = `/bot/${encodeURIComponent(bot.id)}/settings/skills`;
    } else if (kind === "github") {
      fillChat(bot.id, "Install this skill for me: https://github.com/");
    } else {
      fillChat(bot.id, "Help me create a new skill. ");
    }
  };

  return html`<section className="discover apps" data-screen="apps" ref=${scroller}>
    <header className="discover-head apps-krea-header">
      <div className="apps-krea-heading">
        <div className="apps-krea-heading-copy">
          <h1>Skills & Integrations</h1>
          <p>Automate your workflow with connected apps and custom skills.</p>
        </div>
        ${tab === "skills" ? html`<div className="apps-krea-skill-create-wrap">
          <button type="button" className="btn primary apps-krea-create apps-krea-new-skill"
            ref=${skillMenuAnchor} aria-haspopup="menu" aria-expanded=${skillMenuOpen}
            onClick=${() => setSkillMenuOpen((v) => !v)}
            onKeyDown=${(e) => { if (e.key === "ArrowDown" && !skillMenuOpen) { e.preventDefault(); setSkillMenuOpen(true); } }}>
            New skill <${Icon} name="chevDown" size="md" />
          </button>
          ${skillMenuOpen && html`<${Menu} anchor=${skillMenuAnchor.current} align="right"
            width=${208} class="apps-krea-new-skill-menu" label="New skill"
            onClose=${() => setSkillMenuOpen(false)} items=${[
              { label: "Create new skill", icon: "skillNew", onSelect: () => skillAction("create") },
              { label: "Import skill", icon: "skillUpload", onSelect: () => skillAction("zip") },
              { label: "Import from GitHub", icon: "github", onSelect: () => skillAction("github") },
            ]} />`}
        </div>` : html`<button type="button" className="btn primary apps-krea-create" disabled=${full}
          title=${full ? t("apps.limit", { max: s.maxCustom }) : undefined} onClick=${() => openCustom()}>
          New integration <${Icon} name="plus" size="md" />
        </button>`}
      </div>
      <nav className="apps-krea-nav" ref=${navRef} aria-label="Skills and Integrations">
        <span aria-hidden="true" className="apps-krea-pill" style=${{ width: navPill.width, transform: "translateX(" + navPill.left + "px)" }}></span>
        <a href="#/apps" aria-current=${tab === "apps" ? "page" : undefined} onClick=${(e) => { e.preventDefault(); show("apps", true); }}>Integrations</a>
        <a href="#/skills" aria-current=${tab === "skills" ? "page" : undefined} onClick=${(e) => { e.preventDefault(); show("skills", true); }}>Skills</a>
        <a href="#/apps/custom" aria-current=${tab === "plugins" ? "page" : undefined} onClick=${(e) => { e.preventDefault(); show("plugins", true); }}>Plugins</a>
      </nav>
    </header>
    <label className="apps-krea-search">
      <span className="sr-only">Search ${tab === "skills" ? "skills" : tab === "plugins" ? "plugins" : "integrations"}</span>
      <${Icon} name="search" size="md" />
      <input type="search" ref=${searchBox} placeholder=${"Search " + (tab === "skills" ? "skills" : tab === "plugins" ? "plugins" : "integrations")}
        aria-label=${"Search " + (tab === "skills" ? "skills" : tab === "plugins" ? "plugins" : "integrations")} value=${q} onInput=${(e) => onSearch(e.target.value)} />
    </label>
    ${bothEmpty && html`<div className="page-empty skill-empty">
      <h2>${t("skills.empty.title", { query: q.trim() })}</h2><p>${t("skills.empty.body")}</p><${Button} onClick=${clearSearch}>${t("skills.empty.clear")}<//>
    </div>`}
    ${!bothEmpty && tab === "skills" && html`<div className="apps-krea-content">
      <${SkillsPanel} lib=${lib} error=${libError} onRetry=${readLibrary} q=${q} category=${category}
        onCategory=${setCategory} author=${author} onAuthor=${(id) => { setAuthor(id); if (id) setCategory("all"); }} onClearSearch=${clearSearch} />
    </div>`}
    ${!bothEmpty && tab !== "skills" && html`<div className="apps-krea-content">
      ${connectedOnly && !customOnly && html`<div className="apps-krea-filter">
        ${filterPill(false, t("apps.tab.all"), allCount, () => { setFilter("all"); location.hash = "/apps"; })}
        ${filterPill(true, t("apps.tab.connected"), connectedCount, () => setFilter("connected"))}
      </div>`}
      ${!s.loaded && !s.error && html`<section className="discover-sec"><h2 className="discover-part">Productivity</h2><${Skeletons} /></section>`}
      ${!s.loaded && s.error && html`<div className="apps-empty"><p>${t("apps.loadFailed")}</p><${Button} onClick=${loadApps}>${t("apps.fix.retry")}<//></div>`}
      ${s.loaded && html`
        ${full && html`<p className="hint">${t("apps.limit", { max: s.maxCustom })}</p>`}
        ${!customOnly && grouped.map((group) => html`<section className="discover-sec" key=${group.title} aria-label=${group.title}>
          <h2 className="discover-part">${group.title}</h2>
          <div className="apps-krea-grid">${group.items.map(({ reference, native }) => native ? html`<${BuiltinCard} key=${reference.id} entry=${native} reference=${reference} view=${viewOf(native.id)} lang=${lang} />` : html`<${ReferenceCard} key=${reference.id} item=${reference} />`)}</div>
        </section>`)}
        ${!customOnly && other.length > 0 && html`<section className="discover-sec" aria-label="Other">
          <h2 className="discover-part">Other</h2><div className="apps-krea-grid">${other.map((e) => html`<${BuiltinCard} key=${e.id} entry=${e} view=${viewOf(e.id)} lang=${lang} />`)}</div>
        </section>`}
        ${shownCustom.length > 0 && html`<section className="discover-sec" aria-label="Custom MCP">
          <h2 className="discover-part">${customOnly ? "Plugins" : t("apps.mine")}</h2>
          <div className="apps-krea-grid">${shownCustom.map((v) => html`<${CustomCard} key=${v.key} view=${v} />`)}</div>
        </section>`}
        ${customOnly && !shownCustom.length && html`<div className="page-empty">
          <h2>${t("apps.mine")}</h2>
          <p>${searching ? t("apps.searchEmpty") : t("apps.customEmpty")}</p>
          <${Button} disabled=${full} onClick=${() => openCustom()}>${t("apps.addCustom")}<//>
        </div>`}
        ${!customOnly && nothing && searching && html`<div className="apps-empty"><p>${t("apps.searchEmpty")}</p>
          <${Button} disabled=${full} onClick=${() => openCustom()}>${t("apps.addCustom")}<//></div>`}
        ${!customOnly && nothing && !searching && connectedOnly && html`<div className="page-empty">
          <h2>${t("apps.connectedEmpty")}</h2>
          <${Button} onClick=${() => { setFilter("all"); location.hash = "/apps"; }}>${t("apps.goConnect")}<//>
        </div>`}
      `}
    </div>`}
  </section>`;
}
