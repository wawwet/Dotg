import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (p: string) => fs.readFileSync(path.join(root, p), "utf8");

const definition = read("web/ui/components/studio-bot-definition.js");
const screen = read("web/ui/screens/discover.js");
const css = read("web/ui/css/studio-bot-definition.css");
const html = read("web/ui/index.html");
const hero = read("web/ui/components/discover-hero.js");

describe("Studio What is a bot — source structure", () => {
  it("preserves exact source text, line break classes, nested face button and DONE path", () => {
    expect(definition).toContain('class="rise mx-auto flex flex-col items-center gap-6 text-center"');
    expect(definition).toContain('class="eyebrow">What is a bot?</p>');
    expect(definition).toContain('class="definition"');
    expect(definition).toContain('class="lead"');
    expect(definition).toContain('class="intro"');
    expect(definition).toContain("A bot is an AI teammate with a");
    expect(definition).toContain('class=${"swap face" + (showFace ? " showing-bot" : "")}');
    expect(definition).toContain('aria-label="Face: show another bot"');
    expect(definition).toContain('class="word">face</span>');
    expect(definition).toContain('class="wide"');
    expect(definition).toContain('class="narrow"');
    expect(definition).toContain('class="task"');
    expect(definition).toContain('class="slot"');
    expect(definition).toContain('class=${"rest" + (entered ? " ticked" : "")}');
    expect(definition).toContain("You message it like a colleague, and it gets the work");
    expect(definition).toContain('class="end"');
    expect(definition).toContain('class="done"');
    expect(definition).toContain('class="ring"');
    expect(definition).toContain('viewBox="0 0 16 16"');
    expect(definition).toContain('d="M4 8.3l2.6 2.6L12 5.4" pathLength="1"');
    expect(definition).toContain("done</span>.");
  });

  it("preserves the exact first reference photo and the 39px / 68px geometry", () => {
    expect(definition).toContain("https://s.krea.ai/bots-landing/silicone-44050.webp");
    expect(definition).toContain('width: "39px", height: "39px"');
    expect(definition).toContain('width: "68px", height: "68px", left: "-14px", top: "-14px"');
    expect(definition).toContain("rgb(195, 169, 236)");
    expect(definition).toContain('loading="lazy" decoding="async"');
    expect(definition).toContain('onClick=${nextFace}');
    expect(definition).toContain("setShowFace((visible) => !visible)");
    expect(definition).not.toContain("spriteUrl(");
    expect(definition).toContain('showFace ? " showing-bot" : ""');
    expect(css).toContain("transition: opacity var(--dur-exact-300) var(--ease-native-ease);");
    expect(definition).not.toContain("https://s.krea.ai/bots-landing/other");
  });

  it("retains all nine original rotating job phrases, in the same order", () => {
    const roles = [
      "directing the shoot", "drawing storyboards", "making the images",
      "cutting the video", "animating the titles", "mixing the sound",
      "running the socials", "building 3D scenes", "shaping the brand",
    ];
    const positions = roles.map((role) => definition.indexOf('"' + role + '"'));
    expect(positions.every((pos) => pos > -1)).toBe(true);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    expect(definition).toContain("useState(4)");
    expect(definition).toContain("useState(283.869)");
    expect(definition).toContain('class=${"phrase" + (i === job ? " current" : "")}');
    expect(definition).toContain("aria-hidden=${i !== job}");
    expect(definition).toContain("(value + 1) % DEFINITION_JOBS.length");
    expect(definition).toContain("window.clearInterval(interval)");
    expect(definition).toContain("getBoundingClientRect().width");
  });

  it("preserves the reveal, mobile breaks and done-check drawing and reduced-motion safeguards", () => {
    expect(definition).toContain("IntersectionObserver");
    expect(definition).toContain('data-in=${entered ? "" : undefined}');
    expect(definition).toContain('" ticked"');
    expect(css).toContain(".rise[data-in]");
    expect(css).toContain(".task .phrase.current");
    expect(css).toContain(".definition .wide { display: none; }");
    expect(css).toContain(".definition .narrow { display: inline; }");
    expect(css).toContain(".rest.ticked .ring svg path");
    expect(css).toContain("stroke-dasharray: 1;");
    expect(css).toContain("@media (prefers-reduced-motion: reduce)");
  });

  it("mounts exactly once below the existing Hero and before the catalog", () => {
    expect(screen).toContain('import { StudioBotDefinition } from "../components/studio-bot-definition.js"');
    const heroPos = screen.indexOf("<${DiscoverHero}");
    const definitionPos = screen.indexOf("<${StudioBotDefinition}");
    const catalogPos = screen.indexOf('class="discover-catalog"');
    expect(heroPos).toBeGreaterThan(-1);
    expect(definitionPos).toBeGreaterThan(heroPos);
    expect(catalogPos).toBeGreaterThan(definitionPos);
    expect(screen.match(/<\$\{StudioBotDefinition\}/g)).toHaveLength(1);
    expect(screen).toContain('document.getElementById("studio-bot-definition")');
    expect(html).toContain('href="/amb/static/css/studio-bot-definition.css"');
    expect(screen).toContain("cards(featured, true)");
    expect(screen).toContain("cards(rest, false)");
    expect(hero).toContain('data-slot": "discover-examples"');
  });

  it("keeps reference geometry with the shared app theme", () => {
    expect(css).toContain("--bot-def-bg: var(--bg);");
    expect(css).toContain("--bot-def-ink: var(--fg);");
    expect(css).toContain("--bot-def-blue: var(--accent);");
    expect(css).toContain("text-transform: none;");
    expect(css).toContain(".swap.face .word {");
    expect(css).toContain("text-decoration: underline dotted var(--bot-def-dots) 2px;");
    expect(css).toContain(".swap.face.showing-bot .bot");
    expect(css).toContain(".task .phrase.current");
    expect(css).toContain("--bot-def-done-bg: var(--green-soft);");
    expect(css).toContain("--bot-def-done-ink: var(--green);");
    expect(css).toContain("--bot-def-check-bg: var(--green);");
    expect(css).toContain(".rest .done {");
    expect(css).toContain("border-radius: var(--r-pill);");
    expect(css).toContain("stroke: var(--paint-fff);");
    expect(css).toContain("@media (max-width: 760px)");
    expect(definition).toContain('<span class="word">face</span>');
    expect(definition).toContain("const [showFace, setShowFace] = useState(false)");
  });

  it("animates the full DONE pill in three reveal stages, not just the SVG stroke", () => {
    expect(definition).toContain('entered ? " ticked" : ""');
    expect(css).toContain(".rest.ticked .done {");
    expect(css).toContain("animation: studio-bot-done-pill var(--dur-exact-640)");
    expect(css).toContain("@keyframes studio-bot-done-pill {");
    expect(css).toContain("translateY(.20em) scale(.72)");
    expect(css).toContain(".rest.ticked .ring {");
    expect(css).toContain("animation: studio-bot-done-check var(--dur-exact-420)");
    expect(css).toContain("@keyframes studio-bot-done-check {");
    expect(css).toContain(".rest.ticked .ring svg path {");
    expect(css).toContain("animation: studio-bot-definition-tick var(--dur-exact-430)");
    expect(css).toContain("var(--dur-exact-660) both");
    const tokens = read("web/ui/design/tokens/site-visual.css");
    for (const token of ["--dur-exact-300: 300ms;", "--ease-native-ease: ease;", "--r-pill: 999px;", "--paint-fff: #fff;", "--dur-exact-640: 640ms;", "--dur-exact-420: 420ms;", "--dur-exact-430: 430ms;", "--dur-exact-660: 660ms;"]) expect(tokens).toContain(token);
    expect(css).toContain(".rest .done { opacity: 1; transform: none; filter: none; }");
    expect(css).toContain(".rest .ring svg path { stroke-dashoffset: 0; }");
  });

  it("isolates styles and does not create a second Composer or backend", () => {
    expect(css).toContain("@layer app {");
    expect(css).toContain(".studio-bot-definition .definition");
    expect(css).not.toContain("body .composer");
    expect(definition).not.toContain("fetch(");
    expect(definition).not.toContain("onGenerate");
    expect(definition).not.toContain("new Composer");
    expect((css.match(/{/g) || []).length).toBe((css.match(/}/g) || []).length);
  });
});
