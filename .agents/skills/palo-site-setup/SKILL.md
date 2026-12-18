---
name: palo-site-setup
description: Interactive onboarding workflow to personalize a Palo Astro website using src/config.yaml, dynamic Google Fonts installation, and OKLCH palette validation. Use when the user wants to initialize, customize, style, or build their site from this template.
---

# Palo Site Setup Skill

Read [AGENTS.md](../../../AGENTS.md) first — it is the single source of truth for Palo's configuration system, OKLCH color rules, and verification commands.

## Workflow

1. **Run the 3-Round Progressive Interview** (2–3 natural questions per round, in the user's language):
   - **Round 1 (Identity & Purpose)**: Site name, author/studio, craft or topic, Portfolio vs Blog focus, primary language.
   - **Round 2 (Mood & Visual Character)**: Desired atmosphere/references, light/dark preference, color feel. Propose a bespoke single all-purpose **Google Font** (headings + body) + OKLCH-safe `primary`/`secondary`/`neutral`/`outline` palette + geometry (`border`/`radius`) and typography scale for confirmation.
   - **Round 3 (Layout & Launch)**: Portfolio card mode (`overlay`/`standard`, `full`/`container`), interactive toggles (cursor, smooth scroll, launcher), navigation links & social profiles, contact email, and whether to keep or clean demo content.
2. **Install the Chosen Google Font Locally**:
   - Run `npm run palo:font -- "<Exact Google Font Name>"`
   - If the environment blocks network access, ask the user to run that command locally and share the output (or proceed with remaining edits).
3. **Apply Surgical Edits**:
   - Update `src/config.yaml` in place while **preserving all existing section headers and comments**.
   - Clear `branding.logoLight` / `branding.logoDark` and set `branding.textLogo` if no image logo was provided.
   - Personalize `src/navigation.ts` and `src/pages/index.astro` (and `src/contactForm.ts` if needed).
4. **Validate & Preview**:
   - Run `npm run palo:check` — fix all errors and address OKLCH contrast warnings if needed.
   - Run `npm run build` or start `npm run dev` and summarize what changed so the user can review and request live tweaks.
