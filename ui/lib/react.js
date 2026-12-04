// Keep the established HTM component API while rendering with React.
// Native DOM props are normalized at this boundary; newly written TSX calls
// React directly. There is only one renderer and hooks implementation.
import { createElement, Fragment, createContext } from "react";
import { createRoot } from "react-dom/client";
export { Fragment, createContext };
const roots = new WeakMap();
const propsMap = {
  class: "className", for: "htmlFor", tabindex: "tabIndex", maxlength: "maxLength",
  minlength: "minLength", contenteditable: "contentEditable", autocomplete: "autoComplete",
  autofocus: "autoFocus", spellcheck: "spellCheck", crossorigin: "crossOrigin", srcset: "srcSet",
  readonly: "readOnly", cellpadding: "cellPadding", cellspacing: "cellSpacing", colspan: "colSpan",
  rowspan: "rowSpan", referrerpolicy: "referrerPolicy", "stroke-width": "strokeWidth",
  "stroke-linecap": "strokeLinecap", "stroke-linejoin": "strokeLinejoin", "stroke-dasharray": "strokeDasharray",
  "stroke-dashoffset": "strokeDashoffset", "fill-rule": "fillRule", "clip-rule": "clipRule",
  "fill-opacity": "fillOpacity", "stroke-opacity": "strokeOpacity",
  "vector-effect": "vectorEffect", "clip-path": "clipPath", "color-interpolation-filters": "colorInterpolationFilters",
  onDblClick: "onDoubleClick", onMouseEnter: "onMouseEnter", onAnimationEnd: "onAnimationEnd",
};
const camel = name => name.startsWith("--") ? name :
  name.replace(/^-ms-/, "ms-").replace(/-([a-z])/g, (_, letter) => letter.toUpperCase());
function styleObject(cssText) {
  const style = globalThis.document?.createElement("i").style;
  if (!style) return undefined;
  style.cssText = cssText;
  return Object.fromEntries(Array.from(style, name => [camel(name), style.getPropertyValue(name)]));
}
export function h(type, props, ...children) {
  if (typeof type === "string" && props) {
    props = Object.fromEntries(Object.entries(props).map(([key, value]) => {
      if (key === "style") return [key, typeof value === "string" ? styleObject(value) :
        value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [camel(k), v])) : value];
      return [propsMap[key] || key, value];
    }));
  }
  return createElement(type, props, ...children);
}
export function render(node, container) {
  let root = roots.get(container);
  if (node == null) {
    root?.unmount();
    roots.delete(container);
    return;
  }
  if (!root) { root = createRoot(container); roots.set(container, root); }
  root.render(node);
}
