# Agent worklog

## 2026-10-03 — Stable wallpaper during modal blur isolation

- Limit Safari wallpaper-blur isolation to full-viewport modal surfaces; contextual menus and small popovers retain the user-selected wallpaper blur.
- Preserve the wallpaper scale while a modal is open, changing only the wallpaper blur that would otherwise compose with the modal backdrop. This prevents the visible zoom jump on modal open and close.
- Do not alter background media storage, blur/dim settings, modal animation, or contextual-menu behavior. Verify the production web build and the modal/menu state calculation.

## 2026-09-30 — Relevance guardrails for network icon discovery

- Treat country TLDs and generic URL fragments such as `ru`, `mos`, and `edu` as context only: they must not individually query or loosely match the brand-icon catalogue.
- Keep a short entered abbreviation eligible only for an exact catalogue match; otherwise prefer the declared icon of the supplied website, and show no candidate rather than unrelated brands.
- Give a verified icon declared by the supplied website precedence over catalogue guesses. Mirror the same ranking and filtering in the Vite and native production routes, without changing App Store caching, selected-icon persistence, or uploaded files.
- Verify TypeScript/Vite and macOS Debug builds.

## 2026-09-30 — Russia-safe weather default and fresh network icon results

- Migrate the empty and legacy `Russia, Moscow` weather values to a valid Moscow location in both the web settings contract and native server defaults, so the weather request is actually issued on a fresh installation.
- When an icon-search title or URL changes on the result screen, invalidate and refetch both App Store and network candidates; do not let the network tab reuse a prior site's results.
- Preserve saved shortcuts, icon cache paths, and the explicit current-icon card. Verify the production web and native macOS builds.

## 2026-09-30 — Readable light-theme iCloud folder path

- Keep the iCloud folder-path chip deliberately subdued, but invert its foreground and surface to translucent dark values in the light theme so it remains legible.
- Do not change sync state, selected-folder storage, controls, or the dark-theme presentation; verify the production frontend build.

## 2026-09-30 — Version-scoped add-link onboarding

- Persist the first display of the “Создание ссылки в несколько шагов” introduction against the current app version, so later add-link sessions proceed directly to the form while a future version can introduce it once again.
- Keep this state isolated from spaces, shortcut data, background media, and all icon caches.
- Add a diagnostics-only “Сбросить онбординги” action to clear onboarding flags for review; verify the production frontend build and the open/close/reset flow in a browser when available.

## 2026-09-30 — Token-aware icon lookup and useful-source fallback

- Treat punctuation-separated title and domain segments as independent, ranked lookup terms while preserving the full name as the first, most-specific query.
- Run App Store and network discovery together for the result screen; when App Store returns no suitable candidates and the network does, open the network source immediately.
- Remove the generic Google globe favicon fallback: a placeholder is not an icon candidate. Keep only declared site assets and curated brand matches.
- Mirror source filtering and tokenization in Vite development and the native production server; verify web and macOS builds plus the DataLens-style lookup path.

## 2026-09-29 — Safari modal blur isolation

- While any overlay is open, render the wallpaper with zero blur and no compensating scale without changing the saved appearance settings.
- Keep the modal backdrop as the single full-viewport blur layer, avoiding Safari's tiled composition artifacts from a filtered wallpaper behind `backdrop-filter`.
- Verify the production frontend build and an opened settings modal in local Safari.

## 2026-09-29 — Repair missing local shortcut icon cache

- Detect cached `/icon-cache/` paths that no longer return image content, including Vite’s HTML fallback masquerading as a successful response.
- Restore only those missing cached assets by searching App Store with the saved title, then the network source as a fallback; cache the replacement locally and persist the replacement path in the existing spaces store.
- Do not alter `/user-icons/` uploads or icons whose local image content is still valid.
- Verify the restore path against known missing entries and run the production frontend and macOS builds.

## 2026-09-29 — Multi-source network icon discovery

- Replace the single official-page lookup behind `В сети` with parallel, quality-ranked sources: declared assets from the supplied site, a high-resolution Google domain favicon fallback, and Iconify’s curated brand collections.
- Keep the result set compact and deduplicated by source URL; return only a few independently useful options instead of visually identical favicon sizes.
- Use the entered title as the primary query for curated catalogues and the URL solely as a domain/official-site signal, preserving the existing picker, current-icon marker, and save paths.
- Mirror the source strategy in the Vite development API and native macOS production server; verify TypeScript/Vite and the macOS target build.

