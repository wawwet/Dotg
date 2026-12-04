// 技能的界面都在这一个文件里：浏览的目录、机器人自己的列表、只读详情、对话里的两张卡。
import { useEffect, useMemo, useRef, useState } from "react";
import { html, Button, Icon, Popover, Seg, Sheet, Skeleton, Spinner, Tabs } from "./ui.js";
import { Switch } from "./switch.js";
import { api, uploadSkillZip } from "../lib/api.js";
import { confirmSheet, failed, saved, toast, useStore } from "../lib/store.js";
import { getLang, has, t, useLang } from "../lib/i18n.js";
import { fold } from "../lib/text-fold.js";
import { copyExample, fillChat, installedExample, loadBotSkills, readyToast, setBotSkills, useBotSkills } from "../lib/usage.js";
import { authorName, avatarFailed, avatarKnown, avatarLoaded, avatarSrc, categoryName, copyText, initialOf, installPrompt, matchesSkill, openExternal, repoUrl, skillText } from "../lib/skill-library.js";
import { CHIPS, LIST_FOLD_AT, LIST_SEARCH_AT, chipCounts, closeSkillDetail, inChip, kindOf, manageMySkills, matches, openSkillDetail, sendChatTo, skillDetail, skillsFilter, sortSkills } from "../lib/my-skills.js";
import { mineState, useTaskCard } from "./task-card.js";
// 「应用与技能」页的「技能」标签（screens/apps.js 里切换）：分类胶囊 → 按分类分节的两列列表 → 第三方声明；
// 点一行开右侧半屏的详情，悬停头像或作者标签出作者浮层。文案在 ui/locales/<语言>/skills.js，清单见 lib/skill-library.js。
/** 打开 GitHub：浏览器打不开时把地址复制下来 */
export function openGithub(url) {
  if (openExternal(url)) return;
  copyText(url).catch(() => undefined);
  toast(t("skills.toast.openFailed", { url }), "err");
}

/**
 * 作者头像：先显示作者首字母（白字彩色底，底色按作者固定），图片在后台读，读到后原位淡入（尺寸不变，卡片不跳动）；
 * 读不到或一直没读到就一直是首字母，不出现空灰块或破图。读到过的（本机有存）直接显示图片，不先闪首字母。
 * 列表里进入可视区域才去读。
 */
export function SkillAvatar({ author, big }) {
  const ref = useRef(null);
  const id = author.id;
  // idle 还没进入可视区域 · loading 在读 · ok 读到了 · known 本机读到过、直接显示 · fail 读不到
  const [state, setState] = useState(() => (avatarKnown(id) ? "known" : avatarFailed(id) ? "fail" : "idle"));
  useEffect(() => {
    if (state !== "idle") return;
    const el = ref.current;
    if (!el || typeof IntersectionObserver === "undefined") return setState("loading");
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) {
        io.disconnect();
        setState("loading");
      }
    });
    io.observe(el);
    return () => io.disconnect();
  }, [state, id]);
  // 本机读到过、却没马上出来（本机那份被清掉了，正在重新读）：先显示首字母，读到后照常淡入
  useEffect(() => {
    if (state !== "known") return;
    const timer = setTimeout(() => setState((v) => (v === "known" ? "loading" : v)), 400);
    return () => clearTimeout(timer);
  }, [state]);
  // 读不到的：网络恢复后再试一次
  useEffect(() => {
    if (state !== "fail") return;
    const retry = () => setState("loading");
    window.addEventListener("online", retry);
    return () => window.removeEventListener("online", retry);
  }, [state]);
  // 一打开就是本机读到过的：图片直接显示，不做淡入
  const instant = useRef(state === "known");
  const done = (ok) => {
    avatarLoaded(id, ok);
    if (state === "loading") instant.current = false;
    setState(ok ? "ok" : "fail");
  };
  const shown = state === "known" || state === "ok";
  return html`<span className=${`skill-avatar${big ? " big" : ""}${shown && instant.current ? " instant" : ""}`} ref=${ref} role="img" aria-label=${t("skills.author.avatar", { name: authorName(author) })}
    style=${{ "--skill-tone": `var(--skill-tone-${author.tone || 1})` }}>
    ${!shown && html`<span className="skill-avatar-initial" aria-hidden="true">${initialOf(author)}</span>`}
    ${state !== "idle" && state !== "fail" && html`<img src=${avatarSrc(id)} alt="" className=${shown ? "on" : ""} draggable="false" onLoad=${() => done(true)} onError=${() => done(false)} />`}
  </span>`;
}

/**
 * Every skill receives its own colorful editorial cover, independent of its
 * author's GitHub avatar. Stable hash + curated palettes keep artwork varied
 * without network requests, downloaded images, or persistent random state.
 * Author photos are still used in author cards and hover profiles.
 */
const COVER_PALETTES = [
  ["#4d7af6", "#95cdfa", "#c9d0fb", "#e5faff", "#3545c5"],
  ["#5679d8", "#b1a5ef", "#f5b4d6", "#f5ecff", "#433ab1"],
  ["#725fe6", "#ad7df4", "#ffd0e2", "#fff0f7", "#6e3fbc"],
  ["#b57790", "#d29fad", "#ead1d8", "#ffe9d6", "#a34872"],
  ["#4391a2", "#92cbac", "#deeacb", "#f7ffe9", "#176777"],
  ["#43613a", "#8eac67", "#99ace2", "#f4ffe0", "#3f5e82"],
  ["#4b71a4", "#3e8ada", "#c7d9f9", "#defaff", "#1e438e"],
  ["#f2ac7e", "#f37d8a", "#db9ecf", "#fff4d7", "#a43e72"],
  ["#75b0bf", "#8ddad5", "#d0f2d7", "#efffff", "#287c89"],
  ["#6b65a8", "#aa96cd", "#f0cbbf", "#ffefd3", "#57457f"],
  ["#c68c55", "#ecc28b", "#e7aec3", "#fff4cd", "#a46c64"],
  ["#40578f", "#5789ae", "#a2cdbf", "#e3ffec", "#283d78"],
];
const COVER_FORMS = [
  ["M-18 73 C5 14 42 -5 77 29 S117 85 116 106 L-18 106Z", "M-10 59 C28 22 48 58 111 -12"],
  ["M-15 30 C26 9 57 40 110 -1 L110 105 C69 78 39 115 -15 81Z", "M-12 87 C34 42 78 42 119 5"],
  ["M-10 11 C39 66 67 -15 111 51 L111 111 L-10 111Z", "M10 -12 C18 40 62 67 109 75"],
  ["M-21 69 C12 61 20 -10 55 17 S71 100 120 27 L120 112 L-21 112Z", "M-5 31 Q54 -26 111 42"],
  ["M-18 19 C19 -13 47 23 69 52 S94 90 119 58 L119 111 L-18 111Z", "M-8 101 C21 28 71 25 116 12"],
  ["M-20 51 C25 89 49 -10 90 5 S112 72 119 107 L-20 107Z", "M-2 -15 C39 10 36 82 112 102"],
];

function coverSeed(key) {
  let h = 2166136261;
  for (const char of String(key || "")) {
    h = Math.imul(h ^ char.codePointAt(0), 16777619);
  }
  return h >>> 0;
}

export function SkillCover({ skill, big = false }) {
  const seed = coverSeed(skill.id);
  const [a, b, c, glow, shadow] = COVER_PALETTES[seed % COVER_PALETTES.length];
  const [form, stroke] = COVER_FORMS[(seed >>> 5) % COVER_FORMS.length];
  const tilt = ((seed >>> 11) % 95) - 47;
  const cx = 20 + (seed % 62);
  const cy = 19 + ((seed >>> 7) % 62);
  const r = 16 + ((seed >>> 17) % 26);
  return html`<span className=${`skill-cover${big ? " big" : ""}`} role="img"
    aria-label=${skillText(skill, "title") || skill.id}
    style=${{ "--cover-a": a, "--cover-b": b, "--cover-c": c, "--cover-glow": glow, "--cover-shadow": shadow }}>
    <svg viewBox="0 0 100 100" preserveAspectRatio="xMidYMid slice" aria-hidden="true" focusable="false">
      <ellipse cx=${cx} cy=${cy} rx=${r + 14} ry=${r} fill=${glow} opacity=".47" transform=${`rotate(${tilt} 50 50)`} />
      <path d=${form} fill=${shadow} opacity=".28" transform=${`rotate(${tilt / 3} 50 50)`} />
      <ellipse cx=${100 - cx} cy=${100 - cy} rx=${r / 1.7} ry=${r + 15} fill=${c} opacity=".6" transform=${`rotate(${-tilt} 50 50)`} />
      <path d=${stroke} fill="none" stroke=${glow} strokeWidth="15" strokeLinecap="round" opacity=".45" />
      <path d=${stroke} fill="none" stroke="#ffffff" strokeWidth="1.8" strokeLinecap="round" opacity=".66" />
      <circle cx=${77 - (seed % 27)} cy=${20 + ((seed >>> 9) % 28)} r="4" fill="#ffffff" opacity=".38" />
    </svg>
  </span>`;
}

