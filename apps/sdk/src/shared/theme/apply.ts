// Applies a compiled theme to a document through one adopted stylesheet, with a token-only fallback.
const FALLBACK_NOTE = "constructable stylesheets are not supported, only token overrides apply";

interface Applied {
  sheet?: CSSStyleSheet;
  fallbackNames: Set<string>;
}

const applied = new WeakMap<Document, Applied>();

/**
 * Replaces the document's theme sheet with `text`. Without constructable stylesheets only `vars` are set,
 * through the CSSOM (allowed under `style-src 'self'`); never a `<style>` element or a style attribute.
 * Returns a note when the fallback was used.
 */
export function applyTheme(
  doc: Document,
  text: string,
  vars: ReadonlyMap<string, string>,
): string | undefined {
  let state = applied.get(doc);
  if (!state) {
    state = { fallbackNames: new Set() };
    applied.set(doc, state);
  }
  const view = doc.defaultView;
  if (view && "replaceSync" in view.CSSStyleSheet.prototype && "adoptedStyleSheets" in doc) {
    if (!state.sheet) {
      state.sheet = new view.CSSStyleSheet();
      doc.adoptedStyleSheets = [...doc.adoptedStyleSheets, state.sheet];
    }
    state.sheet.replaceSync(text);
    return undefined;
  }
  const style = doc.documentElement.style;
  for (const name of state.fallbackNames) if (!vars.has(name)) style.removeProperty(name);
  state.fallbackNames = new Set(vars.keys());
  for (const [name, value] of vars) style.setProperty(name, value);
  return FALLBACK_NOTE;
}
