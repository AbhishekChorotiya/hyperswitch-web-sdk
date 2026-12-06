import { messageListenerRequiresHelper } from "./rules/message-listener-requires-helper.js";
import { navigationOnlyInLoader } from "./rules/navigation-only-in-loader.js";
import { noHtmlSinks } from "./rules/no-html-sinks.js";
import { noWildcardTargetOrigin } from "./rules/no-wildcard-target-origin.js";
import { workaroundRequiresDocs } from "./rules/workaround-requires-docs.js";

/** @import { TSESLint } from "@typescript-eslint/utils" */

/** Security and architecture rules from docs/20-developer-experience.md §2. */
export const rules = {
  "no-wildcard-target-origin": noWildcardTargetOrigin,
  "no-html-sinks": noHtmlSinks,
  "message-listener-requires-helper": messageListenerRequiresHelper,
  "workaround-requires-docs": workaroundRequiresDocs,
  "navigation-only-in-loader": navigationOnlyInLoader,
};

/**
 * The flat-config plugin object. Named export only, like the rest of the code base (doc 04 §1).
 * @type {TSESLint.FlatConfig.Plugin}
 */
export const plugin = {
  meta: { name: "@repo/eslint-plugin" },
  rules,
};

/**
 * `recommended` registers the plugin as `hyperswitch` and enables every rule except
 * `navigation-only-in-loader`, which only makes sense for code that runs in a browser frame.
 * `message-listener-requires-helper` allows no file by default; set `allowedFiles` per package.
 */
export const configs = {
  /** @type {TSESLint.FlatConfig.Config} */
  recommended: {
    name: "hyperswitch/recommended",
    plugins: { hyperswitch: plugin },
    rules: {
      "hyperswitch/no-wildcard-target-origin": "error",
      "hyperswitch/no-html-sinks": "error",
      "hyperswitch/message-listener-requires-helper": "error",
      "hyperswitch/workaround-requires-docs": "error",
    },
  },
};

plugin.configs = configs;
