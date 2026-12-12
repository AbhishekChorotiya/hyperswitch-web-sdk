# 16 · Theming, Localization and Accessibility

## 1. Theming: standards we build on

| Standard | Use |
|---|---|
| **W3C Design Tokens Format Module 2025.10** (DTCG, stable) | The theme input format and our built-in themes. `$value`, `$type`, aliases `{color.brand}`, groups, and the `color` / `dimension` / `fontFamily` / `fontWeight` / `duration` / `shadow` / `border` / `typography` types |
| **Three-tier token architecture** (primitive → semantic → component), used by Material 3, Adobe Spectrum, Salesforce SLDS, GitHub Primer, Shopify Polaris | How tokens are organized |
| **CSS Custom Properties** | Runtime delivery inside frames (`--op-color-text-primary`) |
| **CSS Shadow Parts naming model** (`::part()`) + standard pseudo-classes (`:hover`, `:focus-visible`, `:disabled`, `:invalid`, `:checked`) | The vocabulary for targeted overrides |
| **`prefers-color-scheme`**, **`prefers-reduced-motion`**, **`forced-colors`** media features | Automatic adaptation |
| **CSS Font Loading API** (`FontFace` descriptors) | Custom fonts |

Our iframes are cross-origin, so merchant CSS cannot reach inside them, and real `::part()` cannot cross a frame boundary. We therefore accept the **same model as data** and apply it inside the frame after sanitizing it.

## 2. Token architecture

```
Tier 1  Primitive (ref)    color.blue.600 = #2563eb, space.4 = 16px, radius.md = 6px …   (SDK internal, not public)
Tier 2  Semantic (sys)     color.action.primary, color.text.primary, color.surface.default,
                           color.border.default, color.feedback.error, typography.body, radius.control,
                           space.control.padding-inline, size.control.height, focus.ring …  (PUBLIC)
Tier 3  Component          input.background, input.border, button.background, tab.selected.border …  (PUBLIC, optional)
```

- **Semantic tokens are the main public surface.** About 40 tokens cover 90% of branding needs (colour, type, shape, density).
- **Component tokens** default to aliases of semantic tokens. Merchants override them only for fine control.
- Every public token has a **stable name**, a **DTCG type**, a **default per colour scheme**, and is documented. The list is generated from `core/packages/assets/tokens/**/*.tokens.json` (`@openpurchase/assets`; tier 1 primitives sit in a `ref` group and are not emitted).

### 2.1 Public semantic tokens (initial set)

| Group | Tokens |
|---|---|
| `color.text` | `primary`, `secondary`, `placeholder`, `disabled`, `on-action`, `link` |
| `color.surface` | `default`, `raised`, `sunken`, `selected` |
| `color.border` | `default`, `strong`, `selected` |
| `color.action` | `primary`, `primary-hover`, `primary-pressed` |
| `color.feedback` | `error`, `error-surface`, `success`, `warning`, `info` |
| `color.focus` | `ring` |
| `typography` | `body`, `label`, `caption`, `heading` (DTCG `typography` composite: fontFamily, fontSize, fontWeight, lineHeight, letterSpacing) |
| `font` | `family.base`, `family.mono`, `size.base` |
| `radius` | `control`, `container`, `pill` |
| `border` | `width.control`, `width.focus` |
| `space` | `unit`, `control.padding-block`, `control.padding-inline`, `stack.gap`, `inline.gap` |
| `size` | `control.height`, `icon` |
| `shadow` | `control`, `container`, `focus` |
| `motion` | `duration.fast`, `duration.normal`, `easing.standard` |

## 3. Public theming API

```ts
interface Appearance {
  /** Built-in base theme. Themes are DTCG token sets shipped with the SDK. */
  theme?: 'default' | 'minimal' | 'contrast' | 'none';
  /** 'light' | 'dark' | 'system' (prefers-color-scheme). */
  colorScheme?: 'light' | 'dark' | 'system';
  /** Token overrides in DTCG format (or a flat shorthand, see below), per color scheme. */
  tokens?: DesignTokens | { light?: DesignTokens; dark?: DesignTokens };
  /** Targeted overrides for named parts and states (Shadow Parts model). */
  parts?: Partial<Record<PartSelector, PartStyle>>;
  /** Label presentation. */
  labels?: 'above' | 'floating' | 'hidden';
  /** Density preset; maps to space/size tokens. */
  density?: 'comfortable' | 'compact';
}
```

**DTCG form** (tools such as Figma Tokens Studio and Style Dictionary export it directly):

```json
{
  "color": {
    "action": { "primary": { "$type": "color", "$value": { "colorSpace": "srgb", "components": [0.39, 0.4, 0.95], "hex": "#6366f1" } } },
    "text":   { "primary": { "$type": "color", "$value": "{brand.ink}" } }
  },
  "radius": { "control": { "$type": "dimension", "$value": { "value": 8, "unit": "px" } } }
}
```

**Flat shorthand** (same token paths, values as CSS strings) for hand-written configs:

