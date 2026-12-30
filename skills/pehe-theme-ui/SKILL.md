---
name: pehe-theme-ui
description: Maintain and debug the pehe theme's hero, article aside banner, TOC (fumadocs streamline), TailwindCSS v4 styling, monochrome design system, high-resolution golden-ratio hero layout, unified homepage dividers, and motion consistency. Use when editing themes/pehe layouts, input.css, toc.css/toc.js, aside-banner.html, hero partials, home/divider.html, or diagnosing why a dev/build UI change is not visible.
---

# pehe Theme UI Design & Debugging

Scope: `themes/pehe/layouts/partials/home/*`, `themes/pehe/layouts/partials/content/aside-banner.html`, `themes/pehe/layouts/partials/content/aside-toc.html`, `themes/pehe/layouts/partials/content/toc-mobile.html`, `themes/pehe/assets/css/toc.css`, `themes/pehe/assets/js/toc.js`, `themes/pehe/assets/css/input.css`, `themes/pehe/assets/css/article.css`, `themes/pehe/layouts/_default/list.html` (archive TOC). Root site overrides live in `config/_default/params.toml` (site-specific data only; theme templates must stay generic).

## Design Contracts

### Color
- Hero and article banner are **monochrome neutral**. Use `ink`, `ink-muted`, `text-dimmed-*`, `bg-dimmed-*`, `zinc-*`, black/white opacity. Do **not** use `accent`, blue, green, violet, or brand-color SVG icons in these areas.
- Social icons in hero/banner must be monochrome like `layouts/partials/content/social-media.html` (footer): color `text-zinc-900 dark:text-zinc-300` and stripped icon name (see pitfall below).
- Banner top cover: neutral `bg-zinc-50` + `from-zinc-900/8 via-zinc-900/2` gradient + neutral dot pattern; dark uses white opacity. No blue/accent.
- Roles line (`GEEKER / GAMER / BLOGGER`) is neutral `text-zinc-500 dark:text-zinc-400`.
- Banner border experiment result: **no outer border in light mode**; dark mode gets `dark:border dark:border-white/10`.

### Hero Layout
- Full-bleed background/section: `.ds-hero-root` uses `w-screen max-w-none left-1/2 -translate-x-1/2`. Never use `max-w-full` here: the ancestor `<main class="max-w-7xl ...">` caps it to the content column (background stops short of viewport edges). Verify `rect.left === 0`, `rect.right === innerWidth`, and no horizontal overflow on desktop and mobile.
- Golden ratio: `.ds-hero-top` wraps **only** left main + right stats aside (not `LATEST` feature). CSS fallback is `min-height: 76.4svh` via `@utility ds-hero-top-golden`; desktop JS overrides it dynamically: on 2K/4K (`min-height: 1200px`) center = `headerH + 38.2% * (innerHeight - headerH - latestCardHeight/2)` (subtract header and the half-visible `LATEST` card); on 1080p center = `headerH + 38.2% * (innerHeight - headerH)` because `LATEST` is fully below the fold. Verify `(center - headerH) / usable === 0.382`, not `center / innerHeight === 0.382`. `ds-hero-content` has `md:pt-0` and `.ds-hero-root` uses `md:justify-start` so the wrapper stays anchored at viewport top.
- `LATEST` position by desktop viewport height: **never hide** `.ds-hero-feature` at any resolution. 1080p-class viewports (`width >= 48rem` and `height < 1200px`) push the whole card just below the first screen (`top = innerHeight`); tall 2K/4K viewports (`height >= 1200px`) show roughly **half the card above the fold** via the inline `updateFeaturePeek` script in `hero.html` (computes margin from card height and subtracts active entry-animation translate). When measuring in JS during the entry animation, always subtract the element's current transform translateY, otherwise the offset is off by the animation displacement.
- Mobile is intentionally separate: normal flow, golden utility is desktop-only (`@media (width >= 48rem)`). Always test 390px width.
- Unified divider: `home/divider.html` is the single source for every homepage divider (hero/LATEST plus the two `section-divider.html` slots around Selection Post). All use the same full-width monochrome gradient lines (`flex-1`) + 4px center dot, `gap-4`, `animate-divider-left/right` scaleX entry, and `animate-divider-breathe` wrapper. Only the first divider (hero/LATEST) passes `indicator: true`, rendering a 14px monochrome downward chevron under the dot with `animate-divider-nudge`; JS positions the wrapper using `.ds-divider-row` so the chevron hangs below the midpoint without shifting the line. Do not reintroduce `bg-accent` or different dot/line sizes. Wrapper spacing is passed via `class`: hero uses `ds-hero-divider` + `max-md:-my-9` (compensates doubled mobile gap; chevron adds ~12px below the line); section slots keep `h-28 md:h-32 lg:h-36`. On desktop JS centers the hero divider between hero block bottom and the computed `LATEST` top (`desiredTop`) **after** setting the dynamic hero height; on 1080p it sits near the fold, on 2K/4K halfway to the half-visible card. Recompute both divider shift and feature margin whenever card height, fonts, or viewport height changes.
- In the centered desktop wrapper, children must use `md:self-center` (or no self alignment). `md:self-start` on `.ds-hero-side` breaks centering and pushes the stats card into the header.