## 2026-09-29 — Official-site icon search for the network source

- Make the existing `В сети` source a domain-based official-asset lookup rather than a generic favicon or image search.
- Add matching development and production server routes that collect declared `apple-touch-icon`, web-manifest icons, SVG icons, and only then normal favicons; reject small raster candidates and keep source URLs deduplicated.
- Present returned candidates through the existing carousel without changing App Store ranking, custom upload, selection, or save behavior.
- Verify TypeScript/Vite and the macOS target build.

## 2026-09-29 — Reuse icon-result editor for URL changes

- Route existing URL edits directly to the established result-and-source picker instead of the legacy standalone “Изменить URL” form.
- Hydrate the result picker with the saved title, URL, and icon, show “Изменить ссылку”, and retain the same App Store, web, custom-source controls plus existing save handling.
- Keep the add flow unchanged: onboarding appears only for new links.
- Verify the TypeScript/Vite production build.

## 2026-09-28 — Compact result-source tabs and clear follow-up action

- Normalize the selected-preview label to the same SF typography and metrics used by the entry preview, so the placeholder and resolved icon do not appear to switch type styles.
- Use equal-width source tabs with concise labels: `AppStore`, `В сети`, and `Моя иконка`; retain the sliding active indicator inside the shared capsule.
- When revised title or URL enables a new lookup, emphasize only “Новый поиск” with the existing white secondary action; preserve blue as the Save action's primary affordance.
- Verify the production TypeScript/Vite build after the visual and state-class changes.

## 2026-09-28 — Add-link icon search result

- Add a post-search result state to the existing add-link flow, expanding the shared modal shell from the entry/search height to the result layout without reopening a modal.
- Keep the App Store tab interactive in this iteration with local demonstration candidates; selecting a candidate updates the large preview immediately. Network search remains a visual future-source tab and custom selection reuses the existing icon-settings workflow.
- Provide horizontal candidate navigation with directional controls that appear only when there is more content in that direction, preserve editable title and URL fields, and emphasize “Новый поиск” only after either field differs from the query that produced the result.
- Verify TypeScript production build and the browser-visible modal flow.

## 2026-09-28 — Add-link icon-search placeholder

- Add a third, non-networked onboarding state after the add-link details form.
- Render a cyclic three-position icon-search stack: the center placeholder fills through a bottom-to-top gradient mask, then shrinks into the left slot while the right placeholder expands into the center.
- Use the supplied onboarding artwork and Siri artwork only as placeholder candidates; no API, persistence, or save path is introduced.
- Respect reduced-motion preferences and verify the production frontend build.

## 2026-08-18 — Optional launey.local browser address

- Added a first-run permission prompt and persistent menu-bar action for configuring `launey.local`.
- The app keeps its server on localhost; after administrator approval it adds a hosts entry and opens the branded alias, with localhost fallback on refusal.
- Xcode build verification was attempted but is unavailable in this environment because only Command Line Tools are selected.

## 2026-08-18 — Toggle branded/local browser address

- Made the menu-bar action state-aware: it now offers `Вернуть localhost` when `launey.local` is active and switches back to setup after rollback.
- Persisted the toggle and updated the menu label immediately after each action.

## 2026-08-18 — Static release/changelog surfaces

- Replaced the animated `FlowingGradientBackground` in the What's New intro and release-notes view with a shared static blue/gray/amber gradient.
- Applied the same static treatment to the Settings changelog preview; page transitions, cards, copy, and controls remain unchanged.
- Verified with `npm run build` successfully.

## 2026-08-18 — Static release changelog modal backdrop

- Found a second, independent `ReleaseChangelogModal` that still mounted two animated gradient backgrounds.
- Replaced both dark/light instances with the same static blue/gray/amber radial gradient; release feed content and controls are unchanged.
- Verified with `npm run build` successfully.

## 2026-08-18 — Brightened static What's New artwork

- Increased the shared gradient brightness and warmth to better match the reference artwork.
- Removed the old black intro image and heavy dark overlay so the intro card uses the same readable static gradient as the release feed.
- Reduced the release-feed shade to a light tint without backdrop blur; build verified successfully.