function Marks({ s }) {
  return s.marks.slice(0, 2).map((m) => html`<span key=${m} className="skill-mark" title=${t(`skills.markTips.${m}`)} aria-label=${t("skills.markAria", { label: t(`skills.marks.${m}`), tip: t(`skills.markTips.${m}`) })} tabIndex="0">${t(`skills.marks.${m}`)}</span>`);
}

/**
 * 标签（可点）：作者昵称筛选这位作者；标记（不可点）排在后面。repo：详情里还带一个打开原仓库的「GitHub」标签
 * （列表卡片上不带：卡片右下角有「GitHub ↗」胶囊，打开技能所在的文件夹）
 */
function Tags({ s, lib, onAuthor, hover, repo = false }) {
  const a = lib.authors[s.author];
  return html`<span className="skill-tags">
    ${repo && html`<button type="button" className="skill-tag" aria-label=${t("skills.openRepoLabel", { name: s.id })} onClick=${(e) => (e.stopPropagation(), openGithub(repoUrl(s)))}>GitHub</button>`}
    <button type="button" className="skill-tag" aria-label=${t("skills.filterAuthorLabel", { name: authorName(a) })} onClick=${(e) => (e.stopPropagation(), onAuthor(a.id))}
      onMouseEnter=${(e) => hover?.enter(a, e.currentTarget)} onMouseLeave=${() => hover?.leave()}>${authorName(a)}</button>
    <${Marks} s=${s} />
  </span>`;
}

const tryLine = (s) => t("skills.tryLine", { text: skillText(s, "try") });

/**
 * Each list row shows the skill's colorful artwork; author interactions remain in the actions and detail.
 * Dotg author labels, marks, try line, GitHub and Copy remain accessible from the ··· popover.
 */
function SkillRow({ s, onOpen, onActions, actionsOpen }) {
  const stop = (fn) => (e) => {
    e.stopPropagation();
    fn(e);
  };
  return html`<div className="skill-row" tabIndex="0" role="group" data-skill=${s.id}
    aria-label=${t("skills.nameTitle", { name: s.id, title: skillText(s, "title") })}
    onClick=${(e) => onOpen(s, e.currentTarget)}
    onKeyDown=${(e) => (e.key === "Enter" || e.key === " ") && e.target === e.currentTarget && (e.preventDefault(), onOpen(s, e.currentTarget))}>
    <span className="skill-row-avatar"><${SkillCover} skill=${s} /></span>
    <span className="skill-row-text">
      <span className="skill-row-title" title=${t("skills.nameTitle", { name: s.id, title: skillText(s, "title") })}>${t("skills.nameTitle", { name: s.id, title: skillText(s, "title") })}</span>
      <span className="skill-row-sub" title=${skillText(s, "summary")}>${skillText(s, "summary")}</span>
    </span>
    <button type="button" className="skill-row-more" aria-label=${t("skills.nameTitle", { name: s.id, title: skillText(s, "title") }) + " · Skill actions"}
      aria-haspopup="dialog" aria-expanded=${actionsOpen} onClick=${stop((e) => onActions(s, e.currentTarget))}>
      <${Icon} name="more" size="md" />
    </button>
  </div>`;
}

/** Keeps Dotg's author, tags, how-to, GitHub and Copy available in the original list's actions. */
function SkillActions({ s, lib, anchor, copied, onClose, onOpen, onCopy, onAuthor, hover }) {
  const act = (fn) => () => { onClose(); fn(); };
  return html`<${Popover} anchor=${anchor} trigger=${anchor} onClose=${onClose}
    class="skill-row-action-pop" width=${300} label="Skill actions">
    <div className="skill-row-action-body">
      <p className="skill-row-action-try" title=${tryLine(s)}>${tryLine(s)}</p>
      <${Tags} s=${s} lib=${lib} onAuthor=${(id) => { onClose(); onAuthor(id); }} hover=${hover} />
      <div className="skill-row-action-buttons">
        <button type="button" className="btn sm skill-act" onClick=${act(() => onOpen(s))}>
          <${Icon} name="eye" size="xs" /> ${t("common.view")}
        </button>
        <button type="button" className="btn sm skill-act" aria-label=${t("skills.openRepoLabel", { name: s.id })} onClick=${act(() => openGithub(s.url))}>
          GitHub <${Icon} name="ext" size="xs" />
        </button>
        <button type="button" className=${"btn sm skill-act" + (copied ? " done" : "")}
          aria-label=${t("skills.copyLabel", { name: s.id })} onClick=${act(() => onCopy(s))}>
          ${copied ? t("skills.copied") : t("skills.copy")}
        </button>
      </div>
    </div>
  <//>`;
}

/** 作者浮层：悬停 300ms 出现，点头像固定；移开或 Esc 关闭 */
/** 「技能库中 {n} 个技能 · 主要分类」 */
function authorMeta(a) {
  const main = a.main.map(categoryName);
  const list = typeof Intl.ListFormat === "function" ? new Intl.ListFormat(document.documentElement.lang || undefined, { style: "narrow", type: "conjunction" }).format(main) : main.join(", ");
  return `${t("skills.author.count", { count: a.count })}${main.length ? ` · ${list}` : ""}`;
}

function AuthorPop({ pop, lib, onClose, onAuthor, hover }) {
  const a = pop.author;
  return html`<${Popover} anchor=${pop.anchor} onClose=${onClose} width=${300} keepFocus=${!pop.pinned} label=${authorName(a)} class="skill-author-pop-wrap">
    <div className="skill-author-pop" onMouseEnter=${() => hover.stay()} onMouseLeave=${() => hover.leave()}>
      <div className="skill-author-head">
        <${SkillAvatar} author=${a} big />
        <div className="skill-author-names"><strong>${authorName(a)}</strong><span>@${a.id}</span></div>
      </div>
      ${a.bio && html`<p className="skill-author-bio">${a.bio}</p>`}
      <p className="skill-author-meta">${authorMeta(a)}</p>
      <div className="skill-author-actions">
        <${Button} size="sm" onClick=${() => (onAuthor(a.id), onClose())}>${t("skills.author.only")}<//>
        <${Button} size="sm" onClick=${() => openGithub(`https://github.com/${a.id}`)}>${t("skills.author.profile")}<${Icon} name="ext" size="xs" /><//>
      </div>
      <p className="skill-author-from">${t("skills.author.from")}</p>
    </div>
  <//>`;
}

/** 作者浮层的开关：悬停 300ms 打开，离开 200ms 后关（移进浮层不关），点头像固定 */
function useAuthorHover() {
  const [pop, setPop] = useState(null);
  const timer = useRef(0);
  const clear = () => clearTimeout(timer.current);
  const hover = useMemo(() => ({
    enter(author, anchor) {
      clear();
      timer.current = setTimeout(() => setPop((p) => (p?.pinned ? p : { author, anchor, pinned: false })), 300);
    },
    leave() {
      clear();
      timer.current = setTimeout(() => setPop((p) => (p?.pinned ? p : null)), 200);
    },
    stay: clear,
    pin(author, anchor) {
      clear();
      setPop((p) => (p?.pinned && p.author.id === author.id ? null : { author, anchor, pinned: true }));
    },
  }), []);
  useEffect(() => clear, []);
  return [pop, () => (clear(), setPop(null)), hover];
}

function Section({ title, count, children }) {
  return html`<section className="skill-sec">
    <div className="skill-sec-head"><h2 className="discover-part">${title}</h2><span className="skill-sec-count">${t("skills.sectionCount", { count })}</span></div>
    <div className="skill-grid">${children}</div>
  </section>`;
}

/**
 * 「技能」标签的内容。q：页面的搜索词；category / author：分类胶囊和作者筛选（由页面保存，切标签时保留）。
 * onEmptyClear：搜索无结果时的「清空搜索」。
 */
