// 下拉框：行右侧的下拉选择框（magpie .proto.pick），展开是 Menu。样式只在 design/components/dropdown.css。
import { createElement as h } from "react";
import { useRef, useState } from "react";
import htm from "htm";
import { Icon, Menu } from "./ui.js";
const html = htm.bind(h);

/**
 * 行右侧的菜单按钮（magpie .proto.pick）。
 * block：整行选择框——占满一行、整行都能点，文字靠左（超长末尾省略、悬停看全称 title），下拉三角固定在框内最右侧，
 * 展开的列表和框同宽、左对齐。title 不给时用当前项的文字（是字符串时）。
 * 键盘：回车、空格或 ↓ 展开；列表里 ↑↓ 移动、回车选中、Esc 收起，焦点回到框上（Popover 关闭时还回去）。
 * options 是 [value, text, note?, disabled?]；id 透传给按钮（label 的 for 用）。
 */
export function Dropdown({ value, options, onChange, disabled, label, width = 260, align = "right", block = false, title, id }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const cur = options.find((o) => o[0] === value);
  const text = cur ? cur[1] : value || "—";
  const full = title ?? (typeof text === "string" ? text : undefined);
  const onKeyDown = (e) => {
    if (e.key !== "ArrowDown" || open || disabled) return;
    e.preventDefault();
    setOpen(true);
  };
  return html`<button type="button" id=${id} className=${`pick${block ? " block" : ""}`} ref=${ref} disabled=${disabled} aria-haspopup="menu" aria-expanded=${open} aria-label=${label}
      title=${block ? full : undefined} onClick=${() => setOpen((v) => !v)} onKeyDown=${onKeyDown}>
      <span className="v">${text}</span><${Icon} name="chevDown" />
    </button>
    ${open && html`<${Menu} anchor=${ref.current} width=${block ? ref.current?.offsetWidth || width : width} align=${block ? "left" : align} label=${label} class=${block ? "block-pop" : ""}
      onClose=${() => setOpen(false)} items=${options.map(([v, text, note, itemDisabled]) => ({ label: text, note, disabled: itemDisabled, cur: v === value, onSelect: () => v !== value && onChange(v) }))} />`}`;
}