### Article Aside Banner
- Width 360px (`max-w-90`), five-block vertical rhythm `mb-9`, slogan `Chance favors the prepared mind!` stays one line.
- Typography must match `#article` / `.prose`: `.ds-article-banner` is included in the `article, .prose` selectors in `article.css` (18px/32px, letter-spacing 0.02em, `"chws" 1, "kern" 1`, optimizeLegibility, antialiased).
- Translation line: **Chinese only, static text**, no ticker/scroll JS. Use `site.Params.slogan_hover`; fallback to first `heroMottoPhrases` entry. Do not reintroduce `#ds-banner-ticker` or its script. `heroMottoPhrases` remains multilingual because the hero typewriter uses it; don't delete those config entries unless asked.
- Social row: centered (`justify-center gap-4`), real `/` separator `<span>` elements between valid links, monochrome footer-style icons.
- Banner must remain non-sticky; only TOC "On this page" is sticky at 96px on article pages.

### Motion
- Soft motion baseline = right stats card: `transition duration-400` with Tailwind default easing `cubic-bezier(0.4, 0, 0.2, 1)`. Use `duration-400` for pills, links, tags, stats cells, banner tags/socials. Avoid 200ms/350ms snappy transitions.
- Hover lift: `hover:-translate-y-0.5` plus subtle shadow (`hover:shadow-sm/lg/xl`).
- Social accordion in hero: `aria-expanded` toggles `md:aria-expanded:w-44` and label `group-aria-expanded:max-w-32`. **Must use `transition-all duration-400` on both button and label** because width/max-width are not in Tailwind's default `transition` property list. Using `transition` makes width snap instantly.
- Keep `motion-reduce:transition-none` on banner interactive elements.

### TOC (Fumadocs streamline)
- **Must preserve** the fumadocs streamline track: SVG `.toc-track` (inactive curved line), `.toc-indicator` (active range clip-path), `.toc-dot` (moving dot) generated by `toc.js`. Do not replace with plain borders/bullets or change the path math unless adjusting alignment consistently.
- Styling lives in `themes/pehe/assets/css/toc.css`, imported by `input.css`. Use CSS variables on `:root` and **`html.dark`** (not `:where(.dark)` — see pitfall) for line, active line, text, hover/active text, surface hover.
- Motion tokens: `--toc-ease: cubic-bezier(0.4, 0, 0.2, 1)`, `--toc-duration: 400ms`. Apply to links, dot, indicator, mobile trigger/dialog. Keep `stroke-dashoffset`/clip-path transitions.
- Desktop TOC: sticky at `top-24` (96px) inside article aside; title "On this page" and a separated footer comment link (`border-t pt-4 mt-4`, `text-xs uppercase tracking`), both neutral `text-zinc-500 dark:text-zinc-400`, `transition-colors duration-400`, hover to zinc-900/zinc-200. No arbitrary bracket color classes.
- Scroll area: hidden scrollbar, mask fade top/bottom 16px, `max-height: calc(100vh - 12rem)`, plus `padding-bottom: 14px` so the last non-scrolling item is not cut by the fade. `.toc-inner` is `position: relative; padding: 2px 0 2px 12px`; links have rounded hover background and depth indentation (`data-depth` 0–5), and `.toc-inner` has `margin-left: 8px` so the outermost dot/track is not clipped by `.toc-scroll-area`.
- Mobile: trigger pill fixed bottom-right (visible <768px), dialog bottom sheet with rounded top corners, blur backdrop, safe-area padding, `data-active` highlight; `toc.js` clones the desktop nav into `#toc-mobile-list` once. Never clone the nav in page scripts too.
- Archive list page (`_default/list.html`): dynamically builds `#archive-toc` from `.archive-list h3/h4`, generates anchor IDs (must dedupe same-day titles), then `toc.js` enhances it. Its TOC is very tall (hundreds of links, e.g. 700 / 22k px), so scroll-area offset bugs surface only here — always test `/blog/` when touching `toc.js` or `toc.css`.

