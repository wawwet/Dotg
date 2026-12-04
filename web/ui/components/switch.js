// 开关：只有开 / 关两态的设置。样式只在 design/components/switch.css。
import { createElement as h } from "react";
import htm from "htm";
const html = htm.bind(h);

// —— 开关：只有开 / 关两态的设置 ——
export function Switch({ value, onChange, disabled, label, size }) {
  return html`<button type="button" role="switch" className=${`switch${size ? ` ${size}` : ""}`} aria-checked=${!!value} aria-label=${label} title=${label}
    disabled=${disabled} onClick=${() => onChange(!value)}></button>`;
}
