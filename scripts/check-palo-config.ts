/**
 * Palo Config & Accessibility Checker
 *
 * Validates src/config.yaml before/after AI customization:
 *   1. Zod schema validation (via src/utils/validateConfig.ts)
 *   2. Font directory & DefaultLayout.astro weight-file compatibility
 *   3. Public asset paths (logoLight, logoDark, favicon, image)
 *   4. OKLCH color derivation & WCAG 2.2 AA contrast ratios (light + dark modes)
 *
 * Usage:
 *   npm run palo:check
 *   npm run palo:check -- --config src/config.yaml --public-dir public --strict-contrast --json
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import yaml from 'js-yaml'
import { validateConfig, type PaloConfig } from '../src/utils/validateConfig.ts'
import { inspectFontFile } from './font-metrics.ts'

export interface RgbColor {
  r: number
  g: number
  b: number
}

export interface OklchColor {
  l: number
  c: number
  h: number
}

export interface ContrastCheckResult {
  id: string
  label: string
  ratio: number
  minAaNormal: number
  passesAaNormal: boolean
  passesAaLarge: boolean
  foregroundHex: string
  backgroundHex: string
}

export interface PaloCheckReport {
  ok: boolean
  errors: string[]
  warnings: string[]
  contrastWarnings: string[]
  info: string[]
  font: {
    name: string
    path: string
    isVariable: boolean
    files: string[]
    weightRange?: { min: number; max: number } | null
    measuredCapHeightOffset?: string | null
  } | null
  contrast: ContrastCheckResult[]
}

export interface CheckPaloConfigOptions {
  configPath?: string
  publicDir?: string
  strictContrast?: boolean
}

const NAMED_COLORS: Record<string, string> = {
  orange: '#ffa500',
  red: '#ff0000',
  blue: '#0000ff',
  green: '#008000',
  yellow: '#ffff00',
  purple: '#800080',
  pink: '#ffc0cb',
  cyan: '#00ffff',
  white: '#ffffff',
  black: '#000000',
  gray: '#808080',
  grey: '#808080',
  silver: '#c0c0c0',
  maroon: '#800000',
  navy: '#000080',
  olive: '#808000',
  teal: '#008080',
  aqua: '#00ffff',
  fuchsia: '#ff00ff',
  lime: '#00ff00',
}

const FONT_WEIGHT_FILE_HINTS: Record<number, string[]> = {
  100: ['thin', '100'],
  200: ['extralight', 'extra-light', '200'],
  300: ['light', '300'],
  400: ['regular', '400'],
  500: ['medium', '500'],
  600: ['semibold', 'semi-bold', '600'],
  700: ['bold', '700'],
  800: ['extrabold', 'extra-bold', '800'],
  900: ['black', '900'],
}

/**
 * Parse hex (#rgb, #rrggbb) or CSS named color into 8-bit RGB.
 */
export function parseColorToRgb(input: string): RgbColor | null {
  const trimmed = input.trim().toLowerCase()
  const resolved = NAMED_COLORS[trimmed] ?? trimmed
  const hexMatch = resolved.match(/^#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})$/i)
  if (!hexMatch) return null

  let hex = hexMatch[1]
  if (hex.length === 3) {
    hex = hex
      .split('')
      .map((ch) => ch + ch)
      .join('')
  } else if (hex.length === 8) {
    hex = hex.slice(0, 6)
  }

  const num = Number.parseInt(hex, 16)
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  }
}

