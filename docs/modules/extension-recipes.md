# Safe Extension Recipes (`docs/modules/extension-recipes.md`)
> Step-by-step recipes for adding a canvas tool, an optional STEM engine or library, and a new locale without breaking the timestamp, replay, cover, or parity invariants.

## Adding a Canvas Tool
1. Extend the interaction state machine in `src/js/core/tools.js :: Interaction`, preserving `p.t` on every generated point.
2. Register the tool button and shortcut in `src/js/ui/toolbar.js :: initToolbar`, and handle the command in `src/js/app.js :: App`.
3. Add the render case in `src/js/core/render.js :: drawObject`, plus SVG parity in `src/js/export.js :: exportSvg`.
4. If the tool draws over covers or during replay, confirm the paint-order filter still wins — see `Raw Index Slicing Cover Leak`.
5. Verify with `npm run smoke:new`, `node scripts/i18n-check.js`, and `npm run test:web`.

## Adding a STEM Engine or Optional Library
1. Prefer pure JS or vendored WASM, and pair any optional native path with a clean PWA fallback per `Pure JS First With Optional Desktop Native WASM`.
2. Declare the asset in `src/vendor/libraries.json` with `sharedRelPath` and an allow-listed download URL, then load it through `src/js/core/lib-loader.js :: loadScriptLibrary`.
3. Surface readiness through `src/js/ui/library-inspector.js` so a missing library prompts instead of failing silently.
4. Verify with `node --test test/wishlist-features.test.mjs` and `npm run test:web`.

## Adding a Locale
1. Create the dictionary next to the existing seven under `src/locales/`, using the English sentence as the key.
2. Register it in `src/js/i18n.js :: LANGUAGES`.
3. Verify with `node scripts/i18n-check.js` and keep parity at 100% — see `I18n Parity Gate`.

## Adding a Cross-App Bridge
1. Create one new companion module under `electron/` rather than growing the upstream-owned entry points.
2. Add a single require and dispatch hook in `main.js`, keeping its diff minimal for upstream pulls per `Upstream Minimal MainJS With Dual Circuit And Hybrid CAS`.
3. Resolve configuration through `electron/global-resources.cjs` instead of hard-coding paths or ports.
4. Verify with `node --test test/ecosystem-bridges.test.mjs`.
