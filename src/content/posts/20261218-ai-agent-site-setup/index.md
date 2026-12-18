---
title: "Build Your Personalized Site with AI in One Prompt"
description: Copy one prompt to let Codex, Claude Code, Cursor, Antigravity, Cline, ChatGPT, or DeepSeek interview you, pick a versatile Google Font and OKLCH palette, and configure Palo automatically.
publishDate: 2026-12-18
author:
  name: "Pete"
  image: "/branding/avatar.png"
  bio: "PetePa.com"
tags: ['Documentation', 'AI', 'Configuration', 'Quick Start', 'Fonts']
coverImage: ./cover.jpg
coverImagePosition: head
breadcrumbs: true
customBreadcrumbLabels:
  "blog": "Blog"
  "current": ""
joinLastBreadcrumb: false
source: "https://github.com/petepapa/palo"
liveDemo: "https://palo.petepa.com/"
divider: both
toc: true
views: 0
---

### One-Prompt Quick Start / 一句话快速开始

Most themes hand you a wall of config options and ask you to figure out colors, font pairings, and layout proportions on your own. Palo flips that around: its visual design system lives in `src/config.yaml`, and the repository ships with an AI onboarding guide (`AGENTS.md`) plus automated font and contrast tools so **your own AI agent can design and configure your site through a short conversation**.

大多数模板会丢给你一堆配置项，让你自己研究配色、字体和版式比例。Palo 把整套视觉系统收拢到了 `src/config.yaml`，并在仓库里内置了 AI 建站指南（`AGENTS.md`）与字体/对比度校验工具——你只需要复制下面**一句话**发给你的 AI 智能体，剩下的交给对话即可：

**English Prompt:**

```text
Read AGENTS.md and interview me to customize this Palo template into my own website.
```

**中文提示词：**

```text
阅读 AGENTS.md，通过提问帮我把这个 Palo 模版定制成我的专属网站。
```

---

### How the 3-Round Interview Works / 3 轮对话出站流程

Instead of dumping 50 raw YAML keys at you, your AI runs a focused **3-round progressive interview** (2–3 natural questions per round):

AI 不会一次性抛给你几十个技术字段，而是分 **3 轮自然对话**快速收敛你的风格：

| Round | What the AI asks | What it translates into |
| --- | --- | --- |
| **1 · Identity & Purpose** | Site name, author/studio, what you create, Portfolio vs. Blog focus, site language | `site.name`, `metadata.*`, `branding.textLogo`, content emphasis |
| **2 · Mood & Visual Style** | Aesthetic vibe (e.g. Swiss editorial, warm magazine, brutalist mono, moody dark studio), color feel, light/dark preference | A single all-purpose **Google Font** + bespoke OKLCH `primary` / `secondary` / `neutral` / `outline` colors + `typography`, `border`, `radius` |
| **3 · Layout & Launch** | Portfolio card style (`overlay` vs `standard`), container width, interactive toggles (custom cursor, smooth scroll, `Cmd+K` launcher), top nav & social links | `portfolio.defaults`, `site.*`, `navigation.*`, `src/navigation.ts`, `src/pages/index.astro` |

| 轮次 | AI 会问什么 | 对应落地到哪里 |
| --- | --- | --- |
| **1 · 身份与定位** | 网站叫什么、作者/工作室名称、你的创作方向、偏作品集还是博客、主语言 | `site.name`、`metadata.*`、`branding.textLogo`、首页内容结构 |
| **2 · 气质与视觉** | 喜欢的视觉氛围（如瑞士画廊、温暖杂志、工业粗野、暗黑工作室）、颜色偏好、默认浅色/深色 | 一款标题正文通吃的 **Google Font** + 适配 OKLCH 引擎的配色 + `typography` / `border` / `radius` |
| **3 · 版面与收口** | 作品集卡片样式（`overlay` 沉浸图 / `standard` 图文）、容器宽度、光标/滚轮开关、菜单与社交链接 | `portfolio.defaults`、`site.*`、`navigation.*`、`src/navigation.ts`、`src/pages/index.astro` |

Once the base site is generated, start `npm run dev` and iterate in plain language — for example, *"make the primary accent calmer, switch cards to sharp corners, and try a cleaner geometric font"*. Vite HMR reloads `src/config.yaml` in under a second.

生成初版后，启动 `npm run dev` 就可以直接用自然语言微调，比如 *“主色再克制一点、圆角改直角、换一个更冷峻的几何无衬线字体”*——`src/config.yaml` 支持亚秒级热更新。

---

### Works with Your Favorite AI Agent / 兼容主流智能体与网页 AI

Palo uses `AGENTS.md` as the single source of truth, with lightweight entry points for different tools:

Palo 以 `AGENTS.md` 作为统一规范入口，同时兼容各种本地编程智能体与网页版对话框：