## 2026-08-18 — Preserve Safari tint during custom-background switches

- Prevented the browser theme-color effect from applying the neutral fallback while adaptive colors for a custom image are still being sampled.
- The previous Safari tint now remains in place until the new image accent is ready, eliminating the gray flash during space changes.
- Verified with `npm run build` successfully.

## 2026-08-19 — Prevent wallpaper slider memory spikes

- Confirmed the expensive path: each pointer move previously updated full-screen wallpaper blur/dim CSS and forced Safari to re-composite the large image.
- Changed appearance sliders to keep a lightweight local preview value during drag and commit the wallpaper effect once on interaction end.
- Kept the final visual result unchanged while avoiding repeated full-page rasterization; build verified successfully.

## 2026-08-18 — Stable custom icon frames during space switches

- Diagnosed the perceived frame flash: the CSS border itself was static, but its underlying customizable surface was revealed over 440ms from opacity 0 with blur and scale.
- Disable that reveal only for icons carrying an inline custom border; regular icon loading and reveal behavior remains unchanged.
- Remove the separate 780ms minimum-loading floor from URL and folder tiles; cached content can now leave the translucent loading surface immediately instead of holding a dim frame after a space switch.
- Keep customized URL icons out of the generic loading state entirely; their persistent frame and surface no longer wait for the image `onLoad` event before rendering.
- Replace the custom frame's gradient/mask-composite paint with a native border and inset stroke; Safari no longer needs to asynchronously composite a masked sibling layer after a space switch.

## 2026-08-18 — Static system wallpaper for thermal and CPU relief

- Replace the full-screen animated blur-and-blend wallpaper with one static multi-radial-gradient layer that preserves the existing cool, warm, and deep-blue palette.
- Retain the previous dynamic renderer behind a disabled internal experiment flag, but remove its user-facing switch until it has a demonstrably lightweight replacement.
- Verify the production frontend build; the system wallpaper must no longer perform continuous animation work.

## 2026-08-18 — Isolating dynamic wallpaper from custom media

- Unmount the flowing gradient for image and video backgrounds, so its animated blur layers cannot be composited beneath custom media.
- Selecting a custom background automatically turns off the saved dynamic-background preference; it can be enabled again after returning to the system background.
- Pause, without disabling, the system background animation while any Launey modal or overlay is open; resume it when the overlay closes to avoid combining animated blur with modal backdrop compositing.

## 2026-08-15 — Directed iCloud Drive controls and status

- Replace the ambiguous single refresh action with explicit “Загрузить”, “Выгрузить”, and “Сменить папку” controls in one compact row below the iCloud state.
- Surface a short status and last-sync timestamp: “Актуально”, “Есть изменения”, “Не выгружено”, “Ошибка”, or “Синхронизация выключена”; use the status color to signal actionability.
- Return the selected folder path from the native iCloud status API, show it as an ellipsized folder chip with the full path in a native tooltip, and preserve the current compact card geometry.
- Verify the TypeScript build and Swift syntax after wiring status, manual upload/download, and folder selection paths.

## 2026-08-15 — iCloud Drive icon assets

- Make iCloud Drive workspace payloads use the same icon-asset bundle as manual Launey export/import, including cached site icons and user-uploaded images.
- Preserve the existing URL paths in spaces; the existing import path restores the matching files before the workspace renders on another Mac.
- Keep the user-selected-folder model and one-file workspace design; verify the web build and Swift syntax after removing the iCloud-only asset exclusion.

## 2026-08-14 — Confirming remote workspace changes

- Replace the blocking iCloud Drive refresh overlay with a compact bottom-right confirmation above the diagnostics-console launcher.
- Keep a newly found workspace pending until the user chooses “Применить” or “Отказаться”; neither action blocks the current workspace.
- On rejection, acknowledge that exact remote version locally and suppress the resulting one-off upload, preventing the same prompt from recurring or the remote state from being overwritten.
- Verify TypeScript build and preserve the existing three-minute poll.

## 2026-08-14 — Live iCloud Drive refresh state

