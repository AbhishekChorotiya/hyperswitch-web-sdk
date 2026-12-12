// Barrel: the message lookup, locale switching and React bindings for the visible frames.
export { configureLocale, message } from "./intl.js";
export { I18nProvider, useLocaleTag, useMessage } from "./provider.jsx";
export { setDocumentLocale } from "./resolve.js";
export { mergePresentation, type Presentation, readPresentation } from "./presentation.js";
