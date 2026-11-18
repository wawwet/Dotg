// Krea Bots "What is a bot?" definition: the supplied DOM structure/text.
// The first face image and its geometry are exact to the supplied reference.
// Other Krea face URLs were NOT included; existing Dotg avatars are used for
// "show another bot" after the original face, without inventing Krea assets.
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";
import { html } from "./ui.js";
import { spriteUrl } from "./avatar.js";

export const DEFINITION_JOBS = [
  "directing the shoot",
  "drawing storyboards",
  "making the images",
  "cutting the video",
  "animating the titles",
  "mixing the sound",
  "running the socials",
  "building 3D scenes",
  "shaping the brand",
];

const FACES = [
  { id: "krea-original", src: "https://s.krea.ai/bots-landing/silicone-44050.webp" },
  ...["blue", "yellow", "green", "red", "purple", "orange"].map((id) => ({
    id, src: spriteUrl(id, 112),
  })),
];

export function StudioBotDefinition() {
  // The supplied snapshot shows "animating the titles" as its current phrase.
  const [job, setJob] = useState(4);
  const [face, setFace] = useState(0);
  const [slotWidth, setSlotWidth] = useState(283.869);
  const slot = useRef(null);
  const definition = useRef(null);
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    const node = definition.current;
    if (!node || typeof IntersectionObserver === "undefined") {
      setEntered(true);
      return;
    }
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        setEntered(true);
        observer.disconnect();
      }
    }, { threshold: 0.25 });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    // Reference phrases animate in their source order, looping in the same slot.
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const interval = window.setInterval(() => {
      if (!document.hidden) setJob((value) => (value + 1) % DEFINITION_JOBS.length);
    }, 3200);
    return () => window.clearInterval(interval);
  }, []);

  useLayoutEffect(() => {
    const element = slot.current?.querySelector(".phrase.current");
    if (!element) return;
    const measure = () => {
      const width = element.getBoundingClientRect().width;
      if (width > 0) setSlotWidth(Math.round(width * 1000) / 1000);
    };
    measure();
    window.addEventListener("resize", measure, { passive: true });
    return () => window.removeEventListener("resize", measure);
  }, [job]);

  const nextFace = () => setFace((index) => (index + 1) % FACES.length);

  return html`<section id="studio-bot-definition" class="studio-bot-definition" aria-labelledby="studio-bot-definition-heading">
    <div class="rise mx-auto flex flex-col items-center gap-6 text-center"
      ref=${definition} data-in=${entered ? "" : undefined}>
      <p class="eyebrow">What is a bot?</p>
      <h2 class="definition" id="studio-bot-definition-heading">
        <span class="lead">
          <span class="intro">A bot is an AI teammate with a
            <button type="button" class="swap face" aria-label="Face: show another bot" onClick=${nextFace}>
              <span class="word">face</span>
              <span class="bot" aria-hidden="true">
                <span aria-hidden="true" class="relative inline-block shrink-0 align-middle"
                  style=${{ width: "39px", height: "39px" }}>
                  <span class="ring-border absolute inset-[5%] rounded-full ring-1 transition-opacity duration-300"
                    style=${{ backgroundColor: "rgb(195, 169, 236)" }}></span>
                  ${FACES.map((item, i) => html`<img key=${item.id} alt="" loading="lazy" decoding="async"
                    src=${item.src} aria-hidden="true"
                    class=${"pointer-events-none absolute max-w-none transition-opacity duration-300" + (face === i ? " on" : "")}
                    style=${{ width: "68px", height: "68px", left: "-14px", top: "-14px" }} />`)}
                </span>
              </span>
            </button>,<br class="wide" /> a job
          </span><br class="narrow" />
          <span class="task"><span class="slot" ref=${slot} style=${{ width: slotWidth + "px" }}>
            ${DEFINITION_JOBS.map((phrase, i) => html`<span key=${phrase} class=${"phrase" + (i === job ? " current" : "")}
              aria-hidden=${i !== job}>${phrase}</span>`)}
          </span></span><br class="narrow" /> and a memory.
        </span>
        <span class=${"rest" + (entered ? " ticked" : "")}>
          You message it like a colleague, and it gets the work
          <span class="end"><span class="done"><span class="ring" aria-hidden="true">
            <svg viewBox="0 0 16 16"><path d="M4 8.3l2.6 2.6L12 5.4" pathLength="1"></path></svg>
          </span>done</span>.</span>
        </span>
      </h2>
    </div>
  </section>`;
}
