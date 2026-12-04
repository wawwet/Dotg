// Home header: the Dotg logo (Ibrim's drawing, shipped as-is) and the name, one link back to Home.
// Pinned to the top of the Discover scroll pane (sticky, see css/home.css); .is-scrolled adds the
// cardboard.ai-style backdrop bar once the pane scrolls. Design values live in design/tokens/home.css.
import { useEffect, useRef } from "react";
import { html } from "./ui.js";

const logo = new URL("../assets/dotg-logo.png", import.meta.url).href;

export function HomeHeader() {
  const ref = useRef(null);
  useEffect(() => {
    const el = ref.current;
    const scroller = el?.closest(".discover");
    if (!el || !scroller) return;
    const onScroll = () => el.classList.toggle("is-scrolled", scroller.scrollTop > 0);
    onScroll();
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => scroller.removeEventListener("scroll", onScroll);
  }, []);
  return html`<a ref=${ref} className="home-header" href="#/home">
    <img className="home-header-logo" src=${logo} alt="" width="985" height="870" dir="ltr" draggable="false" />
    <span className="home-header-name">Dotg</span>
  </a>`;
}
