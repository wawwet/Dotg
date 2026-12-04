import "@fontsource-variable/geist";
import "@fontsource-variable/geist-mono";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./globals.css";
import hairline from "@lucasmarkes/hairline/package.json";
import type { CSSProperties } from "react";
import { createRoot } from "react-dom/client";
import { Assembly } from "./components/assembly";
import { Catalogue } from "./components/catalogue";
import { Footer, Topbar } from "./components/chrome";
import type { Tab } from "./components/tabs";
import { FIGURES, type FigureId } from "./lib/figures";
import { paste } from "./lib/snippets";

// Only static upstream examples enter the code viewer; escape them rather than injecting source as HTML.
const escape = (value: string) => value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char]!);
const code = Object.fromEntries(
  FIGURES.map(({ id, name }) => [id, paste(name, id).map(({ label, file, code }) => ({
    label, file, html: `<pre class="shiki"><code>${escape(code.trimEnd())}</code></pre>`,
  }))]),
) as Record<FigureId, Tab[]>;

const at = (index: number) => ({ "--i": index }) as CSSProperties;

function Preview() {
  return (
    <>
      <Topbar previewVersion={hairline.version} />
      <div id="top" className="mx-auto max-w-[1080px] px-[clamp(18px,5vw,28px)] pt-[clamp(48px,9vh,96px)]">
        <section aria-labelledby="preview-title" className="hero-rise grid grid-cols-[minmax(0,1fr)] justify-items-center text-center">
          <h1 id="preview-title" className="hero-title" style={at(0)}>A new interface for <em>DotG</em>.</h1>
          <p className="hero-sub" style={at(1)}>A standalone preview of the Hairline design and components.</p>
          <div className="hero-get" style={at(2)}>
            <a className="btn btn-primary press" href="#figures">Explore figures</a>
          </div>
          <div className="hero-art" style={at(3)}><Assembly /></div>
        </section>
      </div>
      <div id="figures" className="scroll-mt-16">
        <Catalogue
          code={code}
          header={<header><h2 className="col-h1">Every figure, by what it <em>draws</em>.</h2></header>}
          end={<p className="col-end">This preview does not replace any existing DotG screens.</p>}
        />
      </div>
      <Footer />
    </>
  );
}

createRoot(document.getElementById("root")!).render(<Preview />);
