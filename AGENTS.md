# Palo — AI Agent Guide

Palo is a minimalist, accessibility-first Astro 6 theme for creative portfolios, blogs, and artist/studio websites. Its visual design system is **config-driven**: almost every global token (brand identity, colors, typography, spacing, borders, radius, navigation, portfolio/blog layouts, and contact settings) lives in `src/config.yaml`.

> **Design Rule for All AI Agents**: Always configure visual style through `src/config.yaml` first before touching component styles. Do **not** invent preset style libraries or split heading/body fonts—work from the user's answers to design a tailored single-font, OKLCH-coherent site.

---

## 1. Key Files & Commands

### Core Files
- `src/config.yaml` — Global site, metadata, branding, colors, single font family, navigation, layout, typography, border, radius, component defaults, portfolio, blog, and contact configuration (validated by Zod at build time via `src/utils/validateConfig.ts`).
- `src/navigation.ts` — Top navigation links/dropdowns (`navigationItems`) and social links (`socialConfig`).
- `src/pages/index.astro` — Homepage Hero, Features, CreativeSection, FeaturedProjects, and LatestPosts.
- `src/contactForm.ts` — Contact form field definitions and options.
- `src/projectTypes.ts` — Portfolio project type categories and aspect-ratio labels.
- `src/content/posts/` & `src/content/projects/` — Markdown/MDX content collections with co-located images (`./cover.jpg`).
- `src/assets/scss/base/_root.scss` & `src/layouts/DefaultLayout.astro` — OKLCH color scale generation and local `@font-face` / CSS custom property injection.

### Essential Commands
- `npm run dev` — Start local Astro dev server (`http://localhost:4321`) with `config.yaml` HMR validation.
- `npm run palo:font -- "<Google Font Name>"` — Download a Google Font locally into `public/fonts/`, select optimal variable/static files, and measure `capHeightOffset` + valid `weights`.
- `npm run palo:check` — Validate `src/config.yaml` schema, verify local font files & weight hints, check public asset paths, and audit OKLCH WCAG 2.2 AA contrast.
- `npm run build` — Run production static build (`./dist/`).
- `npm run test:config` / `npm run test:palo-ai` — Run configuration and onboarding script tests.

---

## 2. Interactive AI Site Onboarding Protocol

Enter this workflow whenever the user asks to initialize, customize, personalize, or set up their site (e.g., *"setup my site"*, *"customize Palo"*, *"帮我搭建网站"*, *"初始化网站"*, *"定制风格"*).

### Rules for the Interview
- **Speak in the user's language** (Chinese, English, etc.).
- **Never dump raw YAML keys or 20 questions at once.** Ask **2–3 natural questions per round** across 3 concise rounds.
- **Accept vague answers gracefully**: If the user says *"dark minimalist photography site"* or *"温暖有设计感的独立博客"*, propose concrete design choices (font name, hex palette, border/radius feel, layout mode) and ask them to confirm or tweak.

### 3-Round Progressive Interview

1. **Round 1 · Identity & Purpose (你是谁 & 站点定位)**
   - What is the site name (and optional tagline / author name)?
   - What do you do (photographer, designer, musician, developer, studio, writer), and is the focus primarily Portfolio, Blog, or both?
   - What is the primary site language (English, Chinese, bilingual)?

2. **Round 2 · Aesthetic Mood & Visual Character (气质与视觉性格)**
   - What atmosphere or visual references do you like (e.g., Swiss editorial, brutalist industrial, warm magazine, moody dark studio, playful maker)?
   - Any preferred accent/brand colors, and do you prefer `light`, `dark`, or `auto` (system-following) by default?
   - Based on Round 1 + Round 2, **propose a bespoke visual direction** for confirmation:
     - 1 versatile **Google Font** (single family for both headings and body)
     - `primary` / `secondary` / `neutral` / `outline` hex colors tailored to Palo's OKLCH engine
     - Typography proportions (`baseFontSize`, `desktopHeadingScale`, `uppercaseDisplayText`), `border`, and `radius` character.

3. **Round 3 · Layout, Navigation & Launch Details (版面、导航与收口)**
   - Portfolio preference: immersive image overlay (`overlay`, `full` width) or clean editorial cards (`standard`, `container` width)? Keep custom circular cursor, smooth scroll, and `Cmd+K` launcher?
   - Which top menu items should stay (`Home`, `Portfolio`, `Blog`, `Contact`, etc.), and what are your real social links / contact email?
   - Should the template's demo posts/projects stay for reference or be archived/cleared?

