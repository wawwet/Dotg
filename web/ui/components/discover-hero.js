// Discover landing hero: the supplied visual reference is expressed as one stateful
// gallery + one variant of Dotg's EXISTING Composer, not a second prompt runtime.
import { h } from "preact";
import { Portal } from "./ui.js";
import { useEffect, useRef, useState } from "preact/hooks";
import { uploadComposerAttachment } from "../lib/composer-attachments.js";
import { failed } from "../lib/store.js";
import { Composer } from "./composer.js";
import { discoverExamples } from "../lib/discover-examples.js";

const el = (tag, props, ...children) => h(tag, props, ...children);
const shufflePaths = [
  "m18 14 4 4-4 4",
  "m18 2 4 4-4 4",
  "M2 18h1.973a4 4 0 0 0 3.3-1.7l5.454-8.6a4 4 0 0 1 3.3-1.7H22",
  "M2 6h1.972a4 4 0 0 1 3.6 2.2",
  "M22 18h-6.041a4 4 0 0 1-3.3-1.8l-.359-.45",
];
const scrollHint = "M11.25 1.25H8.75C7.42436 1.25145 6.15343 1.7787 5.21607 2.71606C4.2787 3.65343 3.75145 4.92436 3.75 6.25V13.75C3.75145 15.0756 4.2787 16.3466 5.21607 17.2839C6.15343 18.2213 7.42436 18.7486 8.75 18.75H11.25C12.5756 18.7486 13.8466 18.2213 14.7839 17.2839C15.7213 16.3466 16.2486 15.0756 16.25 13.75V6.25C16.2486 4.92436 15.7213 3.65343 14.7839 2.71606C13.8466 1.7787 12.5756 1.25145 11.25 1.25ZM15 13.75C14.999 14.7442 14.6035 15.6975 13.9005 16.4005C13.1975 17.1035 12.2442 17.499 11.25 17.5H8.75C7.75576 17.499 6.80253 17.1035 6.09949 16.4005C5.39645 15.6975 5.00103 14.7442 5 13.75V6.25C5.00103 5.25576 5.39645 4.30253 6.09949 3.59949C6.80253 2.89645 7.75576 2.50103 8.75 2.5H11.25C12.2442 2.50103 13.1975 2.89645 13.9005 3.59949C14.6035 4.30253 14.999 5.25576 15 6.25V13.75ZM10.625 6.50859V13.4914L11.4328 12.6828C11.5501 12.5655 11.7091 12.4997 11.875 12.4997C12.0409 12.4997 12.1999 12.5655 12.3172 12.6828C12.4345 12.8001 12.5003 12.9591 12.5003 13.125C12.5003 13.2909 12.4345 13.4499 12.3172 13.5672L10.4422 15.4422C10.3841 15.5003 10.3152 15.5464 10.2393 15.5779C10.1635 15.6093 10.0821 15.6255 10 15.6255C9.91787 15.6255 9.83654 15.6093 9.76066 15.5779C9.68479 15.5464 9.61586 15.5003 9.55781 15.4422L7.68281 13.5672C7.56554 13.4499 7.49965 13.2909 7.49965 13.125C7.49965 12.9591 7.56554 12.8001 7.68281 12.6828C7.80009 12.5655 7.95915 12.4997 8.125 12.4997C8.29085 12.4997 8.44991 12.5655 8.56719 12.6828L9.375 13.4914V6.50859L8.56719 7.31719C8.44991 7.43446 8.29085 7.50035 8.125 7.50035C7.95915 7.50035 7.80009 7.43446 7.68281 7.31719C7.56554 7.19991 7.49965 7.04085 7.49965 6.875C7.49965 6.70915 7.56554 6.55009 7.68281 6.43281L9.55781 4.55781C9.61586 4.4997 9.68479 4.4536 9.76066 4.42215C9.83654 4.3907 9.91787 4.37451 10 4.37451C10.0821 4.37451 10.1635 4.3907 10.2393 4.42215C10.3152 4.4536 10.3841 4.4997 10.4422 4.55781L12.3172 6.43281C12.3753 6.49088 12.4213 6.55982 12.4527 6.63569C12.4842 6.71156 12.5003 6.79288 12.5003 6.875C12.5003 6.95712 12.4842 7.03844 12.4527 7.11431C12.4213 7.19018 12.3753 7.25912 12.3172 7.31719C12.2591 7.37526 12.1902 7.42132 12.1143 7.45275C12.0384 7.48417 11.9571 7.50035 11.875 7.50035C11.7929 7.50035 11.7116 7.48417 11.6357 7.45275C11.5598 7.42132 11.4909 7.37526 11.4328 7.31719L10.625 6.50859Z";