export function SkillsPanel({ lib, error, onRetry, q, category, onCategory, author, onAuthor, onClearSearch }) {
  const lang = useLang();
  const [detail, setDetail] = useState(null); // { id, manual }
  const [copied, setCopied] = useState("");
  const [actions, setActions] = useState(null); // { id, anchor }
  const [pop, closePop, hover] = useAuthorHover();
  const copiedTimer = useRef(0);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  const copy = async (s, inDetail = false) => {
    try {
      await copyText(installPrompt(s));
      setCopied(s.id);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(""), 1500);
      toast(t("skills.toast.copied"));
    } catch {
      toast(t("skills.toast.copyFailed"), "err");
      // 列表项上失败：直接打开详情并全选指令；详情里失败：指令展开成多行并全选
      setDetail({ id: s.id, manual: true, nonce: Date.now(), inDetail });
    }
  };

  if (error) {
    return html`<div className="page-empty skill-empty"><h2>${t("skills.loadFailed.title")}</h2><p>${t("skills.loadFailed.body")}</p><${Button} onClick=${onRetry}>${t("skills.loadFailed.retry")}<//></div>`;
  }
  if (!lib) return html`<div className="skill-loading"><${Spinner} /></div>`;

  const searched = lib.skills.filter((s) => matchesSkill(s, q, lib) && (!author || s.author === author));
  const shown = category === "all" ? searched : searched.filter((s) => s.category === category);
  const authorObj = author ? lib.authors[author] : null;
  const current = detail && lib.skills.find((s) => s.id === detail.id);
  const open = (s) => { setActions(null); setDetail({ id: s.id, manual: false }); };
  const row = (s) => html`<${SkillRow} key=${s.id} s=${s} onOpen=${open} actionsOpen=${actions?.id === s.id}
    onActions=${(skill, anchor) => (closePop(), setActions((prev) => prev?.id === skill.id ? null : { id: skill.id, anchor }))} />`;

  return html`<div className="skill-panel" data-lang=${lang}>
    <div className="skill-category-controls">
      ${authorObj && html`<span className="skill-author-chip">${t("skills.authorFilter", { name: authorName(authorObj) })}
        <button type="button" className="icon-btn xs" aria-label=${t("skills.clearAuthor")} title=${t("skills.clearAuthor")} onClick=${() => onAuthor("")}><${Icon} name="close" size="xs" /></button></span>`}
      <${Tabs} variant="chips" label=${t("skills.categoryLabel")}
        panelId="skill-category-results" value=${category} onChange=${onCategory}
        items=${[{ value: "all", label: t("skills.allCategories") }, ...lib.categories.map((value) => ({ value, label: categoryName(value) }))]} />
    </div>
    <div id="skill-category-results" className="skill-category-results"
      role="tabpanel" aria-labelledby=${`skill-category-results-${category}`} tabIndex="0">
    ${!shown.length
      ? html`<div className="page-empty skill-empty">
          <h2>${q.trim() ? t("skills.empty.title", { query: q.trim() }) : t("skills.empty.none")}</h2>
          <p>${t("skills.empty.body")}</p>
          ${q.trim() ? html`<${Button} onClick=${onClearSearch}>${t("skills.empty.clear")}<//>` : html`<${Button} onClick=${() => (onCategory("all"), onAuthor(""))}>${t("skills.allCategories")}<//>`}
        </div>`
      : category === "all"
        ? lib.categories.map((c) => {
            const list = shown.filter((s) => s.category === c);
            return list.length ? html`<${Section} key=${c} title=${categoryName(c)} count=${list.length}>${list.map(row)}<//>` : null;
          })
        : html`<${Section} title=${categoryName(category)} count=${shown.length}>${shown.map(row)}<//>`}
    </div>
    <p className="skill-notice">${t("skills.notice.page")}</p>
    ${pop && html`<${AuthorPop} pop=${pop} lib=${lib} onClose=${closePop} onAuthor=${onAuthor} hover=${hover} />`}
    ${actions && shown.some((s) => s.id === actions.id) && html`<${SkillActions} s=${lib.skills.find((s) => s.id === actions.id)} lib=${lib} anchor=${actions.anchor}
      copied=${copied === actions.id} onClose=${() => setActions(null)} onOpen=${open} onCopy=${copy} onAuthor=${onAuthor} hover=${hover} />`}
    ${current && html`<${SkillDetail} key=${current.id} s=${current} lib=${lib} manual=${detail.manual} nonce=${detail.nonce} copied=${copied === current.id}
      onCopy=${(s) => copy(s, true)} onAuthor=${(id) => (setDetail(null), onAuthor(id))} onClose=${() => setDetail(null)} />`}
  </div>`;
}

/** 技能详情：右侧半屏（窄窗口占满），Esc 或点遮罩关闭，关闭后焦点回到原来那一行 */
function SkillDetail({ s, lib, manual, nonce, copied, onCopy, onAuthor, onClose }) {
  const a = lib.authors[s.author];
  const prompt = installPrompt(s);
  const area = useRef(null);
  useEffect(() => {
    if (!manual) return;
    requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.select();
    });
  }, [manual, nonce]);
  const license = s.license === "custom" ? t("skills.detail.customLicense") : s.license;
  const title = skillText(s, "title");
  return html`<${Sheet} onClose=${onClose} label=${t("skills.nameTitle", { name: s.id, title })} class="skill-drawer">
    <div className="skill-drawer-body">
      <div className="skill-drawer-top">
        <button type="button" className="icon-btn skill-drawer-close" aria-label=${t("common.close")} title=${t("common.close")} onClick=${onClose}><${Icon} name="close" size="md" /></button>
      </div>
      <header className="skill-detail-head">
        <${SkillCover} skill=${s} big />
        <div className="skill-detail-names">
          <h2>${s.id}</h2>
          <p>${title}</p>
          <${Tags} s=${s} lib=${lib} onAuthor=${onAuthor} repo />
        </div>
      </header>
      <div className="skill-detail-actions">
        <${Button} variant="primary" data-autofocus aria-label=${t("skills.copyLabel", { name: s.id })} onClick=${() => onCopy(s)}>${copied ? t("skills.copied") : t("skills.copy")}<//>
        <${Button} onClick=${() => openGithub(s.url)}>GitHub<${Icon} name="ext" size="xs" /><//>
      </div>
      ${manual
        ? html`<textarea className="field skill-prompt multi" ref=${area} readOnly rows="3" value=${prompt} aria-label=${t("skills.detail.promptLabel")}></textarea>`
        : html`<input className="field skill-prompt" readOnly value=${prompt} aria-label=${t("skills.detail.promptLabel")} onFocus=${(e) => e.currentTarget.select()} />`}
      <p className="hint skill-prompt-note">${t("skills.detail.promptNote")}</p>
      <section className="skill-detail-sec"><h3>${t("skills.detail.about")}</h3><p>${skillText(s, "summary")}</p></section>
      <section className="skill-detail-sec"><h3>${t("skills.detail.howTo")}</h3><p>${tryLine(s)}</p></section>
      ${s.marks.length > 0 && html`<section className="skill-detail-sec"><h3>${t("skills.detail.labels")}</h3>
        <ul className="skill-detail-marks">${s.marks.map((m) => html`<li key=${m}><span className="skill-mark">${t(`skills.marks.${m}`)}</span><span>${t(`skills.markTips.${m}`)}</span></li>`)}</ul></section>`}
      <section className="skill-detail-sec"><h3>${t("skills.detail.author")}</h3>
        <div className="skill-author-card">
          <${SkillAvatar} author=${a} />
          <div className="skill-author-names"><strong>${authorName(a)}</strong><span>@${a.id}</span></div>
          ${a.bio && html`<p className="skill-author-bio">${a.bio}</p>`}
          <p className="skill-author-meta">${authorMeta(a)}</p>
          <div className="skill-author-actions">
            <${Button} size="sm" onClick=${() => onAuthor(a.id)}>${t("skills.author.only")}<//>
            <${Button} size="sm" onClick=${() => openGithub(`https://github.com/${a.id}`)}>${t("skills.author.profile")}<${Icon} name="ext" size="xs" /><//>
          </div>
        </div>
      </section>
      <section className="skill-detail-sec"><h3>${t("skills.detail.source")}</h3>
        <dl className="skill-source">
          <div><dt>${t("skills.detail.repo")}</dt><dd><a href=${repoUrl(s)} onClick=${(e) => (e.preventDefault(), openGithub(repoUrl(s)))}>${s.repo}</a></dd></div>
          <div><dt>${t("skills.detail.path")}</dt><dd className="mono">${s.path || t("skills.detail.root")}</dd></div>
          <div><dt>${t("skills.detail.license")}</dt><dd>${license}</dd></div>
          <div><dt>${t("skills.detail.stars", { date: lib.checkedAt })}</dt><dd>${s.stars}</dd></div>
        </dl>
      </section>
      ${s.license === "custom" && html`<p className="skill-license-note">${t("skills.detail.licenseNote", { license })}</p>`}
      <p className="skill-notice">${t("skills.notice.detail")}</p>
    </div>
  <//>`;
    }