```ts
appearance: {
  tokens: { 'color.action.primary': '#6366f1', 'radius.control': '8px', 'font.family.base': 'Inter, system-ui' },
  parts: { 'input:focus-visible': { boxShadow: '0 0 0 3px {color.focus.ring}' } }
}
```

Both forms normalize to the same internal token map.

### 3.1 Parts and states

`PartSelector` = `<part>` or `<part>:<state>` or `<part>::<pseudo-element>`.

| Parts (stable, documented) | States |
|---|---|
| `input`, `label`, `error-text`, `help-text`, `select`, `checkbox`, `radio`, `tab`, `tab-icon`, `tab-label`, `accordion-item`, `saved-method`, `button`, `link`, `container`, `divider`, `wallet-row` | `:hover`, `:focus-visible`, `:active`, `:disabled`, `:invalid`, `:checked`, `:selected` (custom state, like CSS `:state(selected)`) |
| pseudo-elements | `::placeholder`, `::selection` |

`PartStyle` is a **allowlisted** subset of CSS properties (typography, colour, background colour, border, radius, padding, shadow, outline, transition). Values may reference tokens with `{token.path}`.

### 3.2 Sanitizer (security)

- Only known parts, states and properties are allowed. Anything else is dropped and reported through `logLevel: 'warn'`.
- Values are parsed with a CSS value tokenizer, not regex. These are rejected: `url()`, `image-set()`, `expression()`, `attr()`, `var()` (only `{token}` references are allowed), `@import`, `\` escapes, `</`, and values over 200 characters.
- Layout properties that could create overlay or clickjacking risk inside the frame (`position`, `inset`, `z-index`, `transform`, `display`, `visibility`, `opacity < 0.5`) are not allowed.
- Focus visibility is protected: a `:focus-visible` override must keep a visible indicator, either `outline` or `box-shadow` with non-zero width, or the default ring is restored (WCAG 2.4.7 / 2.4.11).

### 3.3 Delivery inside frames

**Built so far:** one default light theme (`--op-*` variables from `core/packages/assets`, 43 today), the layer order below in `apps/sdk/src/shared/styles/tailwind.css`, and delivery as an **external hashed stylesheet** linked from `element.html` (allowed by `style-src 'self'`), with no inline `<style>`, no `style` attributes in our HTML and no `adoptedStyleSheets`. Not built: merchant tokens, `parts`, the sanitizer, other themes, dark mode. Steps 1, 2, 3 (constructable stylesheets) and 6 below are the target.

1. Normalize: DTCG/flat → resolve aliases → resolve per colour scheme.
2. Compile into a CSS custom-property block plus part rules, using `data-part` attributes and the state attributes React Aria sets (`[data-part="input"][data-focus-visible] { … }`).
3. Apply through **constructable stylesheets** (`adoptedStyleSheets`), so CSP can stay `style-src 'self'`. The HTML never contains `style` attributes (the build checks prerendered shells). React's `style` prop, which React Aria uses for positioning and visually hidden text, is applied through the CSSOM, which `style-src 'self'` allows.
4. **Cascade layers** fix the order: `@layer op.base, op.components, op.utilities, op.theme, op.merchant`. Tailwind utilities live in `op.utilities`; token variables in `op.theme`; sanitized merchant `parts` in `op.merchant`, so they win without `!important`.
5. Components use only semantic and component variables. Tailwind's `@theme inline` block maps the token variables to utilities (written by hand in `tailwind.css` today; generating it from the DTCG files is planned), so utilities such as `bg-surface` resolve to `var(--op-color-surface-default)`, never raw values.
6. `forced-colors: active` → tokens map to system colours (`CanvasText`, `Field`, `Highlight`) automatically.

### 3.4 Built-in themes

These are token files, not code: `core/packages/assets/tokens/themes/{default,minimal,contrast}.{light,dark}.tokens.json`. `none` gives an unstyled baseline with only semantic defaults, for merchants who bring all the tokens.

### 3.5 Fonts

```ts
fonts?: Array<
  | { cssUrl: string }                                                      // e.g. Google Fonts CSS URL (allowlisted host)
  | { family: string; src: string; weight?: string; style?: string; display?: FontDisplay; unicodeRange?: string } // FontFace descriptors