function Outline({ paths, size = 18 }) {
  return el("svg", { width: size, height: size, viewBox: "0 0 24 24", fill: "none", stroke: "currentColor",
    "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round", "aria-hidden": "true" },
    ...paths.map((d) => el("path", { d })));
}
function LearnMore({ onClick, mobile = false }) {
  return el("button", {
    type: "button", class: "discover-hero-learn" + (mobile ? " mobile" : " desktop"),
    "aria-label": "Scroll to learn more", onClick,
  }, el("svg", { width: 18, height: 18, viewBox: "0 0 20 20", fill: "none", "aria-hidden": "true" },
    el("path", { d: scrollHint, fill: "currentColor" })), "Scroll to learn more");
}

// A selected example is a numbered source reference. Actual user uploads receive
// a workspace path from Dotg's own attachment API; URLs are only for previews.
const exampleReference = (sample) => ({
  id: "example:" + sample.id, src: sample.image, label: sample.prompt, name: "Example", example: true,
});
const promptWithReferences = (prompt, references) => {
  const lines = references.map((reference, i) =>
    reference.path
      ? 'Image ' + (i + 1) + ': workspace file "' + reference.path + '" (' + reference.name + ')'
      : 'Image ' + (i + 1) + ': image URL ' + reference.src);
  return lines.length ? prompt + "\n\nReference images (numbered above):\n" + lines.join("\n") : prompt;
};