### No-Terminal / Web Chat Fallback Mode (ChatGPT Web, DeepSeek Web, etc.)
If you do **not** have shell or file-editing tools:
1. Run the exact same 3-round interview.
2. Output:
   - The exact font install command for the user to run locally: `npm run palo:font -- "<Google Font Name>"`
   - Exact updated sections (or full file snippets preserving comments) for `src/config.yaml`, `src/navigation.ts`, and `src/pages/index.astro`
   - The final verification command: `npm run palo:check && npm run dev`

---

## 3. Google Fonts Selection & Installation Rules

- **Single All-Purpose Font Only**: Palo intentionally uses **one font family** (`branding.font`) across both headings and body text, establishing hierarchy via `weights.body`, `weights.accent`, `weights.heading`, and fluid `typography` scales. Do **not** split heading and body into separate font families.
- **What Makes a Great Palo Font**:
  - Must exist on **Google Fonts** (never pick proprietary/non-Google fonts like Avenir, Gotham, or Helvetica Neue).
  - Must be legible at `16px` paragraph size **and** expressive in large display headings.
  - Must have wide weight range—ideally a **Variable Font** (`wght` axis spanning e.g. `300..700` or `100..900`) or at least 3 distinct weights covering body (`300`/`400`), accent (`500`), and heading (`600`/`700`/`800`).
  - Match the user's script/language needs (e.g., Latin geometric/humanist/grotesque/serif/mono, or CJK-capable Google Fonts when needed).
- **Installation Command**:
  Always install the chosen font via:
  ```bash
  npm run palo:font -- "<Exact Google Font Name>"
  ```
  Then copy the printed `name`, `path`, `weights`, and measured `capHeightOffset` into `src/config.yaml` under `branding.font`.
- **Network Sandbox Rule**:
  If `palo:font` fails because network access is blocked in your sandbox, **do not** retry blindly or `curl` arbitrary URLs. Tell the user to run `npm run palo:font -- "<Exact Google Font Name>"` in their local terminal and paste back the output, or continue configuring the rest of the files and leave that one command for them to run.

---

## 4. Palo OKLCH Color Engine Contract

`src/assets/scss/base/_root.scss` and `src/layouts/DefaultLayout.astro` generate full palettes from `branding.colors` using CSS Relative Color Syntax in OKLCH. Follow these rules when designing palettes:

| Token | How Palo Derives Scales | Design Constraint |
| --- | --- | --- |
| `neutral` | `--color-neutral-100` is forced to pure white (`oklch(100% 0 0)`). Levels `200..900` keep your `neutral` chroma `c` and hue `h` at lightness `95%..15%`. | **MUST be low-chroma (`c <= 0.04`)**—use a subtle warm stone, cool slate, or pure gray hex. High-chroma `neutral` values tint every card and dark-mode background (`neutral-900` at L=15%). |
| `primary` | `100..500` keep `c` and `h` at lightness `90%, 80%, 70%, 60%, 50%`. Light-mode `--link-color` uses **`primary-400` (L=60%)** on white. | Avoid pale yellow/lime/cyan `primary` colors if high link contrast is needed, because `L=60%` on white can fall below 4.5:1 WCAG AA. |
| `secondary` | `100..500` keep `c` and `h` at lightness `90%, 80%, 70%, 60%, 50%`. Dark-mode `--link-color` uses **`secondary-100` (L=90%)** on `neutral-900`. | Pair `secondary` with `primary` as a complementary or tonal accent that stays crisp when raised to `L=90%` on dark backgrounds. |
| `outline` | Focus indicator color (`--brand-outline`). | Keep high-visibility (`#ffffff` or crisp accent/contrast color). |
| `info / success / warning / error` | `_root.scss` applies tuned lightness/chroma curves for semantic alerts. | Keep Palo's defaults unless the user explicitly asks to customize status colors. |

---

## 5. Config Parameter Visual Map (`src/config.yaml`)