>;
```

- Fonts load with the **CSS Font Loading API** (`new FontFace(family, src, descriptors)`) inside each frame. Sources must be `https:` URLs on an allowlisted host (build-time configurable for self-hosting). `font-display: swap` is the default.

### 3.6 React Native

- The same DTCG token files feed the RN theme. A build step converts them to JS objects with numeric units, and the `parts` model maps to RN style props for the same named parts.

## 4. Localization

| Standard | Use |
|---|---|
| **BCP 47** | Locale identifiers |
| **ICU MessageFormat** | String format (plurals, selects, arguments) |
| **ECMA-402 `Intl`** | Numbers, currency (`Intl.NumberFormat`), dates, country and region names (`Intl.DisplayNames`), list formatting, plural rules |
| **Unicode CLDR** | Comes through `Intl`; we do not ship our own country, currency or date data |

- **Built so far:** `apps/sdk/src/shared/i18n/messages.ts` is a typed `en` lookup (`message(key)`, `MessageKey`) for the card labels, placeholders and the 8 card error keys. FormatJS, catalog files, locale resolution and RTL are not built yet.
- **Catalogs** (target) live in `@openpurchase/assets/locales/<bcp47>.json`, with flat, dotted, semantic keys (`card.number.label`, `error.card_number_invalid`).
  - `en` is the source catalog. A generated `MessageKey` type turns a missing key into a compile error.
  - CI checks that all catalogs are complete. At runtime a missing key falls back to `en` and is reported.
- **Resolution:** `Intl.LocaleMatcher`-style best fit over `[options.locale, ...navigator.languages]` against the supported list, then `en`.
- **Format:** FormatJS. `@formatjs/cli` precompiles catalogs at build time (no parser in the browser); `react-intl` formats in frames and `@formatjs/intl` in core. The resolved locale also feeds React Aria's `I18nProvider` ([26 §10](./26-tech-stack.md#10-internationalization-formatjs)).
- **RTL:** `dir` comes from `Intl.Locale(…).getTextInfo?.().direction`, with a static fallback list. CSS uses **logical properties** only (`margin-inline-start`, `padding-block`). Card number, expiry and CVC inputs are always `dir="ltr"`.
- **Countries, regions and currencies** use `Intl.DisplayNames`. The ~1 MB of country, state and currency name JSON from the old approach is not needed. Subdivision (state) **codes and names** still need data: they come from `@openpurchase/assets/geo/subdivisions/<cc>.json` (ISO 3166-2), loaded only when a state field is shown.
- **Server messages:** the backend localizes `unified_message` using the `Accept-Language` header (`unified_translations` table), so the SDK sends `Accept-Language` with the resolved locale ([10](./10-backend-api-contracts.md)). Customer-facing decline messages come from the server; generic errors come from our catalog.
- Merchant string overrides go through `localeOverrides: { [locale]: Partial<Record<MessageKey, string>> }` and are plain text only.

## 5. Accessibility (WCAG 2.2 AA)

| Area | Rule |
|---|---|
| Names | Every control has an accessible name (a visible label or `aria-label` when `labels: 'hidden'`) |
| Errors | `aria-invalid`, `aria-describedby` pointing to the error text; on submit, focus moves to the first invalid field and a polite live region announces the error count |
| Frames | Each iframe has a localized `title`; the controller iframe has `aria-hidden="true"` and `tabindex="-1"` |
| Keyboard | Fully operable. Controls are built on React Aria Components, which implement the WAI-ARIA Authoring Practices (tabs, disclosure, radio group, combobox, dialog). `Escape` emits `escape`. |
| Focus | Always visible (2.4.7, 2.4.11), with at least 3:1 contrast. Enforced by the sanitizer. |
| Overlay | Two layers. The loader's `<dialog>` (`showModal()`) makes the host page inert, traps focus, restores the previously focused element on every close path, locks host scroll and has an `aria-label` ("Payment verification", an English constant until the loader can use the catalog). Inside the frame, the overlay view is `role="dialog"` with `aria-modal="true"` and `aria-labelledby` pointing at its heading, and takes focus on mount |
| Overlay controls | A Close button (the only SDK-owned control) and Escape; a backdrop click does nothing. After any outcome the frame and Close are removed and a `role="status"` "Confirming your payment…" message is shown, with focus back on the dialog. A frame redirect that has sent no message for 60 s adds a status hint that it is taking longer and the customer can close the window |
| Overlay layout | Full screen on a phone; on a larger viewport a centred panel, 600×400 for the 3DS challenge and 600×640 for a redirect page. Only class names are tested (jsdom has no layout) |
| Target size | At least 24×24 CSS px (2.5.8) |
| Contrast | Debug mode warns when merchant tokens give a text contrast below 4.5:1 or a UI component contrast below 3:1 |
| Motion | `prefers-reduced-motion` turns transitions and skeleton shimmer off |
| Forced colours | System colour mapping (§3.3) |
| Autocomplete | Correct `autocomplete` tokens per the HTML spec (`cc-number`, `cc-exp`, `cc-csc`, `cc-name`, `email`, `tel`, `address-line1`, `postal-code`, `country`) (1.3.5) |
| Redundant entry | Prefilled and known values are not asked for again (3.3.7) |
| Accessible authentication | No cognitive tests; OTP and 3DS fields allow paste (3.3.8) |
| Screen readers | Card brand changes announced; saved methods are a radio group with brand, last4 and expiry in the name |

**Not verified in a real browser:** the modal focus trap and Escape from inside the nested cross-origin frame (Escape pressed while focus is in the ACS frame is not seen by the overlay; the loader's `cancel` event covers the dialog itself), the phone and desktop layouts, the opaque canvas on a dark host page (the overlay sets no `color-scheme`), the iOS Safari scroll-lock limitation, and the Storybook a11y checks (stories were built, not run).