export function DiscoverHero({ title, subtitle, bot, models, modelsError, reloadModels, defaultModel, onGenerate, onExplore }) {
  const [active, setActive] = useState(0);
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 700px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 700px)");
    const sync = () => setMobile(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const [prompt, setPrompt] = useState("");
  const [references, setReferences] = useState(() => [exampleReference(discoverExamples[0])]);
  const [uploading, setUploading] = useState(false);
  const objectUrls = useRef(new Set());
  const gallery = useRef(null);
  const examples = discoverExamples;
  const current = examples[active];

  // Blob previews live only with this component; uploaded workspace files stay
  // on the original bot and are referenced by path in the submitted message.
  useEffect(() => () => {
    for (const url of objectUrls.current) URL.revokeObjectURL(url);
    objectUrls.current.clear();
  }, []);

  const removeReference = (id) => {
    setReferences((items) => {
      const reference = items.find((item) => item.id === id);
      if (reference?.objectUrl) {
        objectUrls.current.delete(reference.objectUrl);
        URL.revokeObjectURL(reference.objectUrl);
      }
      return items.filter((item) => item.id !== id);
    });
  };
  const uploadReferences = async (event) => {
    const selected = Array.from(event.currentTarget.files || []);
    event.currentTarget.value = "";
    if (!selected.length || uploading) return;
    if (!bot?.id) return failed(new Error("Connect a bot and the Dotg backend before uploading reference images."));
    // Validate the complete selection before uploading to avoid leaving unused
    // copies in the bot workspace when the UI is already full.
    if (selected.length > 6 - references.length) return failed(new Error("Maximum 6 reference images."));
    const invalid = selected.find((file) => !file.type.startsWith("image/"));
    if (invalid) return failed(new Error("Only images are supported: " + invalid.name));
    setUploading(true);
    try {
      for (const file of selected) {
        const uploaded = await uploadComposerAttachment(bot.id, file);
        const url = URL.createObjectURL(file);
        objectUrls.current.add(url);
        setReferences((items) => {
          if (items.length >= 6) { objectUrls.current.delete(url); URL.revokeObjectURL(url); return items; }
          return [...items, {
            id: uploaded.path, path: uploaded.path, name: uploaded.name,
            label: uploaded.name, src: url, objectUrl: url,
          }];
        });
      }
    } catch (error) {
      failed(error);
    } finally {
      setUploading(false);
    }
  };

  const choose = (i) => {
    if (i < 0 || i >= examples.length) return;
    setActive(i);
    setPrompt(examples[i].prompt);
    setReferences((items) => {
      const chosen = exampleReference(examples[i]);
      if (items.some((item) => item.example)) return items.map((item) => item.example ? chosen : item);
      return items.length < 6 ? [chosen, ...items] : items;
    });
    gallery.current?.children[i]?.scrollIntoView?.({ behavior: "smooth", inline: "center", block: "nearest" });
  };
  const random = () => {
    if (examples.length < 2) return choose(0);
    // Different from the current selection, even on a repeated random click.
    const offset = 1 + Math.floor(Math.random() * (examples.length - 1));
    choose((active + offset) % examples.length);
  };
  const scrollGallery = (step) => {
    const strip = gallery.current;
    if (!strip) return;
    const item = strip.querySelector("button");
    strip.scrollBy({ left: step * ((item?.getBoundingClientRect().width || 190) + 12) * 2, behavior: "smooth" });
  };

  // Keep one shared Composer. On phones, portal it above the fixed nav so
  // the hero's clipping/stacking context cannot hide the editor behind the fade.
  const composer = el(Composer, {
    variant: "discover-hero", bot,
    models, modelsError, reloadModels, defaultModel,
    references, onAddReferences: uploadReferences,
    onRemoveReference: removeReference, referenceBusy: uploading,
    text: prompt, setText: setPrompt,
    placeholder: "Describe an edit…",
    label: "Prompt", showPerm: false,
    onSend: () => !uploading && onGenerate?.(promptWithReferences(prompt.trim() || current.prompt, references)),
  });

  return el("section", { class: "discover-hero", "data-slot": "discover-hero", "aria-label": "Discover creative ideas" },
    el("div", { class: "discover-hero-background", "aria-hidden": "true" },
      el("img", { key: current.id, src: current.image, alt: "", loading: "eager", draggable: false, referrerPolicy: "no-referrer" })),
    el("div", { class: "discover-hero-shade", "aria-hidden": "true" }),
    el("div", { class: "discover-hero-center" },
      el("div", { class: "discover-hero-intro" },
        el("h1", { class: "discover-hero-title" }, title),
        el("h2", { class: "discover-hero-subtitle" }, subtitle),
        el("p", { class: "discover-hero-byline" }, "Dotg | Create anything"),
        el("p", { class: "discover-hero-caption" }, "Choose an example or describe your own creative idea.")),
      !mobile && el("div", { class: "discover-hero-prompt" }, composer),
      el(LearnMore, { onClick: onExplore })),
    el("div", { class: "discover-hero-bottom" },
      el("div", { class: "discover-hero-examples-head" },
        el("h3", null, "Examples"),
        el("button", { type: "button", class: "discover-hero-random", onClick: random },
          el(Outline, { paths: shufflePaths, size: 15 }), "Choose random")),
      el("div", { class: "discover-hero-examples-shell" },
        el("div", { class: "discover-hero-examples", ref: gallery, "data-slot": "discover-examples",
          role: "group", "aria-label": "Examples — select a picture to preview" },
          ...examples.map((sample, i) => el("button", {
            key: sample.id, type: "button", class: "discover-hero-example" + (i === active ? " selected" : ""),
            "aria-label": "Select example: " + sample.prompt, "aria-pressed": i === active,
            onClick: () => choose(i),
          }, el("img", { src: sample.image, alt: sample.prompt, loading: i < 4 ? "eager" : "lazy", draggable: false, referrerPolicy: "no-referrer" })))),
        el("button", { class: "discover-hero-arrow prev", type: "button", "aria-label": "Previous examples",
          onClick: () => scrollGallery(-1) }, el(Outline, { paths: ["m15 18-6-6 6-6"], size: 24 })),
        el("button", { class: "discover-hero-arrow next", type: "button", "aria-label": "Next examples",
          onClick: () => scrollGallery(1) }, el(Outline, { paths: ["m9 18 6-6-6-6"], size: 24 }))),
      el(LearnMore, { onClick: onExplore, mobile: true })),
    mobile && el(Portal, null,
      el("div", { class: "discover-mobile-composer-dock" },
        el("div", { class: "discover-hero-prompt" }, composer))));
}
