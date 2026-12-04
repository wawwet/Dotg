/**
 * 设计规范守卫（ui/design/README.md）：颜色、字号、圆角、动效、层级、间距只能来自 token。
 * 原始值只允许出现在 ui/design/tokens/ 里；组件文件里需要的"魔法数"先起名（--组件-xxx: 值）再用。
 * 间距例外只有三种：0、≤1px 的细线，以及同一行带 /* 微调：… *\/ 注释的光学微调。
 * 容器（README「容器与层次」）：内容里的一组靠 --well 底色成组，不描边、不加侧边色条；要保留的边在同一行写 /* 描边：… *\/。
 * 形状（README「形状」）：圆角只用圆角角色（--r-ctl、--r-card …）或由它们组成的组件变量，圆形用 50%；
 * 不直接用 primitives 的 --r-xs … --r-full，也不用兼容名 --r-well；确实是插画、图标轮廓的，在同一行写 /* 形状：… *\/。
 * 另外检查所有 var(--x) 都有定义，改名或删 token 时不会留下悬空引用。
 */
import { describe, it, expect } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const UI = path.join(import.meta.dirname, "..", "web", "ui");
const TOKENS = path.join(UI, "design", "tokens");

const files = (ext: string) =>
  (fs.readdirSync(UI, { recursive: true }) as string[]).filter((f) => f.endsWith(ext)).map((f) => path.join(UI, f));
const rel = (f: string) => path.relative(path.join(UI, ".."), f);
/** 注释换成等长空白，保留行号 */
const stripComments = (s: string) => s.replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, " "));
const lineOf = (s: string, i: number) => s.slice(0, i).split("\n").length;
/** 去掉自定义属性名，剩下的才是原始值（--ease-out 之类不算缓动关键字） */
const withoutVars = (v: string) => v.replace(/--[\w-]+/g, "");

type Hit = string;

