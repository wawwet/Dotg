// Render the real Home page to test opening its gallery without a configured backend.
import { h, render, HomePage } from "/amb/vendor/hairline-live.mjs";
import { Composer } from "../../components/composer.js";
import { Gallery } from "../../components/gallery.js";

window.addEventListener("error", (event) => { (window.__errs = window.__errs || []).push(String(event.message)); });
render(h(HomePage, { bot: null, models: [], defaultModel: "", Composer, Gallery }), document.getElementById("app"));