// 名字被「我的技能」占用（R9）：说是哪个「我的技能」
const listErrorText = (e) => e?.data?.code === "mine_name" ? t("mySkills.list.mineName", { name: e.data.name || "", title: e.data.title || "" })
  : has(`botSettings.skills.errors.${e?.data?.code}`) ? t(`botSettings.skills.errors.${e.data.code}`) : e?.message || t("common.error");

/** 来源：GitHub 安装的带仓库（点了在浏览器打开），ZIP 导入的（含 0.1.35 及以前导入、没有记录的）是本地 ZIP，对话里存下的是我的技能 */
function SourceLine({ source }) {
  if (source?.type === "mine") return html`<div className="sub skill-source-line">${t("mySkills.list.sourceMine")}</div>`;
  if (source?.type !== "github") return html`<div className="sub skill-source-line">${t("botSettings.skills.sourceZip")}</div>`;
  const repo = `${source.owner}/${source.repo}`;
  return html`<div className="sub skill-source-line">${t("botSettings.skills.sourceGithub", { repo: "" })}<a href=${source.url} onClick=${(e) => (e.preventDefault(), openGithub(source.url))}>${repo}<${Icon} name="ext" size="xs" /></a></div>`;
}

/** 名字旁的生效状态：已生效 / 下一条消息起生效（机器人正在跑任务） / 加载中（关掉的不标） */
function StateBadge({ state }) {
  if (!["active", "waiting", "loading"].includes(state)) return null;
  return html`<span className=${`badge ${state === "active" ? "ok" : "warn"} skill-state`}>${t(`chat.use.state.${state}`)}</span>`;
}

/**
 * 常驻的一行「试试这样说」：点了打开这个机器人的对话，把这句填进输入框。模型不能自己用的技能改成说明怎么用。
 * 关着的（所有来源）置灰、不能点
 */
function TryLine({ botId, skill }) {
  if (!skill.enabled) return skill.example && skill.modelInvocable !== false ? html`<button type="button" className="text skill-try" disabled>${t("chat.use.try", { example: skill.example })}</button>` : null;
  if (skill.modelInvocable === false) return html`<div className="sub skill-try">${t("botSettings.skills.manualOnly", { name: skill.name })}</div>`;
  if (!skill.example) return null;
  return html`<button type="button" className="text skill-try" title=${t("chat.use.fillTitle")} onClick=${() => fillChat(botId, skill.example)}>${t("chat.use.try", { example: skill.example })}</button>`;
}

/**
 * 机器人设置的技能区：一个列表，导入的技能和「我的技能」在一起（每个机器人都列出全部「我的技能」，在这里打开的算开着）。
 * 开着的在前、关着的在后，组内按显示的名字排；超过 10 个时顶上出搜索框和筛选胶囊，选「全部」且不在搜索时先显示 20 个。
 * 「我的技能」的行：「查看」「管理」和开关（只影响这个机器人）；其他来源：「查看」「删除」和开关。
 */