| Design Choice | `src/config.yaml` Fields | Notes |
| --- | --- | --- |
| Site identity & URLs | `site.name`, `site.titleSeparator`, `metadata.*` | Keep `metadata.siteUrl` valid URL; `title` & `description` power SEO/OG tags. |
| Theme & interactions | `site.defaultTheme` (`auto`/`light`/`dark`), `site.darkModeToggle`, `site.launcher`, `site.enableCustomCursor`, `site.hideScrollbar`, `site.smoothWheelScroll`, `site.backToTop` | Match mood: quiet editorial sites often disable custom cursor; playful/studio sites often enable it. |
| Logo | `branding.logoLight`, `branding.logoDark`, `branding.textLogo`, `branding.logoSize` | If user has no custom image logo, set `logoLight: ''` and `logoDark: ''` and set `textLogo` (supports `**bold**` and `*accent*`, e.g. `Stu**dio**`). |
| Font & alignment | `branding.font.name`, `branding.font.path`, `branding.font.weights.{body,accent,heading}`, `branding.font.capHeightOffset` | Always populate from `npm run palo:font` output. |
| Navigation & header | `navigation.fixedHeader`, `navigation.headerBackgroundOpacity`, `navigation.headerBackgroundBlur`, `navigation.desktopMenuAlignment`, `navigation.activeStyle`, `navigation.navList.*` | `activeStyle`: `wavy` / `underline` / `bold` / `boldwavy` / `boldunderline`. |
| Type scale & voice | `typography.baseFontSize`, `typography.lineHeightScale`, `typography.mobileHeadingScale`, `typography.desktopHeadingScale`, `typography.headingLineHeightScale`, `typography.uppercaseDisplayText` | Dramatic display: `desktopHeadingScale: 1.55–1.75`, `uppercaseDisplayText: true`. Quiet editorial: `1.25–1.4`, `false`. |
| Geometry (sharp vs soft) | `border.global` + overrides, `radius.global` + overrides (`card`, `button`, `badge`, `modal`, etc.) | Brutalist/Swiss: `radius.global: '0px'`, crisp borders. Friendly/modern: `0.75rem–1.5rem` radius, subtle `0.075rem–0.1rem` borders. |
| Portfolio presentation | `portfolio.defaults.{layout,width,gap,columns,showTags,showStats}`, `portfolio.{listPage,typePage,tagPage,featuredComponent}` | `layout`: `overlay` (immersive image cards) or `standard` (text below image). `width`: `full` or `container`. |
| Blog presentation | `blog.pagination`, `blog.defaults`, `blog.listPage`, `blog.latestComponent` | `postDescClass` uses standard Tailwind size classes (`text-base`, `text-lg`, etc.). |
| Contact form | `contact.{receiveEmail,resendDomain,resendFromLocalPart,resendApiKey}` | Never commit production `RESEND_API_KEY`; leave `resendApiKey: ""` for deployment env vars. |

---

## 6. Safe Editing & Verification Checklist

1. **Preserve `src/config.yaml` comments**: Edit fields surgically in place. **Never** overwrite `src/config.yaml` by dumping a comment-stripped YAML object.
2. **Logo fallback**: When the user has no logo SVG/PNG yet, clear `branding.logoLight` and `branding.logoDark` (`''`) and craft `branding.textLogo`. Optionally generate a minimal SVG favicon at `public/branding/favicon.svg` if requested.
3. **Clean up demo branding**:
   - Update `src/navigation.ts`: replace template social links (`socialConfig.items`) and remove showcase-only menu items (`Features` dropdown) if the user wants a clean personal site.
   - Update `src/pages/index.astro`: replace Palo promotional Hero, Features, and CreativeSection copy with the user's real identity and value proposition.
4. **Run automated checks**:
   ```bash
   npm run palo:check
   ```
   - Fix all **Errors** (schema, missing font/weight files, missing assets).
   - Review **OKLCH contrast warnings** and tune `primary` / `secondary` / `neutral` if needed.
5. **Verify build / preview**:
   Run `npm run build` (or `npm run dev`) so the user can inspect the site and request quick follow-up tweaks via HMR.

---

## 7. Development & Accessibility Standards

- **WCAG 2.2 AA**: Maintain semantic HTML, keyboard navigation, visible focus outlines (`--outline-color`), >= 4.5:1 text contrast, and `prefers-reduced-motion` support.
- **Styling**: Tailwind CSS v4 (`@tailwindcss/vite`) + SCSS in `src/assets/scss/`. Use CSS logical properties (`inline-start`, `margin-block`, etc.) and CSS custom properties.
- **Content & Co-located Images**: Keep blog posts in `src/content/posts/<slug>/index.mdx` and projects in `src/content/projects/<slug>/index.mdx` with relative image references (`./cover.jpg`). Palo mirrors co-located images automatically via `npm run copy-images`.
- **Linting & Formatting**: `npx eslint .` (includes `eslint-plugin-astro` and `eslint-plugin-jsx-a11y`) and `npx prettier --write .`.