- Poll the selected iCloud Drive workspace every three minutes while synchronization is enabled, in addition to the launch/new-tab check.
- When a newer remote workspace is found, blur and dim the current view with a non-interactive sync state, reuse the small animated dotted Launey logo from About, and announce the import in Russian.
- Suppress the next automatic upload after a remote import so two devices do not keep rewriting an unchanged workspace back and forth.
- Verify the UI compiles with TypeScript and preserve reduced-motion behavior through `DottedLogo`.

## 2026-08-14 — iCloud Drive workspace synchronization

- Use a user-selected `Launey` folder in iCloud Drive instead of CloudKit, because the current Personal Team cannot provision the iCloud capability.
- Store one atomic `workspace.launeysync` export payload with the existing export schema and modification time; do not sync icon caches or local media in this first pass.
- Enable from the existing Sync settings card, write after a short debounce, and on launch/new-tab compare the remote timestamp against the locally acknowledged version before importing.
- Keep the existing manual export/import workflow untouched as a full backup path; verify TypeScript build and native type checks, then exercise the flow in the local browser where available.

## 2026-08-13 — Persistent Launey Labs icon borders

- Keep the customized inline SVG border mounted and visible from the first tile frame instead of hiding it during icon loading.
- Exclude the border from the delayed 440ms content reveal so switching spaces cannot briefly show a customized icon without its frame.
- Keep the SVG border in the icon root's existing compositor layer instead of promoting it with its own `translateZ(0)` layer, preventing WebKit from attaching the frame a paint later during pager transforms.
- Replace the SVG paint-server border with an equivalent masked CSS gradient at `z-index: 9`, above the `z-index: 8` skeleton/reveal overlay that was visibly covering the frame for roughly 360–440ms.
- Render that CSS border as a dedicated child element rather than `::after`, because the tile loading system owns the same pseudo-element and its more-specific selector otherwise replaces the border with the skeleton overlay.
- Preserve the existing image, title, skeleton, and reduced-motion transitions; verify space switching in a local browser plus static checks.

## 2026-08-13 — Stable shortcut icons while editing URLs

- Preserve the current icon while a URL is empty, temporarily invalid, or still being typed instead of clearing it on every keystroke.
- Keep automatic icon discovery for new shortcuts, but identify a site only by its hostname (including its domain zone), ignoring paths, query parameters, and hashes.
- Debounce hostname changes for 1.5 seconds after the last edit; only a different valid hostname may start a new lookup in add or edit mode.
- Keep explicit icon replacement available through the icon picker and verify the behavior with TypeScript, ESLint, and a local browser.

## 2026-08-11 — Simplified no-update Sparkle alert

- Use Sparkle's standard user-driver delegate hook to suppress “Version History” only when a manual check confirms Launey is already current.
- Keep Sparkle's update checking, available-update flow, release notes, download, and installation behavior unchanged.
- Leave “Готово” as the sole acknowledgement action in the up-to-date alert.

## 2026-08-11 — Light-theme update card

- Give the 0.1.5 update card a true white inner canvas in the light interface theme while preserving the black gradient canvas in dark mode.
- Switch to the dark-on-light Launey release mark and keep the primary action blue with white button text.
- Render the supporting sentence in a secondary dark gray so it sits below the logo in the visual hierarchy.

## 2026-08-11 — Dark update-card gradient canvas

- Keep the 0.1.5 update card's inner gradient canvas near-black in both interface themes instead of switching it to white in the light theme.
- Preserve the existing outer card border and geometry while restoring screen-blended, saturated moving forms over the dark base.
- Use the dark Launey release mark and light supporting copy on this intentionally dark promotional island.

## 2026-08-11 — Disabled global search and unified release gradients

- Keep “Глобальный поиск” visible as a future source, but render it as a native disabled tab with subdued styling and a “Скоро” tooltip.
- Promote the restrained default-wallpaper colors to a shared Launey flow palette instead of maintaining separate home, update-card, welcome, outro, and light-release color sets.
- Use the same cold white, steel blue, deep blue, graphite-violet, muted amber, and pale steel circles across the default wallpaper and all 0.1.5 promotional gradients.

## 2026-08-11 — Short splash and legacy global icon cleanup