export function Skills({ botId, botName = "", onBrowse }) {
  const lang = useLang();
  const base = `/bots/${encodeURIComponent(botId)}/skills`;
  // 和加号菜单共用一份清单（lib/usage.js）：有还没生效的会自己刷新，状态跟着变
  const skills = useBotSkills(botId);
  const setSkills = (list) => setBotSkills(botId, list);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [detail, setDetail] = useState(null);
  const [fresh, setFresh] = useState("");
  const [q, setQ] = useState("");
  const [chip, setChip] = useState("all");
  const [all, setAll] = useState(false);
  const input = useRef(null);
  const working = useRef(false);
  useEffect(() => {
    setError("");
    setQ("");
    setAll(false);
    // 「管理我的技能」（草稿卡上满 100 个时）：打开时筛选「我的技能」
    const pre = skillsFilter.get();
    setChip(pre && pre.botId === botId ? pre.chip : "all");
    if (pre) skillsFilter.set(null);
    loadBotSkills(botId).catch((e) => setError(listErrorText(e)));
  }, [botId]);
  // 刚导入的那一行亮一下、滚到眼前（成功提示里的「试试这样说」就在这一行上）
  useEffect(() => {
    if (!fresh) return;
    requestAnimationFrame(() => document.querySelector(`.skill-list [data-skill="${CSS.escape(fresh)}"]`)?.scrollIntoView({ block: "nearest" }));
    const timer = setTimeout(() => setFresh(""), 2400);
    return () => clearTimeout(timer);
  }, [fresh]);
  const run = async (fn) => {
    if (working.current) return;
    working.current = true;
    setBusy(true);
    try { await fn(); } catch (e) { failed(listErrorText(e)); }
    finally { working.current = false; setBusy(false); }
  };
  const reload = () => run(async () => { const r = await api(base); setSkills(r.skills); setError(""); });
  const select = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) return failed(t("botSettings.skills.errors.too_large"));
    run(async () => { const r = await uploadSkillZip(base + "/preview", file); setDetail({ ...r.skill, file }); });
  };
  const install = () => run(async () => {
    const q = detail.replaces ? `?replaces=${encodeURIComponent(detail.replaces)}` : "";
    const r = await uploadSkillZip(base + q, detail.file);
    setSkills(r.skills);
    setError("");
    const added = r.skills.find((x) => x.name === detail.name);
    setDetail(null);
    // 写明什么时候能用：已生效 / 当前任务结束后 / 加载中（加载完之前不说已经可用）；下面一行示例和「填入输入框」「复制」。
    // 填入时切到这个机器人的对话（它最近的那条）再填
    const name = added?.title || detail.name;
    readyToast(t(`botSettings.skills.imported.${added?.state === "waiting" || added?.state === "loading" ? added.state : "active"}`, { name }), botId, installedExample(added || detail, name));
    setFresh(detail.name);
  });
  const toggle = (skill, enabled) => run(async () => {
    try {
      const r = await api(`${base}/${encodeURIComponent(skill.name)}`, { method: "PUT", body: { enabled } });
      setSkills(r.skills);
      saved();
    } catch (e) {
      // 「我的技能」打开时重名：这个机器人上已有同名的技能
      if (kindOf(skill) === "mine" && e?.data?.code === "reserved_name") throw new Error(t("mySkills.list.nameTaken", { bot: botName, name: skill.name }));
      throw e;
    }
  });
  const remove = (skill) => run(async () => {
    if (!await confirmSheet({ title: t("botSettings.skills.removeTitle", { name: skill.name }), body: t("botSettings.skills.removeBody"), confirmLabel: t("common.delete"), danger: true })) return;
    const r = await api(`${base}/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
    setSkills(r.skills);
    saved();
  });
  const view = (skill, manage = false) => openSkillDetail({ botId, name: skill.name, kind: kindOf(skill) === "mine" ? "mine" : "imported", manage });
  const close = () => { if (!working.current) setDetail(null); };

  // —— 排序、搜索、筛选、折叠 ——
  const sorted = sortSkills(skills || [], lang);
  const searching = sorted.length > LIST_SEARCH_AT;
  const needle = searching ? fold(q.trim()) : "";
  const counts = chipCounts(sorted, needle);
  // 选中的胶囊没了（数量为 0 不显示）：回到「全部」
  const cur = searching && chip !== "all" && counts[chip] > 0 ? chip : "all";
  const rows = sorted.filter((s) => (!searching || (inChip(s, cur) && matches(s, needle))));
  const folded = searching && cur === "all" && !needle && !all && rows.length > LIST_FOLD_AT;
  const shown = folded ? rows.slice(0, LIST_FOLD_AT) : rows;
  useEffect(() => {
    // 删到 10 个及以下：搜索和胶囊消失并清空
    if (!searching && (q || chip !== "all")) { setQ(""); setChip("all"); }
  }, [searching]);

  const row = (skill) => {
    const mine = kindOf(skill) === "mine";
    return html`<div className=${`row${fresh === skill.name ? " fresh" : ""}${skill.enabled ? "" : " skill-off"}`} key=${`${mine ? "m" : "s"}:${skill.name}`} data-skill=${skill.name}>
      <div className="who"><div className="name skill-name"><span>${skill.title || skill.name}</span>${mine && skill.title !== skill.name && html`<span className="skill-file">${skill.name}</span>`}${skill.enabled && html`<${StateBadge} state=${skill.state} />`}${mine && skill.mine?.unverified && html`<span className="badge skill-unverified">${t("mySkills.list.unverified")}</span>`}</div>
        <div className="sub skill-desc" title=${skill.summary || skill.description}>${skill.summary || skill.description}</div><${SourceLine} source=${skill.source} /><${TryLine} botId=${botId} skill=${skill} /></div>
      <div className="ctl">
        <button type="button" className="text" disabled=${busy} onClick=${() => view(skill)}>${t(mine ? "mySkills.list.view" : "common.view")}</button>
        ${mine
          ? html`<button type="button" className="text" disabled=${busy} onClick=${() => view(skill, true)}>${t("mySkills.list.manage")}</button>`
          : html`<button type="button" className="text danger" disabled=${busy} onClick=${() => remove(skill)}>${t("common.delete")}</button>`}
        <span className="skill-switch" title=${t("mySkills.list.toggleHint", { bot: botName })}><${Switch} label=${t("botSettings.skills.enable", { name: skill.title || skill.name })} value=${skill.enabled} disabled=${busy} onChange=${(v) => toggle(skill, v)} /></span>
      </div>
    </div>`;
  };
  return html`
    <div className="list-head" id="bot-skills">${t("botSettings.skills.head")}</div>
    <p className="set-note">${t("botSettings.skills.note")}</p>
    ${searching && html`<div className="skill-filter">
      <div className="search skill-search"><${Icon} name="search" size="sm" />
        <input type="search" value=${q} placeholder=${t("mySkills.list.search")} aria-label=${t("mySkills.list.search")} onInput=${(e) => setQ(e.target.value)} />
        ${q && html`<button type="button" className="text" onClick=${() => setQ("")}>${t("mySkills.list.clear")}</button>`}
      </div>
      <${Tabs} variant="chips" semantics="radio" label=${t("mySkills.list.search")}
        items=${CHIPS.filter((c) => c === "all" || counts[c] > 0).map((c) => ({ value: c, label: t(`mySkills.list.chips.${c}`, { count: counts[c] }) }))}
        value=${cur} onChange=${setChip} />
    </div>`}
    <div className="list skill-list" aria-busy=${busy}>
      <div className="row">
        <div className="who"><div className="name">${t("botSettings.skills.import")}</div><div className="sub">${t("botSettings.skills.importSub")}</div></div>
        <div className="ctl"><input type="file" accept=".zip,application/zip" hidden ref=${input} onChange=${select} />
          ${onBrowse && html`<${Button} onClick=${onBrowse}>${t("botSettings.skills.browse")}<//>`}
          <${Button} disabled=${busy || skills === null} onClick=${() => input.current?.click()}>${busy ? t("common.loading") : t("botSettings.skills.import")}<//></div>
      </div>
      ${error ? html`<div className="row"><div className="who">${error}</div><${Button} disabled=${busy} onClick=${reload}>${t("common.retry")}<//></div>`
        : skills === null ? html`<div className="row"><${Skeleton} w="60%" /></div>`
        : !skills.length ? html`<div className="row"><div className="sub">${t("botSettings.skills.empty")}</div></div>`
        : !shown.length ? html`<div className="row skill-none"><div className="sub">${t("mySkills.list.noMatch", { q: q.trim() })}</div><button type="button" className="text" onClick=${() => setQ("")}>${t("mySkills.list.clearSearch")}</button></div>`
        : shown.map(row)}
      ${folded && html`<div className="row skill-more"><button type="button" className="text" onClick=${() => setAll(true)}>${t("mySkills.list.showAll", { count: rows.length })}</button></div>`}
    </div>
    ${detail && html`<${Sheet} title=${detail.name} onClose=${close}>
      <p className="body">${detail.description}</p>
      <p className="body skill-meta">${t("botSettings.skills.files", { count: detail.files, size: Math.ceil(detail.bytes / 1024) })}</p>
      <p className="body">${t(detail.replaces ? "botSettings.skills.replaceBody" : "botSettings.skills.addBody")}</p>
      <details className="skill-instructions"><summary>${t("botSettings.skills.instructions")}</summary><pre>${detail.instructions}</pre></details>
      <div className="actions">
        <${Button} disabled=${busy} data-autofocus onClick=${close}>${t("common.cancel")}<//>
        <${Button} variant="primary" disabled=${busy} onClick=${install}>${t(detail.replaces ? "botSettings.skills.replace" : "botSettings.skills.add")}<//>
      </div>
    <//>`}`;
}

// 技能的只读详情：机器人设置里的「查看」、过程区里点技能名、成功卡上的「查看」都打开这一份；
// 「我的技能」的「管理」是同一份详情加「导出 ZIP」「恢复上一版」「删除」。
// 「我的技能」读 /my-skills/<名字>（全局一份），其他来源读 /bots/<id>/skills/<名字>；技能已经不在了只提示一句，不打开。
const when = (at) => (at ? new Date(at).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "");

/** 「查看」里的完整来源：仓库、路径、分支、安装时的提交号和安装时间（导入的技能） */
export function SourceDetail({ source }) {
  const at = when(source?.installedAt);
  if (source?.type !== "github") return html`<dl className="skill-source"><div><dt>${t("botSettings.skills.source")}</dt><dd>${t("botSettings.skills.zip")}</dd></div>${at && html`<div><dt>${t("botSettings.skills.installedAt")}</dt><dd>${at}</dd></div>`}</dl>`;
  return html`<dl className="skill-source">
    <div><dt>${t("botSettings.skills.source")}</dt><dd><a href=${source.url} onClick=${(e) => (e.preventDefault(), openGithub(source.url))}>${source.url}</a></dd></div>
    <div><dt>${t("botSettings.skills.repo")}</dt><dd>${source.owner}/${source.repo}</dd></div>
    <div><dt>${t("botSettings.skills.path")}</dt><dd className="mono">${source.path || t("botSettings.skills.root")}</dd></div>
    <div><dt>${t("botSettings.skills.branch")}</dt><dd className="mono">${source.ref}</dd></div>
    <div><dt>${t("botSettings.skills.commit")}</dt><dd className="mono">${source.commit.slice(0, 12)}</dd></div>
    ${at && html`<div><dt>${t("botSettings.skills.installedAt")}</dt><dd>${at}</dd></div>`}
  </dl>`;
}

/** 「我的技能」的字段：来源、已打开的机器人、用到的应用（没有时不显示）、保存时间、上一版（没有时不显示） */
function MineFields({ skill }) {
  const bots = (skill.bots || []).map((b) => skill.botNames?.[b] || b);
  const apps = (skill.apps || []).map((a) => (a.alias ? t("mySkills.card.appAlias", { app: a.name, alias: a.alias }) : a.name));
  return html`<dl className="skill-source">
    <div><dt>${t("mySkills.detail.source")}</dt><dd>${t("mySkills.detail.sourceValue")}</dd></div>
    <div><dt>${t("mySkills.detail.bots")}</dt><dd>${bots.length ? bots.join(t("chat.use.sep")) : t("mySkills.detail.noBots")}</dd></div>
    ${apps.length > 0 && html`<div><dt>${t("mySkills.detail.apps")}</dt><dd>${apps.join(t("chat.use.sep"))}</dd></div>`}
    <div><dt>${t("mySkills.detail.savedAt")}</dt><dd>${when(skill.savedAt)}</dd></div>
    ${skill.prev && html`<div><dt>${t("mySkills.detail.prev")}</dt><dd>${when(skill.prev.savedAt)}</dd></div>`}
  </dl>`;
}

/** 读一个技能的详情：「我的技能」优先（全局），其次这个机器人装的；都没有时返回 null */
export async function fetchSkillDetail(botId, name, kind) {
  if (kind !== "imported") {
    try {
      return { ...(await api(`/my-skills/${encodeURIComponent(name)}`)).skill, mine: true };
    } catch (e) {
      if (e?.status !== 404 || kind === "mine") throw e;
    }
  }
  if (!botId) return null;
  try {
    return (await api(`/bots/${encodeURIComponent(botId)}/skills/${encodeURIComponent(name)}`)).skill;
  } catch (e) {
    if (e?.status === 404) return null;
    throw e;
  }
}

export function SkillDetailHost() {
  useLang();
  const req = useStore(skillDetail);
  const [skill, setSkill] = useState(null);
  const [busy, setBusy] = useState("");
  useEffect(() => {
    setSkill(null);
    if (!req) return;
    let alive = true;
    fetchSkillDetail(req.botId, req.name, req.kind).then(
      (s) => {
        if (!alive) return;
        // 技能已删除，或已从这个机器人移除：只提示，不打开详情
        if (!s) {
          closeSkillDetail();
          return toast(t("mySkills.activity.gone"));
        }
        setSkill(s);
      },
      (e) => {
        if (!alive) return;
        closeSkillDetail();
        failed(e);
      },
    );
    return () => {
      alive = false;
    };
  }, [req?.at]);
  if (!req) return null;
  if (!skill) return null;
  const close = () => !busy && closeSkillDetail();
  const mine = kindOf(skill) === "mine";
  const manage = mine && !!req.manage;
  const refresh = () => {
    if (req.botId) loadBotSkills(req.botId).catch(() => {});
    req.onChanged?.();
  };
  const run = async (key, fn) => {
    setBusy(key);
    try {
      await fn();
    } catch (e) {
      failed(e);
    }
    setBusy("");
  };
  const exportZip = () => run("export", async () => {
    if (skill.kept > 0 && !(await confirmSheet({ title: t("mySkills.detail.export"), body: t("mySkills.detail.exportBody", { count: skill.kept }), confirmLabel: t("mySkills.detail.exportAnyway") }))) return;
    const a = document.createElement("a");
    a.href = `/amb/api/my-skills/${encodeURIComponent(skill.name)}/export`;
    a.download = `${skill.name}.zip`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    toast(t("mySkills.detail.exported"));
  });
  const restore = () => run("restore", async () => {
    const r = await api(`/my-skills/${encodeURIComponent(skill.name)}/restore`, { method: "POST", body: {} });
    setSkill({ ...skill, ...r.skill, instructions: (await api(`/my-skills/${encodeURIComponent(skill.name)}`)).skill.instructions });
    toast(t("mySkills.detail.restored"));
    refresh();
  });
  const remove = () => run("delete", async () => {
    const rules = skill.rules || 0;
    if (!(await confirmSheet({ title: t("mySkills.detail.deleteTitle", { name: skill.title || skill.name }), body: rules ? t("mySkills.detail.deleteBodyRules", { count: rules }) : t("mySkills.detail.deleteBody"), confirmLabel: t("mySkills.detail.delete"), danger: true }))) return;
    await api(`/my-skills/${encodeURIComponent(skill.name)}`, { method: "DELETE" });
    toast(t("mySkills.detail.deleted", { name: skill.title || skill.name }));
    closeSkillDetail();
    refresh();
  });
  const head = html`<span className="skill-detail-title"><span>${skill.title || skill.name}</span>${skill.title && skill.title !== skill.name && html`<span className="skill-file">${skill.name}</span>`}</span>`;
  return html`<${Sheet} title=${head} label=${skill.title || skill.name} onClose=${close} class="skill-detail">
    <p className="body">${skill.summary || skill.description}</p>
    ${mine && skill.unverified && html`<p className="body hint"><span className="badge skill-unverified">${t("mySkills.list.unverified")}</span> ${t("mySkills.detail.unverified")}</p>`}
    ${mine ? html`<${MineFields} skill=${skill} />` : html`<p className="body skill-meta">${t("botSettings.skills.files", { count: skill.files, size: Math.ceil((skill.bytes || 0) / 1024) })}</p><${SourceDetail} source=${skill.source} />`}
    <details className="skill-instructions"><summary>${t("mySkills.card.showInstructions")}</summary><pre className="selectable">${skill.instructions}</pre></details>
    ${manage && html`<p className="hint skill-export-note">${t("mySkills.detail.exportNote")}</p>`}
    <div className="actions">
      ${manage && html`<${Button} variant="danger" class="skill-delete" loading=${busy === "delete"} disabled=${!!busy} onClick=${remove}>${t("mySkills.detail.delete")}<//>`}
      ${manage && html`<span className="grow"></span>`}
      ${manage && skill.prev && html`<${Button} loading=${busy === "restore"} disabled=${!!busy} onClick=${restore}><${Icon} name="refresh" size="sm" />${t("mySkills.detail.restore")}<//>`}
      ${manage && html`<${Button} loading=${busy === "export"} disabled=${!!busy} onClick=${exportZip}>${t("mySkills.detail.export")}<//>`}
      <${Button} data-autofocus disabled=${!!busy} onClick=${close}>${t("mySkills.detail.close")}<//>
    </div>
  <//>`;
}

/** 等详情加载时的占位（过程区点了技能名、详情还在读） */
export const DetailLoading = () => html`<span className="skill-detail-loading"><${Spinner} /></span>`;

// 对话里的「存成技能」草稿卡（src/skills/drafts.ts）：生成中 → 等你确认 → 保存中 → 已保存 / 已更新；另有已取消、已过期、失败（带重试）。
// 不点「保存」或「更新」不写任何文件。处理过的卡片只留结果、没有按钮，重启后不变。按钮都是原生按钮：Tab 聚焦、回车触发；状态变化经 aria-live 播报。
const DRAFT_FINAL = ["saved", "updated", "failed", "canceled", "expired"];

const draftSourceText = (src) => (src?.type === "github" ? t("mySkills.card.sourceGithub", { repo: `${src.owner}/${src.repo}` }) : src?.type === "mine" ? t("mySkills.card.sourceMine") : t("mySkills.card.sourceZip"));

/** 不能设成定时的原因（含电脑操作、生图生视频、后台任务的步骤；未验证）；能设时是空串 */
export function unschedulable(s) {
  if (!s) return "";
  if (s.blocked?.includes("computer") || s.blocked?.includes("media")) return t("mySkills.cant.media");
  if (s.blocked?.includes("background")) return t("mySkills.cant.background");
  if (s.unverified) return t("mySkills.cant.unverified");
  return "";
}

/** 一处个人信息：原文标黄，选「保留」或「运行时再问」（默认运行时再问） */
function PersonalItem({ p, busy, onKeep }) {
  return html`<li className="draft-personal-item">
    <mark>${p.text}</mark>
    <${Seg} label=${p.text} value=${!!p.keep} disabled=${busy} onChange=${onKeep}
      options=${[[true, t("mySkills.card.keep")], [false, t("mySkills.card.ask")]]} />
  </li>`;
}

/** 和已有的那个比：每处的删改，删掉的划线、加的高亮 */
function Diff({ hunks }) {
  return html`<div className="draft-diff">${hunks.slice(0, 12).map((h, i) => html`<div className="draft-hunk" key=${i}>
    ${h.del.map((l) => html`<div className="del">${l}</div>`)}${h.add.map((l) => html`<div className="add">${l}</div>`)}
  </div>`)}</div>`;
}

export function SkillDraftCard({ id }) {
  const { c, gone, busy, act, full, open, toggleFull, fetchInstructions } = useTaskCard({
    base: "/skill-drafts", id, field: "draft",
    isOpen: (r) => !DRAFT_FINAL.includes(r.state),
    pollMs: (r) => (r.state === "pending" ? 5000 : 1000),
  });
  const [editing, setEditing] = useState(null);
  const done = !!c && (c.state === "saved" || c.state === "updated");
  const botSkills = useBotSkills(done && c.botExists ? c.botId : null);
  if (gone) return html`<div className="card skill-card done"><div className="q-detail">${t("mySkills.card.missing")}</div></div>`;
  if (!c || c.state === "drafting") return html`<div className="card skill-card draft-card" aria-live="polite"><span className="skill-card-line"><${Spinner} />${t("mySkills.card.drafting")}</span></div>`;

  const startEdit = async () => {
    try {
      setEditing(await fetchInstructions());
    } catch (e) {
      failed(e);
    }
  };
  const finishEdit = async () => {
    const next = await act("edit", { text: editing });
    if (next) setEditing(null);
  };

  const d = c.draft;
  const pending = c.state === "pending" && !!d;
  const check = c.check;
  const fixes = d?.corrections || [];
  const askCount = (d?.personal || []).length;
  const head = html`<div className="q">${t("mySkills.card.title", { bot: c.botName })}</div>`;

  // —— 处理过的卡片：只留结果 ——
  if (done) {
    const r = c.result;
    const s = c.skill;
    const mine = botSkills?.find((x) => x.name === r.name);
    const state = mineState(mine);
    const example = r.example;
    const cant = s?.exists ? unschedulable(s) : t("mySkills.card.gone");
    return html`<div className="card skill-card draft-card done" aria-live="polite">
      ${head}
      <div className="skill-card-result">${[c.state === "saved" ? t("mySkills.card.saved", { bot: c.botName }) : t("mySkills.card.updated", { title: r.title }), s?.exists !== false ? t(`mySkills.card.ready.${state}`) : ""].filter(Boolean).join(/^(zh|ja)/.test(getLang()) ? "" : " ")}</div>
      ${example && html`<p className="skill-card-try">${t("chat.use.try", { example })}</p>`}
      ${(s?.sends || []).map((app) => html`<p className="hint draft-sends">${t("mySkills.card.sends", { app })}</p>`)}
      ${c.botExists && html`<div className="actions">
        ${example && html`<${Button} onClick=${() => fillChat(c.botId, example)}>${t("chat.use.fill")}<//>`}
        ${example && html`<${Button} onClick=${() => copyExample(example)}>${t("chat.use.copy")}<//>`}
        <span className="grow"></span>
        ${s?.exists !== false && html`<${Button} onClick=${() => openSkillDetail({ botId: c.botId, name: r.name, kind: "mine" })}>${t("mySkills.card.view")}<//>`}
        <span title=${cant || undefined}><${Button} variant="primary" disabled=${!!cant} onClick=${() => sendChatTo(c.botId, t("mySkills.scheduleAsk", { title: r.title }))}>${t("mySkills.card.schedule")}<//></span>
      </div>`}
      ${cant && s?.exists && html`<p className="hint draft-cant">${cant}</p>`}
    </div>`;
  }
  if (c.state === "canceled" || c.state === "expired") {
    return html`<div className="card skill-card draft-card done" aria-live="polite">${head}<div className="skill-card-result">${t(c.state === "canceled" ? "mySkills.card.canceled" : c.superseded ? "mySkills.card.superseded" : "mySkills.card.expired")}</div></div>`;
  }
  if (c.state === "failed") {
    const code = c.error?.code;
    const retry = () => (code === "draft_failed" ? sendChatTo(c.botId, "/skill") : act("retry"));
    return html`<div className="card skill-card draft-card done" aria-live="polite">
      ${head}
      <div className="skill-card-result warn">${t(code === "mine_full" ? "mySkills.card.full" : code === "draft_failed" ? "mySkills.card.draftFailed" : "mySkills.card.saveFailed")}</div>
      <div className="actions">
        ${code === "mine_full" && c.botExists && html`<${Button} onClick=${() => manageMySkills(c.botId)}>${t("mySkills.card.manage")}<//>`}
        <${Button} disabled=${busy} onClick=${retry}>${t("mySkills.card.retry")}<//>
      </div>
    </div>`;
  }
  if (c.state === "saving") return html`<div className="card skill-card draft-card" aria-live="polite">${head}<span className="skill-card-line"><${Spinner} />${t("mySkills.card.saving")}</span></div>`;

  // —— 编辑原文 ——
  if (editing !== null) {
    return html`<div className="card skill-card draft-card" aria-live="polite">
      ${head}
      <label className="draft-edit"><span className="t-label">${t("mySkills.card.editTitle")}</span>
        <textarea className="field mono" rows="14" value=${editing} onInput=${(e) => setEditing(e.target.value)} spellCheck="false"></textarea></label>
      <p className="hint">${t("mySkills.card.editHint")}</p>
      <div className="actions"><span className="grow"></span>
        <${Button} disabled=${busy} onClick=${() => setEditing(null)}>${t("mySkills.card.cancel")}<//>
        <${Button} variant="primary" loading=${busy} onClick=${finishEdit}>${t("mySkills.card.done")}<//>
      </div>
    </div>`;
  }

  // —— 等你确认 ——
  const problems = [
    check && check.secrets > 0 && t("mySkills.card.blockedSecrets", { count: check.secrets }),
    check && !check.name && t("mySkills.card.badName"),
    check && !check.description && t("mySkills.card.badDescription"),
    check && check.tooLong && t("mySkills.card.tooLong"),
  ].filter(Boolean);
  const fullNew = c.full && !d.same;
  const canSave = !!check?.ok && !busy;
  const changes = (c.diff || []).length;
  return html`<div className="card skill-card draft-card" aria-live="polite">
    ${head}
    ${d.unfinished && html`<p className="skill-card-hint draft-warn">${t("mySkills.card.unfinished", { step: d.unfinished })}</p>`}
    ${d.same && html`<div className="draft-same"><b>${t("mySkills.card.same", { title: d.same.title })}</b>${changes > 0 && html`<span className="hint">${t("mySkills.card.changes", { count: changes })}</span>`}${changes > 0 && html`<${Diff} hunks=${c.diff} />`}</div>`}
    <div className="skill-card-body">
      <div className="draft-name"><span className="draft-title">${d.title}</span><span className="skill-file">${d.name}</span></div>
      ${d.description && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.when")}</div><div className="skill-card-desc">${d.description}</div></div>`}
      ${!d.edited && d.steps.length > 0 && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.steps")}</div><ol className="draft-steps">${d.steps.map((x, i) => html`<li key=${i}>${x}</li>`)}</ol></div>`}
      ${!d.edited && fixes.length > 0 && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.corrections")}</div>
        <ul className="draft-fixes">${fixes.map((f, i) => html`<li key=${i}><label className="draft-fix"><${Switch} label=${f.rule} value=${f.on} disabled=${busy} onChange=${(v) => act("correction", { index: i, on: v })} />
          <span>${f.quote && html`<span className="draft-quote">${t("mySkills.card.said", { quote: f.quote })}</span>`}<span className=${f.on ? "" : "off"}>${f.rule}</span></span></label></li>`)}</ul></div>`}
      ${d.apps.length > 0 && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.apps")}</div><div className="skill-card-meta">${d.apps.map((a) => html`<span key=${a.key + (a.alias || "")}>${a.alias ? t("mySkills.card.appAlias", { app: a.name, alias: a.alias }) : a.name}</span>`)}</div></div>`}
      ${d.uses.length > 0 && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.skills")}</div><div className="skill-card-meta">${d.uses.map((u) => html`<span key=${u.name}>${u.title || u.name} · ${draftSourceText(u.source)}</span>`)}</div></div>`}
      ${d.example && html`<div className="draft-sec"><div className="t-label">${t("mySkills.card.tryLabel")}</div><p className="skill-card-try">${d.example}</p></div>`}
      ${d.secrets > 0 && html`<p className="hint draft-secrets">${t("mySkills.card.secrets", { count: d.secrets })}</p>`}
      ${askCount > 0 && html`<div className="draft-sec draft-personal"><div className="t-label">${t("mySkills.card.personal", { count: askCount })}</div>
        <ul>${d.personal.map((p) => html`<${PersonalItem} key=${p.id} p=${p} busy=${busy} onKeep=${(keep) => act("personal", { id: p.id, keep })} />`)}</ul></div>`}
      <button type="button" className="text skill-card-more" aria-expanded=${open} onClick=${toggleFull}>${open ? t("mySkills.card.hideInstructions") : t("mySkills.card.showInstructions")}</button>
      ${open && full !== null && html`<pre className="skill-card-full selectable">${full}</pre>`}
    </div>
    ${problems.map((p) => html`<p className="skill-card-hint warn draft-problem">${p}</p>`)}
    ${fullNew && html`<p className="skill-card-hint warn">${t("mySkills.card.full")}</p>`}
    ${pending && html`<div className="skill-card-foot">
      <span className="hint">${t("mySkills.card.saveTo", { bot: c.botName })}</span>
      <span className="actions">
        <${Button} disabled=${busy} onClick=${startEdit}>${t("mySkills.card.edit")}<//>
        <${Button} disabled=${busy} onClick=${() => act("cancel")}>${t("mySkills.card.cancel")}<//>
        ${d.same
          ? html`<${Button} disabled=${!canSave || c.full} onClick=${() => act("copy")}>${t("mySkills.card.saveNew")}<//><${Button} variant="primary" disabled=${!canSave} onClick=${() => act("update")}>${t("mySkills.card.update")}<//>`
          : html`<${Button} variant="primary" disabled=${!canSave || fullNew} onClick=${() => act("save")}>${t("mySkills.card.save")}<//>`}
      </span>
    </div>`}
    ${pending && fullNew && c.botExists && html`<div className="actions"><${Button} onClick=${() => manageMySkills(c.botId)}>${t("mySkills.card.manage")}<//></div>`}
  </div>`;
}

// 对话里的技能安装卡片（src/skills/installs.ts）：读取中 → 等你确认 → 安装中 → 已安装 / 已替换；任一步可能失败，另有已取消、已过期。
// 用户点「安装」才写入文件，只装到这个机器人上。按钮都是原生按钮：Tab 聚焦、回车触发；状态变化经 aria-live 播报。
const INSTALL_FINAL = ["installed", "replaced", "failed", "canceled", "expired"];

const fmtSize = (bytes) => (bytes < 1024 ? `${bytes} B` : bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`);
const installSourceText = (src) => (src?.type === "github" ? t("skills.card.sourceGithub", { repo: `${src.owner}/${src.repo}` }) : t("skills.card.sourceZip"));
const licenseText = (l) => (l === null || l === undefined ? t("skills.card.licenseNone") : l === "NOASSERTION" ? t("skills.detail.customLicense") : l);

function errorText(c) {
  const e = c.error || { code: "network" };
  // 名字被「我的技能」占用（R9）
  if (e.code === "mine_name") return t("mySkills.list.mineName", { name: e.name ?? "", title: e.title ?? "" });
  const known = ["invalid_link", "repo_not_found", "missing_skill", "multiple_skills", "invalid_skill", "too_large", "unsafe_path", "too_many", "reserved_name", "conflict", "rate_limited"];
  const code = known.includes(e.code) ? e.code : "network";
  const time = e.resetAt ? new Date(e.resetAt).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" }) : "";
  return t(`skills.err.${code}`, { n: e.n ?? 2, bot: c.botName, name: e.name ?? "", time });
}

/**
 * 装好以后那一句：写明什么时候能用。还没取到状态时按加载中说（加载完成前不说已经可用）；
 * 关着的（替换时保留了关闭状态）、机器人已删除的照原来的说法。
 */
function readyText(c, mine) {
  const replaced = c.state === "replaced";
  const name = c.skill?.name ?? "";
  if (!c.botExists || mine?.enabled === false) return t(replaced ? "skills.card.replaced" : "skills.card.installed", { bot: c.botName, name });
  const state = mineState(mine);
  const key = state === "active" ? "" : state === "waiting" ? "Waiting" : "Loading";
  return t(`skills.card.${replaced ? "replaced" : "installed"}${key}`, { bot: c.botName, name });
}

export function SkillInstallCard({ id }) {
  const { c, gone, busy, act, full, open, toggleFull } = useTaskCard({
    base: "/skill-installs", id, field: "install",
    isOpen: (r) => !INSTALL_FINAL.includes(r.state),
    pollMs: (r) => (r.state === "pending" ? 5000 : 1000),
  });
  // GitHub 限流：到解除时间后「重试」按钮自己出来
  const [, tick] = useState(0);
  const resetAt = c?.state === "failed" && c.error?.code === "rate_limited" ? c.error.resetAt ?? 0 : 0;
  // 装好以后：这个技能现在能不能用、怎么说（机器人的技能清单，没生效时自己刷新）
  const done = !!c && (c.state === "installed" || c.state === "replaced");
  const botSkills = useBotSkills(done && c.botExists ? c.botId : null);
  useEffect(() => {
    if (!resetAt || resetAt <= Date.now()) return;
    const timer = setTimeout(() => tick((n) => n + 1), Math.min(resetAt - Date.now() + 500, 2 ** 31 - 1));
    return () => clearTimeout(timer);
  }, [resetAt]);
  if (gone) return html`<div className="card skill-card done"><div className="q-detail">${t("skills.card.missing")}</div></div>`;
  if (!c) return html`<div className="card skill-card"><span className="skill-card-line"><${Spinner} />${t("skills.card.reading")}</span></div>`;

  const s = c.skill;
  const pending = c.state === "pending";
  const mine = done && s ? botSkills?.find((x) => x.name === s.name) : undefined;
  const example = mine?.enabled && mine.modelInvocable !== false ? mine.example : "";
  const where = s ? [`${s.source.owner}/${s.source.repo}`, s.source.path, s.source.ref].filter(Boolean).join(" · ") : "";
  const settingsHref = `#/bot/${encodeURIComponent(c.botId)}/settings/skills`;
  const retryable = c.state === "failed" && ["network", "rate_limited"].includes(c.error?.code || "network") && !(c.error?.code === "rate_limited" && (c.error.resetAt ?? 0) > Date.now());
  return html`<div className=${`card skill-card${INSTALL_FINAL.includes(c.state) ? " done" : ""}`} aria-live="polite">
    <div className="q">${t("skills.card.title", { bot: c.botName })}</div>
    ${c.state === "reading" && html`<span className="skill-card-line"><${Spinner} />${t("skills.card.reading")}</span>`}
    ${s && html`<div className="skill-card-body">
      <div className="skill-card-name">${s.name}</div>
      <div className=${`skill-card-desc${open ? "" : " clamp"}`}>${s.description}</div>
      ${pending && c.instructions && html`<button type="button" className="text skill-card-more" aria-expanded=${open} onClick=${toggleFull}>${t(open ? "skills.card.hideFull" : "skills.card.showFull")}</button>`}
      ${open && full !== null && html`<pre className="skill-card-full">${full}</pre>`}
      <div className="skill-card-meta">
        <span>${where}</span>
        <a href=${s.source.url} onClick=${(e) => (e.preventDefault(), openGithub(s.source.url))}>GitHub<${Icon} name="ext" size="xs" /></a>
      </div>
      <div className="skill-card-meta">${t("skills.card.license", { license: licenseText(s.license) })} · ${t("skills.card.files", { count: s.files, size: fmtSize(s.bytes) })}</div>
      ${pending && s.scripts > 0 && html`<p className="skill-card-hint">${t("skills.card.scripts", { count: s.scripts, permission: t(`skills.card.perm.${c.permission || "workspace"}`) })}</p>`}
      ${pending && s.replaces && html`<p className="skill-card-hint">${t("skills.card.replaceHint", { name: s.name, source: installSourceText(s.replaces.source) })}</p>`}
    </div>`}
    ${c.state === "installing" && html`<span className="skill-card-line"><${Spinner} />${t("skills.card.installing")}</span>`}
    ${done && html`<div className="skill-card-result">${readyText(c, mine)}</div>`}
    ${done && example && html`<p className="skill-card-try">${t("chat.use.try", { example })}</p>`}
    ${done && mine?.enabled && mine.modelInvocable === false && html`<p className="skill-card-hint">${t("botSettings.skills.manualOnly", { name: mine.name })}</p>`}
    ${c.state === "canceled" && html`<div className="skill-card-result">${t("skills.card.canceled")}</div>`}
    ${c.state === "expired" && html`<div className="skill-card-result">${t("skills.card.expired")}</div>`}
    ${c.state === "failed" && html`<div className="skill-card-result warn">${errorText(c)}</div>`}
    ${pending && html`<div className="skill-card-foot">
      <span className="hint">${t("skills.card.scope", { bot: c.botName })}</span>
      <span className="actions">
        <${Button} disabled=${busy} onClick=${() => act("cancel")}>${t("skills.card.cancel")}<//>
        <${Button} variant="primary" disabled=${busy} onClick=${() => act("install")}>${t(s?.replaces ? "skills.card.replace" : "skills.card.install")}<//>
      </span>
    </div>`}
    ${done && c.botExists && html`<div className="actions">
      ${example && html`<${Button} variant="primary" onClick=${() => fillChat(c.botId, example)}>${t("chat.use.fill")}<//>`}
      ${example && html`<${Button} onClick=${() => copyExample(example)}>${t("chat.use.copy")}<//>`}
      <a className="btn" href=${settingsHref}>${t("skills.card.viewSettings")}</a>
    </div>`}
    ${c.state === "failed" && (retryable || c.error?.code === "network" || c.error?.code === "too_many") && html`<div className="actions">
      ${retryable && html`<${Button} disabled=${busy} onClick=${() => act("retry")}>${t("skills.card.retry")}<//>`}
      ${c.error?.code === "network" && html`<a className="btn" href="#/settings/network">${t("skills.card.network")}</a>`}
      ${c.error?.code === "too_many" && c.botExists && html`<a className="btn" href=${settingsHref}>${t("skills.card.openSettings")}</a>`}
    </div>`}
  </div>`;
}