function lintCss(file: string): Hit[] {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const hits: Hit[] = [];
  const decl = /([\w-]+)\s*:\s*([^;{}]+)/g;
  for (let m; (m = decl.exec(src)); ) {
    const [, prop, value] = m;
    const at = `${rel(file)}:${lineOf(src, m.index)}`;
    const raw = withoutVars(value);
    const custom = prop.startsWith("--");
    if (/#[0-9a-fA-F]{3,8}\b/.test(value) || /\b(rgba?|hsla?)\((?![^)]*var\()/.test(value)) hits.push(`${at} 原始颜色：${prop}: ${value.trim()}`);
    if (custom) continue;
    if ((prop === "font-size" || prop === "font") && /\d(px|rem|pt)\b/.test(raw)) hits.push(`${at} 原始字号：${prop}: ${value.trim()}`);
    if (prop === "border-radius" && (raw.match(/[\d.]+px/g) || []).some((n) => parseFloat(n) >= 3)) hits.push(`${at} 原始圆角：${value.trim()}`);
    if (/^(transition|animation)(-duration|-delay)?$/.test(prop) && (raw.match(/(?<![\w.-])[\d.]+m?s\b/g) || []).some((t) => parseFloat(t) > 0)) hits.push(`${at} 原始时长：${prop}: ${value.trim()}`);
    if (/^(transition|animation)(-timing-function)?$/.test(prop) && /cubic-bezier\(|\bease(-in-out|-in|-out)?\b/.test(raw)) hits.push(`${at} 原始缓动：${prop}: ${value.trim()}`);
    if (prop === "z-index" && /^\s*-?\d+\s*$/.test(value) && value.trim() !== "0") hits.push(`${at} 原始层级：z-index: ${value.trim()}`);
  }
  return hits;
}

function lintJs(file: string): Hit[] {
  const src = fs.readFileSync(file, "utf8");
  const hits: Hit[] = [];
  const bad = /(background|color|border|fill|stroke)[\w-]*\s*:\s*[^;"'`]*(#[0-9a-fA-F]{3,8}\b|rgba?\()|font-size\s*:\s*\d/g;
  for (let m; (m = bad.exec(src)); ) hits.push(`${rel(file)}:${lineOf(src, m.index)} 内联样式里的原始值：${m[0]}`);
  return hits;
}

// —— 间距 ——
/** 间距属性：外边距、内边距、间隙、定位偏移 */
const SPACING = /^(margin|padding|scroll-margin|scroll-padding)(-[a-z-]+)?$|^(gap|row-gap|column-gap|inset(-[a-z-]+)?|top|right|bottom|left)$/;
/** 按用途命名的间距变量（--row-py、--pop-pad、--page-px、--composer-pad …）：它们是组件对外的间距接口，也要取自 token */
const SPACING_VAR = /^--[\w-]+-(gap|pad|px|py|pl|pr|pt|pb|inset|gutter)$/;
/** 写死的像素；0 和 ≤1px 的细线不算 */
const rawPx = (v: string) => (v.match(/(?<![\w.-])-?[\d.]+px\b/g) || []).filter((n) => Math.abs(parseFloat(n)) > 1);
/** calc() 里加减写死的像素：藏在宽度里的边距（calc(100% - 48px)）也算间距 */
const calcPx = (v: string) => (/calc\(/.test(v) ? (v.match(/[+-]\s+[\d.]+px\b/g) || []).filter((n) => parseFloat(n.replace(/[+-]\s+/, "")) > 1) : []);
/** 同一行带"微调"注释的声明：有意的光学微调 */
const TUNED = /\/\*\s*微调/;

function lintSpacingCss(file: string): Hit[] {
  const text = fs.readFileSync(file, "utf8");
  const tuned = new Set(text.split("\n").flatMap((l, i) => (TUNED.test(l) ? [i + 1] : [])));
  const src = stripComments(text);
  const hits: Hit[] = [];
  const decl = /([\w-]+)\s*:\s*([^;{}]+)/g;
  for (let m; (m = decl.exec(src)); ) {
    const [, prop, value] = m;
    const line = lineOf(src, m.index);
    if (tuned.has(line)) continue;
    const raw = withoutVars(value);
    const px = SPACING.test(prop) || SPACING_VAR.test(prop) ? rawPx(raw) : prop.startsWith("--") ? [] : calcPx(raw);
    if (px.length) hits.push(`${rel(file)}:${line} 原始间距：${prop}: ${value.trim()}`);
  }
  return hits;
}

function lintSpacingJs(file: string): Hit[] {
  const src = fs.readFileSync(file, "utf8");
  const hits: Hit[] = [];
  const bad = /\b(margin|padding|gap|inset|top|right|bottom|left)[\w-]*\s*:\s*[^;"'`}]*?(?<![\w.-])-?[\d.]+px\b/g;
  for (let m; (m = bad.exec(src)); ) if (rawPx(m[0].slice(m[0].indexOf(":") + 1)).length) hits.push(`${rel(file)}:${lineOf(src, m.index)} 内联样式里的原始间距：${m[0]}`);
  return hits;
}

// —— 容器（README「容器与层次」）——
// 内容里的一组靠 --well 底色和间距成组，不画描边；描边只留给输入框和浮层玻璃，而且要在同一行写明理由。
/** 同一行带"描边"注释的声明：有意保留的边（输入框、浮层玻璃、图形本身） */
const EDGE_OK = /\/\*\s*描边[：:]/;
/** box-shadow 画的一圈边：0 0 0 <宽>（可带 inset），宽度是像素或变量 */
const RING = /(?:^|[,(\s])(?:inset\s+)?0\s+0\s+0\s+(?:[\d.]+px|var\()/;
/** box-shadow 画的侧边色条：inset ±Npx 0 0（N ≥ 2） */
const SIDE_BAR = /inset\s+-?([\d.]+)px\s+0\s+0\b/;
/** 宽度：取声明里第一个长度（px 或 calc/var 都算"有宽度"） */
const edgeWidth = (v: string) => {
  if (/^\s*(0|none)\s*(!important)?\s*$/.test(v) || /^\s*(0|none)\s/.test(v)) return 0;
  if (/^\s*var\(--hairline\)/.test(v)) return 1; // 细线 token：一个物理像素（1px / 高分屏 .5px）
  const px = v.match(/(?<![\w.-])([\d.]+)px\b/);
  return px ? parseFloat(px[1]) : /calc\(|var\(|\b(thin|medium|thick)\b/.test(v) ? Infinity : 0;
};

function lintEdgesCss(file: string): Hit[] {
  const text = fs.readFileSync(file, "utf8");
  const marked = new Set(text.split("\n").flatMap((l, i) => (EDGE_OK.test(l) ? [i + 1] : [])));
  const src = stripComments(text);
  const hits: Hit[] = [];
  const block = /([^{}]*)\{([^{}]*)\}/g;
  for (let b; (b = block.exec(src)); ) {
    const selector = b[1].trim();
    const focus = /:focus/.test(selector);
    const bodyAt = b.index + b[1].length + 1;
    const decl = /([\w-]+)\s*:\s*([^;{}]+)/g;
    for (let m; (m = decl.exec(b[2])); ) {
      const [, prop, value] = m;
      const line = lineOf(src, bodyAt + m.index);
      if (marked.has(line)) continue;
      const at = `${rel(file)}:${line}`;
      if (/^(border|border-width|outline|outline-width)$/.test(prop) && !focus && edgeWidth(value) > 0)
        hits.push(`${at} 描边容器：${selector} { ${prop}: ${value.trim()} } —— 用 --well 底色成组；确实要边（输入框、浮层玻璃）就在同一行写 /* 描边：理由 */`);
      else if (/^border-(left|right|inline(-start|-end)?)(-width)?$/.test(prop) && edgeWidth(value) >= 2)
        hits.push(`${at} 侧边色条：${selector} { ${prop}: ${value.trim()} } —— 提示用淡底 + 图标，不加左侧色条`);
      else if (/^border-(top|bottom|block(-start|-end)?)(-width)?$/.test(prop) && edgeWidth(value) > 1)
        hits.push(`${at} 粗分隔线：${selector} { ${prop}: ${value.trim()} } —— 行间只用 ≤1px 的 --line-2`);
      else if (SIDE_BAR.test(value) && parseFloat(value.match(SIDE_BAR)![1]) >= 2)
        hits.push(`${at} 侧边色条：${selector} { ${prop}: ${value.trim()} } —— 提示用淡底 + 图标，不加左侧色条`);
      else if ((prop === "box-shadow" || prop.startsWith("--")) && RING.test(value) && !focus)
        hits.push(`${at} 投影描边：${selector} { ${prop}: ${value.trim()} } —— 内容里的组不描边；确实要边就在同一行写 /* 描边：理由 */`);
    }
  }
  return hits;
}

/** 小标签：不全大写、不加字距 */
function lintLabelsCss(file: string): Hit[] {
  const src = stripComments(fs.readFileSync(file, "utf8"));
  const hits: Hit[] = [];
  for (const m of src.matchAll(/(text-transform)\s*:\s*(uppercase|capitalize)|(letter-spacing)\s*:\s*\+?(\.\d+|\d+(\.\d+)?)(em|px|rem)/g))
    if (!m[4] || parseFloat(m[4]) > 0) hits.push(`${rel(file)}:${lineOf(src, m.index!)} 大写 / 加字距的小标签：${m[0]}`);
  return hits;
}

// —— 形状（README「形状」）——
// 圆角按层级取角色：面（--r-pane / --r-card-lg / --r-card）、面里的东西（--r-row / --r-item / --r-item-sm，同心算出来）、
// 控件（--r-ctl 胶囊、--r-field）、图标底（--r-tile*）、内容（--r-bubble / --r-composer / --r-mark）；圆形用 50%。
/** primitives 的圆角和兼容名：只给 token 文件、样例页和目录 Bot 的界面 */
const RADIUS_RAW = /var\(\s*--r-(xs|sm|md|lg|xl|2xl|3xl|4xl|5xl|full|well)\s*\)/;
/** 同一行带"形状"注释的声明：插画、应用图标这种按自己轮廓画的圆角 */
const SHAPE_OK = /\/\*\s*形状[：:]/;
/** 圆角声明：border-*-radius，以及组件对外的圆角变量（--btn-r、--pop-r、--act-r …） */
const isRadiusProp = (prop: string) => /^border(-[a-z]+)*-radius$/.test(prop) || /^--[\w-]+-r$/.test(prop);

function lintRadiusCss(file: string): Hit[] {
  const text = fs.readFileSync(file, "utf8");
  const marked = new Set(text.split("\n").flatMap((l, i) => (SHAPE_OK.test(l) ? [i + 1] : [])));
  const src = stripComments(text);
  const hits: Hit[] = [];
  const decl = /([\w-]+)\s*:\s*([^;{}]+)/g;
  for (let m; (m = decl.exec(src)); ) {
    const [, prop, value] = m;
    if (!isRadiusProp(prop)) continue;
    const line = lineOf(src, m.index);
    if (marked.has(line)) continue;
    const at = `${rel(file)}:${line}`;
    if (RADIUS_RAW.test(value)) hits.push(`${at} 原始圆角 token：${prop}: ${value.trim()} —— 按层级用圆角角色（--r-ctl、--r-card、--r-item …），见 README「形状」`);
    else if ((withoutVars(value).match(/[\d.]+%/g) || []).some((p) => p !== "50%")) hits.push(`${at} 百分比圆角：${prop}: ${value.trim()} —— 圆形用 50%；插画、图标轮廓在同一行写 /* 形状：理由 */`);
  }
  return hits;
}

function lintRadiusJs(file: string): Hit[] {
  const src = fs.readFileSync(file, "utf8");
  const hits: Hit[] = [];
  const bad = /border-radius\s*:\s*[^;"'`}]*var\(\s*--r-(xs|sm|md|lg|xl|2xl|3xl|4xl|5xl|full|well)\s*\)/g;
  for (let m; (m = bad.exec(src)); ) hits.push(`${rel(file)}:${lineOf(src, m.index)} 内联样式里的原始圆角 token：${m[0]}`);
  return hits;
}

function lintEdgesJs(file: string): Hit[] {
  const src = fs.readFileSync(file, "utf8");
  const hits: Hit[] = [];
  const bad = /\b(border(-left|-right)?\s*:\s*[^;"'`}]*?\d[^;"'`}]*?solid|box-shadow\s*:\s*[^;"'`}]*?\b0 0 0 [\d.]+px)/g;
  for (let m; (m = bad.exec(src)); ) hits.push(`${rel(file)}:${lineOf(src, m.index)} 内联样式里的描边：${m[0]}`);
  return hits;
}

describe("设计规范", () => {
  const css = files(".css").filter((f) => !f.startsWith(TOKENS + path.sep));
  const js = files(".js");

  it("内容里的组不描边、不加侧边色条（输入框、浮层玻璃等写明「描边：」理由的除外）", () => {
    expect([...css.flatMap(lintEdgesCss), ...js.flatMap(lintEdgesJs)]).toEqual([]);
  });

  it("容器守卫能拦下描边卡片、投影描边和侧边色条", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "amb-edges-")), "x.css");
    try {
      fs.writeFileSync(tmp, [
        ".a { background: var(--card); border: 1px solid var(--line); border-radius: var(--r-xl); }",
        ".b { box-shadow: inset 0 0 0 .5px var(--line), var(--shadow-xs); }",
        ".c { border-left: 3px solid var(--red); }",
        ".d { --notice-edge: inset 3px 0 0 var(--red), inset 0 0 0 1px var(--line); }",
        ".e { border: 0; border-top: 1px solid var(--line-2); background: var(--well); }",
        ".f:focus-visible { outline: 2px solid var(--accent); box-shadow: 0 0 0 3px var(--accent-soft); }",
        ".g { border: 1px solid var(--ctl-edge); }   /* 描边：输入框的边 */",
        ".h { --x-edge: 0 0 0 var(--w) var(--line); }",
        ".i { border-bottom: 2px solid var(--accent); }",
        ".j { border-top: var(--hairline) solid var(--line-2); }",
        ".k { border-left: var(--w) solid var(--red); }",
      ].join("\n"));
      expect(lintEdgesCss(tmp).map((h) => h.split(" ")[0].split(":").pop())).toEqual(["1", "2", "3", "4", "8", "9", "11"]);
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  });

  it("小标签不全大写、不加字距", () => {
    expect(css.flatMap(lintLabelsCss)).toEqual([]);
  });

  it("颜色 / 字号 / 圆角 / 动效 / 层级只用 token", () => {
    expect([...css.flatMap(lintCss), ...js.flatMap(lintJs)]).toEqual([]);
  });

  it("间距只用 token（0、≤1px 细线、带「微调」注释的光学微调除外）", () => {
    expect([...css.flatMap(lintSpacingCss), ...js.flatMap(lintSpacingJs)]).toEqual([]);
  });

  it("间距守卫能拦下写死的像素", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "amb-spacing-")), "x.css");
    try {
      fs.writeFileSync(tmp, [
        ".a { padding: 0 12px; }",
        ".b { width: min(var(--col-w), calc(100% - 48px)); }",
        ".c { --row-py: 7px; }",
        ".d { margin: 0; gap: 1px; padding: var(--space-2); }",
        ".e { top: 3px; }   /* 微调：居中 */",
      ].join("\n"));
      expect(lintSpacingCss(tmp).map((h) => h.split(" ")[0].split(":").pop())).toEqual(["1", "2", "3"]);
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  });

  it("圆角只用圆角角色（样例页和 token 文件除外）", () => {
    const own = (f: string) => !f.endsWith(`${path.sep}gallery.css`) && !f.endsWith(`${path.sep}gallery.js`);
    expect([...css.filter(own).flatMap(lintRadiusCss), ...js.filter(own).flatMap(lintRadiusJs)]).toEqual([]);
  });

  it("形状守卫能拦下原始圆角 token 和随手写的百分比", () => {
    const tmp = path.join(fs.mkdtempSync(path.join(os.tmpdir(), "amb-radius-")), "x.css");
    try {
      fs.writeFileSync(tmp, [
        ".a { border-radius: var(--r-lg); }",
        ".b { border-radius: var(--r-card); }",
        ".c { --pop-r: var(--r-xl); }",
        ".d { border-radius: 50%; }",
        ".e { border-radius: 30%; }",
        ".f { border-radius: 30%; }   /* 形状：应用图标 */",
        ".g { border-radius: calc(var(--r-card) - var(--space-1)); }",
        ".h { border-top-left-radius: var(--r-well); }",
      ].join("\n"));
      expect(lintRadiusCss(tmp).map((h) => h.split(" ")[0].split(":").pop())).toEqual(["1", "3", "5", "8"]);
    } finally {
      fs.rmSync(path.dirname(tmp), { recursive: true, force: true });
    }
  });

  it("每个 var(--x)（没有回退值的）都有定义", () => {
    const all = [...files(".css"), ...js].map((f) => [f, fs.readFileSync(f, "utf8")] as const);
    const defined = new Set<string>();
    for (const [, s] of all) for (const m of s.matchAll(/(?:^|[\s;{("'`])(--[\w-]+)\s*["'`]?\s*:/g)) defined.add(m[1]);
    const missing: string[] = [];
    for (const [f, s] of all)
      for (const m of s.matchAll(/var\(\s*(--[\w-]+)\s*\)/g)) if (!defined.has(m[1])) missing.push(`${rel(f)}:${lineOf(s, m.index!)} ${m[1]}`);
    expect(missing).toEqual([]);
  });

  it("入口按层引入了每个组件与基础样式文件", () => {
    const entry = fs.readFileSync(path.join(UI, "design", "index.css"), "utf8");
    const want = ["tokens", "base", "components"].flatMap((d) =>
      fs.readdirSync(path.join(UI, "design", d)).filter((f) => f.endsWith(".css")).map((f) => `${d}/${f}`),
    );
    // Theme layers have their own entry so sandboxed bot apps can keep the base design only.
    const themeDir = path.join(UI, "design", "themes");
    const themes = fs.readdirSync(themeDir).filter((f) => f.endsWith(".css"))
      .map((f) => fs.readFileSync(path.join(themeDir, f), "utf8"));
    expect(want.filter((f) => !entry.includes(`"${f}"`) &&
      !themes.some((theme) => theme.includes(`"../${f}"`)))).toEqual([]);
  });
});

describe("the live Hairline theme", () => {
  it("renders the shared Hairline Topbar without site navigation links", async () => {
    const main = fs.readFileSync(path.join(UI, "main.js"), "utf8");
    expect(main.match(/<\$\{Topbar\}[^\n]+/g)).toEqual([
      '<${Topbar} inactive=${!!(searchOpen || essentialState)} />',
    ]);
    const { prepareLiveUi } = await import("../ui/live/build.mjs");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const bundle = await prepareLiveUi();
    const { Topbar } = await import(`data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`);
    const html = renderToStaticMarkup(createElement(Topbar));
    expect(html).toContain('<header class="topbar"');
    expect(html).toContain(">DotG</span>");
    expect(html).not.toMatch(/<a\b|<nav\b|<button\b/);
    const preview = renderToStaticMarkup(createElement(Topbar, { previewVersion: "0.5.1" }));
    expect(preview).toContain('href="#figures"');
  });

  it("uses the Hairline button module for all shared button variants", async () => {
    const { prepareLiveUi } = await import("../ui/live/build.mjs");
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const bundle = await prepareLiveUi();
    const { Button } = await import(`data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`);
    const css = await prepareGlobalCss();
    const variants = ["primary", "secondary", "outline", "ghost", "danger", "danger-soft", "glass", "link"];
    for (const variant of variants) {
      const rendered = renderToStaticMarkup(createElement(Button, { variant, size: "lg", type: "submit" }, "Confirm"));
      expect(rendered).toContain(`data-variant="${variant}"`);
      expect(rendered).toContain('data-size="lg"');
      expect(rendered).toContain('type="submit"');
      if (variant !== "secondary") expect(css).toContain(`[data-variant="${variant}"]`);
    }
    const loading = renderToStaticMarkup(createElement(Button, { loading: true, block: true }, "Saving"));
    expect(loading).toContain('aria-busy="true"');
    expect(loading).toContain('disabled=""');
    expect(loading).toContain('data-block="true"');
    expect(loading).toContain("ui-button-spinner");
    const main = fs.readFileSync(path.join(UI, "main.js"), "utf8");
    expect(main).toContain("setLiveAction(HairlineButton)");
  });

  it("keeps the Hairline close glyph and its larger labelled click target", async () => {
    const { prepareLiveUi } = await import("../ui/live/build.mjs");
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const bundle = await prepareLiveUi();
    const { Icon, IconButton } = await import(`data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`);
    const html = renderToStaticMarkup(createElement(IconButton, { label: "Close", size: "sm" },
      createElement(Icon, { size: 14 }, createElement("path", { d: "m4 4 8 8M12 4l-8 8" }))));
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-label="Close"');
    expect(html).toContain('width="14" height="14"');
    expect(html).toContain('aria-hidden="true"');
    const css = await prepareGlobalCss();
    expect(css).toContain("--icon-button-size: 30px");
    expect(css).toContain("--icon-button-hit-inset: -5px");
    const catalogue = fs.readFileSync(path.resolve(UI, "../../ui/components/catalogue.tsx"), "utf8");
    expect(catalogue).toContain('<IconButton ref={closeRef} size="sm" className="detail-close" label="Close"');
  });

  it("shares native input and textarea styling and accessible field states", async () => {
    const { prepareLiveUi } = await import("../ui/live/build.mjs");
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const bundle = await prepareLiveUi();
    const { Field } = await import(`data:text/javascript;base64,${Buffer.from(bundle).toString("base64")}`);
    const input = renderToStaticMarkup(createElement(Field, {
      id: "bot-name", label: "Name", hint: "Up to 60 characters", error: "Name is required", maxLength: 60,
      "aria-describedby": "external-help",
    }));
    expect(input).toContain('for="bot-name"');
    expect(input).toContain('<input id="bot-name"');
    expect(input).toContain('aria-describedby="external-help bot-name-hint bot-name-error"');
    expect(input).toContain('aria-invalid="true"');
    expect(input).toContain('role="alert"');
    const textarea = renderToStaticMarkup(createElement(Field, {
      id: "prompt", label: "Prompt", as: "textarea", disabled: true, rows: 3, defaultValue: "Saved text",
    }));
    expect(textarea).toContain('<textarea id="prompt"');
    expect(textarea).toContain('disabled=""');
    expect(textarea).toContain('>Saved text</textarea>');
    const css = await prepareGlobalCss();
    expect(css).toContain('.ui-field-control:focus-visible');
    expect(css).toContain('.ui-field-control[aria-invalid="true"]');
    const screen = fs.readFileSync(path.join(UI, "screens/new-bot.js"), "utf8");
    expect(screen.match(/<\$\{Field\}/g)).toHaveLength(1);
    expect(screen).toContain('<${Field} id="new-bot-name"');
    expect(screen).toContain('<textarea class="field"');
  });

  it("uses one bounded app layout and reserves room for the mobile dock", async () => {
    const main = fs.readFileSync(path.join(UI, "main.js"), "utf8");
    expect(main.match(/data-app-layout/g)).toHaveLength(1);
    expect(main.match(/<\$\{RouteFrame\}/g)).toHaveLength(1);
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toContain("grid-template-columns: var(--side-col) minmax(0, 1fr) var(--panel-track)");
    expect(css).toContain(".route-content > * > .chat-scroll");
    expect(css).toContain("var(--layout-dock-height) + var(--layout-dock-lift)");
    expect(css).toContain("[data-app-layout].panel-expanded");
  });

  it("loads only the compiled root globals.css on every app route", async () => {
    const html = fs.readFileSync(path.join(UI, "index.html"), "utf8");
    const styles = [...html.matchAll(/<link rel="stylesheet" href="([^"]+)"/g)];
    expect(styles.map((match) => match[1])).toEqual(["/amb/vendor/globals.css"]);
    expect(html).toContain('type="module" src="/amb/static/main.js"');
    const { prepareGlobalCss } = await import("../ui/build-css.mjs");
    const css = await prepareGlobalCss();
    expect(css).toContain("--color-canvas:");
    expect(css).toContain(".hero-title");
    expect(css).toContain(".hl-dock");
    expect(css).toContain(".hl-dock-item");
    expect(css).toContain(".sr-only");
    expect(css).not.toMatch(/@(?:import|source|theme)\b/);
  });
  it("keeps local fonts, license notices and light/dark theme assets together", () => {
    const tokens = fs.readFileSync(path.join(TOKENS, "hairline.css"), "utf8");
    expect(tokens).toContain('[data-theme="dark"]');
    for (const name of ["geist", "geist-mono", "instrument-serif"]) {
      expect(tokens).toContain(`hairline-${name}.woff2`);
      for (const file of [`hairline-${name}.woff2`, `hairline-${name}-ofl.txt`]) {
        expect(fs.statSync(path.join(UI, "assets/fonts", file)).size).toBeGreaterThan(0);
      }
    }
  });
});