### TailwindCSS v4 Rules
- No bracket arbitrary classes (`[...]`) in hero/banner markup; use standard utilities. Only JS selectors may contain brackets (`btns[0]`, `[data-ticker-item]`).
- Custom values live in `@theme` in `input.css` (`ink`, `ink-muted`, `accent`, `text-2xs/3xs`, `animate-hero-enter-*`, `ease-spring`). Structural one-offs use `@utility` in `input.css`, not `custom.css`/`theme.css`.
- Supported patterns verified on Tailwind v4.3.5: `bg-radial`, `bg-linear-...`, `mask-radial-*`, `bg-size-(--var)`, `data-active:`, `aria-expanded`, `text-2xs`, `max-w-90/150`. `to-px` gradient stop is unsupported; use `via-2%` style stops.
- Not-by-AI badge uses two `<img>` with `dark:hidden`/`dark:block` (not CSS `bg-[url()]`).
- Pseudoseparators (`·`, `/`, `#`) are real `<span>` elements.

## Bug Playbook (avoid repeats)

1. **"Dev doesn't show my change"**
   - Do not assume code failed. Check dev HTML and CSS first:
     `curl -s http://127.0.0.1:1313/<path>/ | grep -o '<expected class>'`
     and fetch the `main.min.<hash>.css` linked in HTML to confirm the class exists.
   - Run `pnpm build:css` after template class changes; grep `themes/pehe/assets/css/main.css` for the generated class.
   - Hugo dev renders to memory and can lag ~1-2s; re-curl after sleep. Browser may cache old CSS hash — hard refresh or verify loaded filename.
   - **Never kill the dev server** on port 1313.