export function rgbToHex(rgb: RgbColor): string {
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`
}

function srgbChannelToLinear(channel8: number): number {
  const c = channel8 / 255
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4)
}

function linearToSrgbChannel(linear: number): number {
  const clamped = Math.max(0, Math.min(1, linear))
  const srgb =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055
  return Math.round(Math.max(0, Math.min(1, srgb)) * 255)
}

/**
 * Convert sRGB (0-255) to OKLCH using Björn Ottosson's OKLab matrices.
 */
export function srgbToOklch(rgb: RgbColor): OklchColor {
  const r = srgbChannelToLinear(rgb.r)
  const g = srgbChannelToLinear(rgb.g)
  const b = srgbChannelToLinear(rgb.b)

  const l = 0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b
  const m = 0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b
  const s = 0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b

  const l_ = Math.cbrt(l)
  const m_ = Math.cbrt(m)
  const s_ = Math.cbrt(s)

  const L = 0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_
  const a = 1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_
  const bLab = 0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_

  const C = Math.hypot(a, bLab)
  let H = (Math.atan2(bLab, a) * 180) / Math.PI
  if (H < 0) H += 360

  return { l: L, c: C, h: H }
}

/**
 * Convert OKLCH (L in 0..1, C >= 0, H in degrees) to gamut-clamped 8-bit sRGB.
 */
export function oklchToSrgb(l: number, c: number, hDeg: number): RgbColor {
  const hRad = (hDeg * Math.PI) / 180
  const a = c * Math.cos(hRad)
  const bLab = c * Math.sin(hRad)

  const l_ = l + 0.3963377774 * a + 0.2158037573 * bLab
  const m_ = l - 0.1055613458 * a - 0.0638541728 * bLab
  const s_ = l - 0.0894841775 * a - 1.291485548 * bLab

  const lCubed = l_ * l_ * l_
  const mCubed = m_ * m_ * m_
  const sCubed = s_ * s_ * s_

  const r = +4.0767416621 * lCubed - 3.3077115913 * mCubed + 0.2309699292 * sCubed
  const g = -1.2684380046 * lCubed + 2.6097574011 * mCubed - 0.3413193965 * sCubed
  const b = -0.0041960863 * lCubed - 0.7034186147 * mCubed + 1.707614701 * sCubed

  return {
    r: linearToSrgbChannel(r),
    g: linearToSrgbChannel(g),
    b: linearToSrgbChannel(b),
  }
}

export function relativeLuminance(rgb: RgbColor): number {
  const r = srgbChannelToLinear(rgb.r)
  const g = srgbChannelToLinear(rgb.g)
  const b = srgbChannelToLinear(rgb.b)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}

export function wcagContrastRatio(fg: RgbColor, bg: RgbColor): number {
  const l1 = relativeLuminance(fg)
  const l2 = relativeLuminance(bg)
  const lighter = Math.max(l1, l2)
  const darker = Math.min(l1, l2)
  return (lighter + 0.05) / (darker + 0.05)
}

function collectFontFiles(fontDirectory: string): string[] {
  if (!fs.existsSync(fontDirectory)) return []

  const stack = [fontDirectory]
  const files: string[] = []

  while (stack.length > 0) {
    const currentDirectory = stack.pop()
    if (!currentDirectory) continue

    for (const entry of fs.readdirSync(currentDirectory, { withFileTypes: true })) {
      const entryPath = path.resolve(currentDirectory, entry.name)
      if (entry.isDirectory()) {
        stack.push(entryPath)
      } else if (/\.(woff2|woff|ttf|otf)$/i.test(entry.name)) {
        files.push(entryPath)
      }
    }
  }

  return files.sort()
}

function matchStaticFontFile(files: string[], weight: number): string | null {
  const hints = FONT_WEIGHT_FILE_HINTS[weight] ?? [String(weight)]
  const normalized = files
    .filter((filePath) => !/italic/i.test(filePath) && !/variablefont/i.test(filePath))
    .map((filePath) => ({
      path: filePath,
      name: path.basename(filePath).toLowerCase(),
    }))

  for (const hint of hints) {
    const match = normalized.find((item) => item.name.includes(hint))
    if (match) return match.path
  }

  return null
}

function resolvePublicAssetPath(publicRoot: string, assetPath: string): string | null {
  const trimmed = assetPath.trim()
  if (!trimmed || /^https?:\/\//i.test(trimmed) || /^data:/i.test(trimmed)) {
    return null
  }
  const rel = trimmed.replace(/^\/+/, '')
  return path.resolve(publicRoot, rel)
}

/**
 * Run all Palo configuration, asset, font, and OKLCH contrast checks.
 */
export async function checkPaloConfig(
  options: CheckPaloConfigOptions = {},
): Promise<PaloCheckReport> {
  const configPath = path.resolve(options.configPath ?? 'src/config.yaml')
  const publicDir = path.resolve(options.publicDir ?? 'public')

  const errors: string[] = []
  const warnings: string[] = []
  const contrastWarnings: string[] = []
  const info: string[] = []
  const contrast: ContrastCheckResult[] = []
  let fontSummary: PaloCheckReport['font'] = null

  if (!fs.existsSync(configPath)) {
    return {
      ok: false,
      errors: [`Config file not found: ${configPath}`],
      warnings,
      contrastWarnings,
      info,
      font: null,
      contrast,
    }
  }

  let parsedConfig: PaloConfig
  try {
    const raw = fs.readFileSync(configPath, 'utf-8')
    const loaded = yaml.load(raw)
    validateConfig(loaded)
    parsedConfig = loaded as PaloConfig
  } catch (err) {
    return {
      ok: false,
      errors: [err instanceof Error ? err.message : String(err)],
      warnings,
      contrastWarnings,
      info,
      font: null,
      contrast,
    }
  }

  // 1. Font directory & DefaultLayout.astro compatibility
  const fontCfg = parsedConfig.branding.font
  const configuredFontRel = (fontCfg.path ?? '').replace(/^\/+/, '')
  if (!configuredFontRel) {
    errors.push('branding.font.path is required so Palo can load local font files.')
  } else {
    const fontDir = path.resolve(publicDir, configuredFontRel)
    const fontFiles = collectFontFiles(fontDir)
    if (fontFiles.length === 0) {
      errors.push(
        `No font files (.woff2/.woff/.ttf/.otf) found in "${fontDir}". Install a Google Font via: npm run palo:font -- "${fontCfg.name}"`,
      )
    } else {
      const variableFile =
        fontFiles.find((f) => /variablefont/i.test(f) && !/italic/i.test(f)) ??
        fontFiles.find((f) => /variablefont/i.test(f)) ??
        null

      let weightRange: { min: number; max: number } | null = null
      let measuredOffset: string | null = null

      if (variableFile) {
        try {
          const inspection = await inspectFontFile(variableFile)
          weightRange = inspection.weightRange
            ? { min: inspection.weightRange.min, max: inspection.weightRange.max }
            : null
          measuredOffset = inspection.recommendedOffsetCss

          if (weightRange) {
            const { body, accent, heading } = fontCfg.weights
            for (const [role, val] of [
              ['body', body],
              ['accent', accent],
              ['heading', heading],
            ] as const) {
              if (val < weightRange.min || val > weightRange.max) {
                warnings.push(
                  `branding.font.weights.${role} (${val}) is outside variable font "${fontCfg.name}" weight range (${weightRange.min}..${weightRange.max}).`,
                )
              }
            }
          }
        } catch (err) {
          warnings.push(
            `Could not inspect variable font "${path.basename(variableFile)}": ${err instanceof Error ? err.message : String(err)}`,
          )
        }
      } else {
        const { body, accent, heading } = fontCfg.weights
        const missingRoles: string[] = []
        for (const [role, weight] of [
          ['body', body],
          ['accent', accent],
          ['heading', heading],
        ] as const) {
          if (!matchStaticFontFile(fontFiles, weight)) {
            missingRoles.push(`${role}=${weight}`)
          }
        }
        if (missingRoles.length > 0) {
          errors.push(
            `Static font directory "${fontCfg.path}" has no file matching weight hints for ${missingRoles.join(', ')}. DefaultLayout.astro matches filenames containing weight numbers (e.g. 400, 700) or keywords (regular, bold).`,
          )
        }

        const bodyFile = matchStaticFontFile(fontFiles, body) ?? fontFiles[0]
        try {
          const inspection = await inspectFontFile(bodyFile)
          measuredOffset = inspection.recommendedOffsetCss
        } catch {
          // Ignore metric read failures on woff2 etc.
        }
      }

      if (measuredOffset && !fontCfg.capHeightOffset) {
        info.push(
          `branding.font.capHeightOffset is unset (defaults to -0.05em); measured offset is ${measuredOffset}.`,
        )
      }

      fontSummary = {
        name: fontCfg.name,
        path: fontCfg.path ?? '',
        isVariable: Boolean(variableFile),
        files: fontFiles.map((f) => path.basename(f)),
        weightRange,
        measuredCapHeightOffset: measuredOffset,
      }
    }
  }

  // 2. Public assets check
  const { logoLight = '', logoDark = '', textLogo = '' } = parsedConfig.branding
  const assetChecks: Array<[string, string | undefined]> = [
    ['branding.logoLight', logoLight],
    ['branding.logoDark', logoDark],
    ['metadata.favicon', parsedConfig.metadata.favicon],
    ['metadata.image', parsedConfig.metadata.image],
  ]

  for (const [field, value] of assetChecks) {
    if (!value || !value.trim()) continue
    const resolved = resolvePublicAssetPath(publicDir, value)
    if (resolved && !fs.existsSync(resolved)) {
      errors.push(`${field} points to "${value}", which does not exist at "${resolved}".`)
    }
  }

  if (!logoLight.trim() && !logoDark.trim()) {
    if (textLogo.trim()) {
      info.push(`Logo mode: textLogo ("${textLogo.trim()}")`)
    } else {
      warnings.push(
        'Both branding.logoLight/logoDark and branding.textLogo are empty. Set branding.textLogo (e.g. "My**Site**") for a clean text logo.',
      )
    }
  } else {
    info.push('Logo mode: image logo')
  }

  // 3. OKLCH color derivation & WCAG 2.2 AA contrast checks
  const { colors } = parsedConfig.branding
  const primaryRgb = parseColorToRgb(colors.primary)
  const secondaryRgb = parseColorToRgb(colors.secondary)
  const neutralRgb = parseColorToRgb(colors.neutral)

  for (const [name, parsed, raw] of [
    ['primary', primaryRgb, colors.primary],
    ['secondary', secondaryRgb, colors.secondary],
    ['neutral', neutralRgb, colors.neutral],
  ] as const) {
    if (!parsed) {
      warnings.push(
        `branding.colors.${name} ("${raw}") could not be parsed as hex or named CSS color; contrast check skipped for this color.`,
      )
    }
  }

  if (neutralRgb) {
    const neutralOklch = srgbToOklch(neutralRgb)
    if (neutralOklch.c > 0.06) {
      contrastWarnings.push(
        `branding.colors.neutral (${colors.neutral}) has high OKLCH chroma (c=${neutralOklch.c.toFixed(3)}). Palo derives --color-neutral-200..900 with that chroma, which can heavily tint dark backgrounds and cards. Keep neutral chroma <= 0.04.`,
      )
    }

    const neutral100: RgbColor = { r: 255, g: 255, b: 255 } // oklch(100% 0 0)
    const neutral800 = oklchToSrgb(0.3, neutralOklch.c, neutralOklch.h)
    const neutral900 = oklchToSrgb(0.15, neutralOklch.c, neutralOklch.h)

    const lightBodyRatio = wcagContrastRatio(neutral800, neutral100)
    contrast.push({
      id: 'light-body',
      label: 'Light mode body text (neutral-800 on neutral-100)',
      ratio: Number(lightBodyRatio.toFixed(2)),
      minAaNormal: 4.5,
      passesAaNormal: lightBodyRatio >= 4.5,
      passesAaLarge: lightBodyRatio >= 3.0,
      foregroundHex: rgbToHex(neutral800),
      backgroundHex: rgbToHex(neutral100),
    })

    const darkBodyRatio = wcagContrastRatio(neutral100, neutral900)
    contrast.push({
      id: 'dark-body',
      label: 'Dark mode body text (neutral-100 on neutral-900)',
      ratio: Number(darkBodyRatio.toFixed(2)),
      minAaNormal: 4.5,
      passesAaNormal: darkBodyRatio >= 4.5,
      passesAaLarge: darkBodyRatio >= 3.0,
      foregroundHex: rgbToHex(neutral100),
      backgroundHex: rgbToHex(neutral900),
    })

    if (lightBodyRatio < 4.5) {
      contrastWarnings.push(
        `Light mode body text contrast is ${lightBodyRatio.toFixed(2)}:1 (< 4.5:1). Lower neutral chroma so neutral-800 stays dark enough on white.`,
      )
    }
    if (darkBodyRatio < 4.5) {
      contrastWarnings.push(
        `Dark mode body text contrast is ${darkBodyRatio.toFixed(2)}:1 (< 4.5:1).`,
      )
    }

    if (primaryRgb) {
      const primaryOklch = srgbToOklch(primaryRgb)
      const primary400 = oklchToSrgb(0.6, primaryOklch.c, primaryOklch.h)
      const lightLinkRatio = wcagContrastRatio(primary400, neutral100)
      contrast.push({
        id: 'light-link',
        label: 'Light mode link (primary-400 [L=60%] on neutral-100)',
        ratio: Number(lightLinkRatio.toFixed(2)),
        minAaNormal: 4.5,
        passesAaNormal: lightLinkRatio >= 4.5,
        passesAaLarge: lightLinkRatio >= 3.0,
        foregroundHex: rgbToHex(primary400),
        backgroundHex: rgbToHex(neutral100),
      })

      if (lightLinkRatio < 4.5) {
        contrastWarnings.push(
          `Light mode --link-color (primary-400 at L=60%, ${rgbToHex(primary400)} on #ffffff) has contrast ${lightLinkRatio.toFixed(2)}:1 (< 4.5:1 WCAG AA normal text). Palo forces L=60% on primary-400, so pale/yellow/cyan primaries have low contrast on white; choose a deeper hue/chroma (e.g., blue/indigo/violet or lower chroma) if strict 4.5:1 link contrast is needed.`,
        )
      }
    }

    if (secondaryRgb) {
      const secondaryOklch = srgbToOklch(secondaryRgb)
      const secondary100 = oklchToSrgb(0.9, secondaryOklch.c, secondaryOklch.h)
      const darkLinkRatio = wcagContrastRatio(secondary100, neutral900)
      contrast.push({
        id: 'dark-link',
        label: 'Dark mode link (secondary-100 [L=90%] on neutral-900)',
        ratio: Number(darkLinkRatio.toFixed(2)),
        minAaNormal: 4.5,
        passesAaNormal: darkLinkRatio >= 4.5,
        passesAaLarge: darkLinkRatio >= 3.0,
        foregroundHex: rgbToHex(secondary100),
        backgroundHex: rgbToHex(neutral900),
      })

      if (darkLinkRatio < 4.5) {
        contrastWarnings.push(
          `Dark mode --link-color (secondary-100 at L=90%, ${rgbToHex(secondary100)} on ${rgbToHex(neutral900)}) has contrast ${darkLinkRatio.toFixed(2)}:1 (< 4.5:1).`,
        )
      }
    }
  }

  const allWarnings = [...warnings, ...contrastWarnings]
  const hasBlockingContrast = Boolean(options.strictContrast) && contrastWarnings.length > 0

  return {
    ok: errors.length === 0 && !hasBlockingContrast,
    errors,
    warnings: allWarnings,
    contrastWarnings,
    info,
    font: fontSummary,
    contrast,
  }
}

