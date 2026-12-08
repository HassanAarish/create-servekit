/**
 * Feature markers inside template files. A block is kept when its feature is
 * enabled and removed when it isn't; the marker lines themselves are always removed.
 *
 *   // @feature auth          # @feature auth          <!-- @feature auth -->
 *   …only with auth…          …                        …
 *   // @end                   # @end                   <!-- @end -->
 *
 * Any comment style works: only "@feature <name>" and "@end" on their own lines matter.
 * Blocks can't be nested.
 */
const START = /^\s*(?:\/\/|#|<!--)\s*@feature\s+([\w-]+)\s*(?:-->)?\s*$/;
const END = /^\s*(?:\/\/|#|<!--)\s*@end\s*(?:-->)?\s*$/;

export function applyMarkers(text, enabled, file = "file") {
  const lines = text.split("\n");
  const out = [];
  let current = null; // the feature of the open block, if any

  lines.forEach((line, index) => {
    const start = line.match(START);
    if (start) {
      if (current) throw new Error(`${file}:${index + 1}: nested @feature blocks aren't supported`);
      current = start[1];
      return;
    }
    if (END.test(line)) {
      if (!current) throw new Error(`${file}:${index + 1}: @end without @feature`);
      current = null;
      return;
    }
    if (!current || enabled.has(current)) out.push(line);
  });

  if (current) throw new Error(`${file}: @feature ${current} is never closed with @end`);

  // Removing a block can leave two blank lines in a row; formatters allow one.
  return out.join("\n").replace(/\n{3,}/g, "\n\n");
}

/** True if the text contains any marker (used to skip binary-safe copies of plain files). */
export const hasMarkers = (text) => /@feature\s|@end\b/.test(text);