- Remove the lightweight `StartupSplash` implementation and its active app wiring while preserving the archived `ClassicStartupSplash` for a future first-browser-launch experience.
- Keep the Global Search tab as a deliberately empty future entry point, but remove its requests, state, validation, candidate rendering, and save path.
- Remove the legacy `/api/global-icon-search` and `/api/site-icons` routes and site-icon collectors from both the Vite development API and the native macOS production server.
- Keep App Store search, App Store automatic selection, icon caching, and custom image upload intact; automatic add-URL selection now stops cleanly when App Store has no match.
- Lift dark-theme input and icon-picker surfaces above the modal background with a light glass fill and a clearer border.

## 2026-08-11 — Faster cached-icon handoff

- Reduce the artificial tile hold from 1100ms to 780ms so cached icons start appearing soon after the ghost grid enters.
- Keep real loading authoritative: an icon that has not loaded or errored still remains in its placeholder regardless of the elapsed minimum.
- Complete image and title reveals over 440ms and dismiss the glass placeholder over 360ms, targeting a smooth total startup around 1.22 seconds.

## 2026-08-11 — Masked icon handoff and contextual wallpaper reset

- Render the wallpaper reset action only when a custom image or video background is active; standard animated wallpaper shows only “Изменить фон”.
- Keep a rounded 22px outer clip on framed URL icons before image decode so Safari cannot expose a square source frame while the SVG squircle mask resolves.
- Keep the same startup clip for `addFrame: false` icons; removing the decorative frame no longer disables the safety mask during compositing.
- Crossfade the glass loading surface over the decoded image for 420ms instead of removing the placeholder on the loading-state boundary.
- Reveal icon artwork inside the existing mask over 460ms with blur, scale, and a restrained 1.2% overshoot for a short fluid handoff.

## 2026-08-11 — Reliable macOS local-server startup

- Confirm from macOS network logs that repeated Xcode launches can overlap while the previous app still owns port 4242, producing `Address already in use` followed by repeated `Connection refused` checks.
- Make `ProductionWebServer.start()` wait for the `NWListener` to reach `.ready` and propagate `.failed` or a startup timeout instead of reporting an asynchronous bind as successful.
- Keep retrying listener creation while the previous process releases the port, and open the browser only after the existing HTTP readiness probe succeeds.

## 2026-08-11 — Visible icon-shaped loading placeholders

- Keep each URL tile's 86×86 root surface visible during loading instead of hiding the entire `CustomizableIcon` that carries the skeleton styling.
- Hide only the real icon surface and inline border while loading, then reveal those layers inside the existing glass placeholder through blur, scale, and opacity.
- Preserve folder placeholders and reveal their individual preview icons with the same content motion.
- Fade the glass frame styling away over the same 520ms interval so loaded artwork replaces the placeholder without a geometry jump.
- Hold the ghost state until 1100ms so the icon forms remain clearly visible for roughly half a second after the staged grid entrance begins.
- Refine the default wallpaper toward a restrained Apple optical palette: cold white, steel blue, deep blue, graphite-violet, and a single muted amber accent on black.
- Stretch the moving forms and reduce their blur from 96px to 62px, while lowering secondary opacity so the light feels more defined without competing with interface text.

## 2026-08-11 — Top-to-bottom startup choreography and wallpaper reset

- Reveal startup content in a visual cascade: search, space heading and controls, bottom navigation, then the tile skeleton grid.
- Keep real shortcut artwork as the final loading layer while leaving every control interactive immediately.
- Add a matching “Сбросить” action beside “Изменить фон” with an 8px gap; it restores the living default background and resets its blur and dim controls to 0%.
- Replace the static blue fallback beneath the flowing blobs with pure black so all visible color comes from the moving lava-lamp forms.
- Disable the new entrance choreography when reduced motion is requested.

## 2026-08-11 — Living default background and header entrance

- Move the reusable flowing-gradient primitives into the `FlowingGradientBackground` component stylesheet instead of coupling them to the What's New modal.
- Render six slow CSS blobs behind the default wallpaper only, using a restrained blue, violet, cyan, coral, amber, and navy palette.
- Keep the living gradient mounted as the base layer and crossfade custom images or videos above it, so wallpaper decoding never exposes a static blue frame.
- Reveal the date over 820ms and the clock over 920ms through blur, opacity, a small upward movement, and scale so they join the startup rhythm instead of appearing before tiles.
- Disable continuous and entrance motion under `prefers-reduced-motion`.
- Verify default versus custom backgrounds, header entrance, existing modal gradients, build checks, and browser output.