function parseCliArgs(argv: string[]): CheckPaloConfigOptions & { json: boolean } {
  let configPath: string | undefined
  let publicDir: string | undefined
  let strictContrast = false
  let json = false

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--config') {
      configPath = argv[i + 1]
      i += 1
    } else if (arg.startsWith('--config=')) {
      configPath = arg.slice('--config='.length)
    } else if (arg === '--public-dir') {
      publicDir = argv[i + 1]
      i += 1
    } else if (arg.startsWith('--public-dir=')) {
      publicDir = arg.slice('--public-dir='.length)
    } else if (arg === '--strict-contrast') {
      strictContrast = true
    } else if (arg === '--json') {
      json = true
    } else if (arg === '--help' || arg === '-h') {
      console.log(
        'Usage: npm run palo:check [-- --config <path>] [--public-dir <path>] [--strict-contrast] [--json]',
      )
      process.exit(0)
    }
  }

  return { configPath, publicDir, strictContrast, json }
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2))
  const report = await checkPaloConfig(args)

  if (args.json) {
    console.log(JSON.stringify(report, null, 2))
    process.exit(report.ok ? 0 : 1)
  }

  console.log('\n[palo:check] Configuration & Accessibility Report')
  console.log('──────────────────────────────────────────────────')

  if (report.font) {
    const kind = report.font.isVariable
      ? `Variable (${report.font.weightRange ? `${report.font.weightRange.min}..${report.font.weightRange.max}` : 'fvar'})`
      : 'Static'
    console.log(`Font:   ${report.font.name} [${kind}] @ ${report.font.path}`)
    console.log(`Files:  ${report.font.files.join(', ')}`)
    if (report.font.measuredCapHeightOffset) {
      console.log(`Offset: measured ${report.font.measuredCapHeightOffset}`)
    }
  }

  for (const item of report.info) {
    console.log(`Info:   ${item}`)
  }

  if (report.contrast.length > 0) {
    console.log('\nOKLCH Derived Contrast:')
    for (const c of report.contrast) {
      const badge = c.passesAaNormal ? 'AA' : c.passesAaLarge ? 'AA-Large' : 'LOW'
      console.log(
        `  [${badge.padEnd(8)}] ${c.ratio.toFixed(2)}:1  ${c.label} (${c.foregroundHex} on ${c.backgroundHex})`,
      )
    }
  }

  if (report.warnings.length > 0) {
    console.log(`\n⚠️  Warnings (${report.warnings.length}):`)
    for (const warning of report.warnings) {
      console.log(`  • ${warning}`)
    }
  }

  if (report.errors.length > 0) {
    console.log(`\n❌ Errors (${report.errors.length}):`)
    for (const err of report.errors) {
      console.log(`  • ${err}`)
    }
  } else if (report.ok) {
    console.log('\n✅ All required checks passed.\n')
  }

  process.exit(report.ok ? 0 : 1)
}

const isDirectExecution =
  process.argv[1] !== undefined &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href

if (isDirectExecution) {
  main().catch((err: unknown) => {
    console.error(`\n❌ ${err instanceof Error ? err.message : String(err)}\n`)
    process.exit(1)
  })
}
