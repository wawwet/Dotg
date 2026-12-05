// A closed Markdown fence holds only a Library Unit ID, not a definition,
// URL, executable operation, or permission to mutate a board.
export function compositionReference(block) {
  if (block.open || block.lang !== "composition") return null;
  const unitId = block.text.trim();
  return /^r:[a-f0-9]{40}$/.test(unitId) ? unitId : null;
}