2. **Tailwind class missing / utility not generated**: grep compiled `main.css`; if absent, the class is unsupported/misspelled. Prefer standard utilities or add `@utility`/`@theme` in `input.css`, then rebuild.
3. **Hero background not full width**: inspect section rect vs `innerWidth` and ancestor `max-width`/`padding`. Fix with `w-screen max-w-none`; confirm `documentElement.scrollWidth === clientWidth` on 1920x1080 and 390x844.
4. **Hero not centered on golden ratio**: inspect `.ds-hero-top` rect and compute `(center - headerH) / (innerHeight - headerH - (tallViewport ? cardHeight/2 : 0))` — must be ~0.382 on 1080p, 2K and 4K. On 4K/2K the center is **not** `0.382 * innerHeight`; header and the half-visible `LATEST` card are excluded. If off, check `md:self-start`, margins `my-auto`, missing `md:pt-0`, feature accidentally inside wrapper, or stale JS not overriding `min-height`.
5. **Animation snaps / too harsh**: check `getComputedStyle(el).transitionProperty`. If animating width/max-width/height with `transition`, it is not animated — switch to `transition-all` (or explicit properties) and `duration-400`. Match the stats card easing/duration.
6. **Colored brand icon despite `fill-current`**: `layouts/partials/icon.html` injects raw SVG; SVGs like `mastodon-color.svg` have baked fills. Strip `(-full)?-color$` and pass the cleaned name to the partial (`$clean` in banner, `$cleanIcon` in hero), matching footer's `social-media.html`.
7. **Banner typography drift**: compare computed `fontSize`, `lineHeight`, `letterSpacing`, `fontFeatureSettings`, `textRendering`, `webkitFontSmoothing` of `.ds-article-banner` against `#article`. Ensure `.ds-article-banner` remains in `article.css` base + mobile selectors.
8. **Slogan wraps**: measure `Range.getClientRects().length` on `.ds-article-banner__slogan-main`; must be 1. Check width 360px and font-size 18px.
9. **Icon row spacing**: centered row uses `justify-center`, not `justify-between`; separators only between valid social links (use a counter for skipped entries).
10. **Dev-only check**: use Playwright with `NODE_PATH=/home/eallion/.npm/_npx/e41f203b7505f1fb/node_modules node <script>`, Chrome at `/usr/bin/google-chrome`, args `['--no-sandbox']`. Capture console errors, overflow, computed styles, and screenshots in light/dark.
11. **Dark TOC variables not applying**: `:where(.dark)` has zero specificity and loses to `:root`. Always write `html.dark { ... }` and `html.dark .selector` for dark TOC overrides.
12. **TOC dot/indicator drifts or disappears after TOC scrolls (archive page)**: `getItemCenter` must use coordinates relative to `toc-inner`'s content box: `elRect.top - innerRect.top + elRect.height / 2`. **Do not add `scrollArea.scrollTop`** — `elRect` and `innerRect` scroll together, so adding it double-counts and shifts dot/path by scrollTop. Verify on `/blog/`: click a deep entry, wait for smooth TOC scroll, assert `dotCenter === linkCenter` and dot rect is inside `.toc-scroll-area`.
13. **Mobile archive TOC doubled (1400 links instead of 700)**: `list.html` and `toc.js setupMobilePopover` both cloned the nav into `#toc-mobile-list`. `toc.js` owns cloning; page scripts should only build `#archive-toc`. Assert `#toc-mobile-list a` count equals desktop link count.
14. **TOC link jumps to wrong article / scrollspy highlights wrong entry**: archive IDs generated from text can collide when Chinese titles strip down to the same date (e.g. multiple posts on `Nov 6, 2022`). Dedupe with a `usedIds` Set and suffix `-2`, `-3`; assert zero duplicate header IDs and every `href` resolves to an existing target.
15. **Hover highlight sticks on mobile/touch**: wrap `:hover` rules for mobile trigger/close/list links in `@media (hover: hover)` so touch leave no stale background.
16. **TOC mask cuts last item**: bottom fade starts at `calc(100% - 16px)`; add bottom padding on `.toc-scroll-area` (currently 14px) and keep mask 16px so non-scrolling last link stays fully readable.
17. **JS bundle change not visible in dev**: footer `js.html` bundles theme JS via Hugo `resources.Concat` + fingerprint (filename hash changes after edit). In dev the bundle may lag 1–2s or be cached; verify the served bundle contains the new function (minified names differ — grep `scrollTop`/selector strings), then wait/reload. Don't kill port 1313.

## Verification Checklist
- `pnpm build:css` (no errors) then `hugo --gc --minify -d /tmp/opencode/<dir>`; optionally exampleSite build.
- Playwright at 1920x1080, 2560x1440, 3840x2160 and 390x844: hero left/right = viewport, usable-area golden center = 0.382 (header + half-visible `LATEST` subtracted on 2K/4K), all three dividers share the same line/dot style and only the hero/LATEST divider has the 14px chevron, no horizontal overflow, no console errors.
- Article page: banner 360 wide, slogan 1 line, roles 1 line, tags not clipped, translation Chinese only and static, no ticker DOM/script, typography equals article body, socials centered with separators, light border 0px / dark 1px white/10.
- Hover/accordion: width animates gradually; transition duration 0.4s; light/dark screenshots.
- TOC desktop/mobile (`/blog/` archive + an article page): fumadocs track/indicator/dot render; unique anchor IDs, no duplicate links in mobile list; after clicking a deep archive TOC entry and after page/TOC scrolling, dot stays aligned and within the visible scroll area; mobile trigger/dialog open/close works; no console errors or horizontal overflow; light/dark colors correct.
- Keep root/theme changes uncommitted unless user asks to commit.