## 2026-08-11 — In-place startup skeletons

- Keep `StartupSplash` and its archived classic variant in the codebase, but disable the splash path behind a single constant.
- Render the workspace and search interaction immediately instead of gating them on wallpaper readiness.
- Hydrate from the synchronous localStorage snapshot when available and never show the true empty-space state before storage hydration completes.
- Give each existing URL or folder tile an independent glass skeleton for its icon and title; reveal its real content when the underlying images load or reach a terminal error.
- Keep each tile skeleton visible for at least 850ms, then reveal cached content over 520ms with a small deterministic stagger.
- Preserve the title's centering transform in its dedicated reveal animation so labels return to their original geometry.
- Decode custom image wallpapers before marking them ready, then crossfade images and videos over the built-in gradient for 1000ms.
- Use a slow, per-tile liquid shimmer for this first iteration; defer a shared grid-wide mask.
- Show a compact weather skeleton only while the first weather value is unresolved.
- Verify filled and genuinely empty spaces, image completion, weather loading, reduced motion, build checks, and browser output.

## 2026-08-11 — Lightweight startup splash

- Preserve the previous flowing-gradient and dotted-logo splash as `ClassicStartupSplash` so it can be reused later.
- Replace the active new-tab splash with a 1000ms static Launey logo pulse: small and blurred, briefly clear at full size, then small and blurred again.
- Replace the black cover with a transparent 30px backdrop blur whose soft mask clears radially from the center to the edges.
- Render the shell from the first frame in a blurred, slightly enlarged state and start its reveal after 40ms.
- Complete the radial blur reveal and logo pulse within a 1000ms splash window so cached icons have more time to settle.
- Remove palette extraction, flowing circles, dotted-logo sequencing, footer copy, and forced multi-second holds from the active path.
- Verify with TypeScript/build and a browser visual check.

## 2026-08-02 — Folder header editing flow

- Keep the closed folder menu behavior unchanged, but make “Редактировать” inside an open folder enter its inline reorder mode.
- Show only the overflow button in the normal folder header and replace it with “Сохранить” while editing.
- Reuse the existing blur/glow transition language from space controls for the overflow/save swap.
- Reset folder editing whenever the folder opens or closes; verify statically without running an application build.

## 2026-08-01 — Automatic wallpaper readability

- Analyze newly uploaded local images on a small offscreen canvas while the existing file button shows “Подготовка фотографии…” and a progress ring.
- Base the recommendation on average luminance plus the brighter quartile so isolated dark areas do not hide an otherwise bright wallpaper.
- Convert the result into the existing `backgroundDim` control; keep video and URL backgrounds unchanged and preserve manual adjustment in Settings.
- Confirm completion with: “Фон подготовлен для лучшей читаемости. Затемнение можно изменить в настройках.”
- Verify with TypeScript/static checks only; the user owns application builds.

## 2026-08-01 — Folder zoom transition

- Open folders from the pressed folder preview's viewport rectangle.
- Animate only shell transform and opacity; keep backdrop blur static for drag performance.
- Reverse the geometry on close and use a crossfade when reduced motion is enabled.
- Verify with TypeScript checks only; the user owns application builds.
- Keep the folder backdrop fully visible from its first frame so blur precedes the shell zoom.
- Hide the folder overflow menu while editing and restore it with a scale/fade layout transition after saving.
- Reuse the space-title blur/glow language for the overflow button and `GlowSwap` for the edit/save label.
- Make the closed folder preview surface a static backdrop layer and apply a stable 28px blur behind its mini-icons.
- Remove `clip-path: shape()` and compositor transforms from that backdrop because Safari drops blur for the combined layer.
- The pager transform and viewport mask isolate tiles from the wallpaper backdrop; render and blur the active wallpaper inside the folder preview instead.

## 2026-09-29 — Icon-picker contrast affordances

- Keep the current-icon marker as a clean blue check badge without a dark surface-coloured ring, so it reads consistently on both light and dark artwork.
- Give only network-search candidates a neutral light canvas in the dark theme; this preserves the original artwork while keeping transparent black marks legible.