| Environment | Examples | How to use |
| --- | --- | --- |
| **Coding Agents** | **Codex**, **Antigravity**, **Cursor**, **Claude Code**, **Cline / Roo Code**, **GitHub Copilot** | Open the project and paste the one-line prompt above. Thin pointer files (`CLAUDE.md`, `.github/copilot-instructions.md`, `.clinerules`, `.agents/skills/palo-site-setup/SKILL.md`) automatically route to `AGENTS.md`. |
| **Web Chat AI** | **ChatGPT Web**, **DeepSeek Web** | Upload `AGENTS.md` and `src/config.yaml`, then send the one-line prompt. After the interview, the AI outputs the exact `npm run palo:font` command and ready-to-paste edits for `src/config.yaml`, `src/navigation.ts`, and `src/pages/index.astro`. |

> **Sandboxed environments without internet access:** If a coding agent cannot reach Google Fonts while running `npm run palo:font`, it will stop cleanly and print the exact `npm run palo:font -- "<Font Name>"` command for you to run in your local terminal.
>
> **沙盒断网环境提示：** 如果你的编程智能体运行在无外网沙盒中，它会把精确的 `npm run palo:font -- "<Font Name>"` 命令交给你在本地终端执行一次，然后再继续完成配置。

---

### What the AI Configures Automatically / AI 会帮你配置哪些内容

1. **A Single All-Purpose Google Font (`branding.font`)**  
   Palo uses one cohesive font family across headings and body text, building hierarchy through `weights.body`, `weights.accent`, `weights.heading`, and fluid `typography` scales. No preset font library is forced—your AI picks a Google Font that fits your vibe and language, downloads it locally, and measures `capHeightOffset`.
   Palo 刻意只使用一套“标题与段落通吃”的字体，通过字重与流体字号建立层级。无需在预设字体库里将就，AI 会直接从 Google Fonts 挑选最契合你的字体并本地化。

2. **OKLCH-Safe Color Palette (`branding.colors`)**  
   Because Palo derives full light and dark scales in OKLCH (`_root.scss`)—where `neutral` keeps its chroma across surfaces, light-mode links use `primary-400` (`L=60%`), and dark-mode links use `secondary-100` (`L=90%`)—`AGENTS.md` teaches your AI these rules so your custom palette looks intentional in both modes.
   因为 Palo 在 `_root.scss` 中用 OKLCH 实时派生整套明暗色阶（`neutral` 会沿用彩度，浅色链接使用 `L=60%` 的 `primary-400`，深色链接使用 `L=90%` 的 `secondary-100`），`AGENTS.md` 会约束 AI 配出在亮暗双模式下都高级且可读的色彩组合。

3. **Site Identity & Demo Cleanup**  
   Beyond `src/config.yaml`, the AI updates `src/navigation.ts` (menus & social links), `src/pages/index.astro` (homepage hero & feature copy), and clears image logo paths so `branding.textLogo` renders cleanly if you don't have a logo file yet. For full parameter details, see [Config: Everything You Like](/blog/20260603-config-everything-you-like) and [Navigation Configuration](/blog/20260609-navigation-configuration).

---

### Built-In CLI Helpers / 内置字体与配置校验工具

Two dedicated scripts back up the AI workflow (and can also be run manually anytime):

仓库内置了两条工具命令来保障字体本地化与配置可用性：

- **Download & Measure Any Google Font**

  ```bash
  npm run palo:font -- "Plus Jakarta Sans"
  ```

  Downloads the font locally into `public/fonts/<Font_Name>/` (preferring variable fonts when available), detects valid weight bounds, and measures `capHeightOffset` automatically.

  自动将字体下载到 `public/fonts/<Font_Name>/`（优先保留可变字体），检测可用字重范围并自动计算 `capHeightOffset`。

- **Validate Config, Fonts, Assets & Contrast**

  ```bash
  npm run palo:check
  ```

  Runs Zod schema validation, verifies that `DefaultLayout.astro` can match every configured font weight file, checks local logo/favicon/OG asset paths, and audits OKLCH-derived WCAG 2.2 AA contrast for both light and dark modes (add `--strict-contrast` to fail on contrast warnings).

  执行 Zod schema 校验、验证 `DefaultLayout.astro` 能否正确匹配字重文件、检查公共资源路径，并审计亮/暗模式下的 OKLCH WCAG 2.2 AA 对比度。

---

### Tips for Best Results / 获得最佳效果的小技巧

- **Describe mood, not parameters:** Say *"calm Japanese architectural portfolio, warm off-white, sharp grid, lots of breathing room"* instead of guessing CSS pixel values.
- **Keep `src/config.yaml` comments intact:** `AGENTS.md` instructs the AI to edit fields surgically so the bilingual comments stay helpful for future tweaks.
- **Archive or replace demo posts before launch:** Ask your AI to clear or archive the template documentation posts in `src/content/posts/` once you're ready to publish your own writing.
