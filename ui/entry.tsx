import { createRoot } from "react-dom/client";
import { App } from "./main.js";

const host = document.getElementById("app");
if (!host) throw new Error("DotG application shell is missing");
createRoot(host).render(<App />);
