// Contenteditable compatibility for Dotg's existing chat draft, @ references,
// command insertion, and focus selection. No parallel prompt state/store.
// The editor remains the one real focusable field; no hidden textarea.
export function composerText(el) {
  if (!el) return "";
  return (el.innerText ?? el.textContent ?? "").replace(/\r/g, "").replace(/\n$/, "");
}

function selectionOffset(el, end = false) {
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || !el.contains(sel.anchorNode)) return composerText(el).length;
  const point = end ? (sel.isCollapsed ? sel.anchorNode : sel.focusNode) : sel.anchorNode;
  const offset = end ? (sel.isCollapsed ? sel.anchorOffset : sel.focusOffset) : sel.anchorOffset;
  if (!point || !el.contains(point)) return composerText(el).length;
  const range = document.createRange();
  range.selectNodeContents(el);
  range.setEnd(point, offset);
  return Math.min(range.toString().length, composerText(el).length);
}

function pointAt(el, index) {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
  let remain = Math.max(0, Number(index) || 0);
  let node;
  while ((node = walk.nextNode())) {
    if (remain <= node.textContent.length) return [node, remain];
    remain -= node.textContent.length;
  }
  return [el, el.childNodes.length];
}

export function selectComposerRange(el, start, end = start) {
  if (!el) return;
  const selection = window.getSelection();
  if (!selection) return;
  const range = document.createRange();
  const [from, a] = pointAt(el, start);
  const [to, b] = pointAt(el, end);
  range.setStart(from, a);
  range.setEnd(to, b);
  selection.removeAllRanges();
  selection.addRange(range);
}

export function bindComposerEditor(el) {
  if (!el || el.dataset.composerBound === "true") return el;
  el.dataset.composerBound = "true";
  // Legacy host code expects textarea.value / selectionStart /
  // selectionEnd / setSelectionRange. Keep those semantics on the
  // actual contenteditable instead of duplicating the editable field.
  Object.defineProperties(el, {
    value: {
      configurable: true,
      get: () => composerText(el),
      set: (value) => { el.textContent = String(value ?? ""); },
    },
    selectionStart: {
      configurable: true,
      get: () => selectionOffset(el),
    },
    selectionEnd: {
      configurable: true,
      get: () => selectionOffset(el, true),
    },
    setSelectionRange: {
      configurable: true,
      value: (start, end) => selectComposerRange(el, start, end),
    },
  });
  return el;
}
