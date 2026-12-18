/**
 * Font Metrics Measurement Tool
 *
 * Reads font files and calculates the cap-height offset needed for
 * perfect vertical alignment of text elements like badges, avatars, etc.
 *
 * This is a build-time only tool — no runtime JavaScript required!
 */

import opentype from 'opentype.js'
import fs from 'node:fs'
import path from 'node:path'

export interface FontMetrics {
  /** Cap height as a fraction of em (0-1 typically 0.5-0.8) */
  capHeightRatio: number
  /** Ascender as a fraction of em */
  ascenderRatio: number
  /** Descender as a fraction of em (typically negative) */
  descenderRatio: number
  /** x-height as a fraction of em */
  xHeightRatio: number
  /** Units per em */
  unitsPerEm: number
  /** Recommended capHeightOffset (fraction of em, negative to shift text down) */
  recommendedOffset: number
}

export interface FontWeightRange {
  min: number
  max: number
  default: number
}

export interface FontInspection extends FontMetrics {
  /** CSS em string formatted for src/config.yaml branding.font.capHeightOffset */
  recommendedOffsetCss: string
  /** True when the font has an OpenType fvar variable axes table */
  isVariable: boolean
  /** Variable weight axis bounds if present */
  weightRange: FontWeightRange | null
  /** OS/2 usWeightClass for static fonts */
  staticWeight: number | null
  /** Preferred English family name from OpenType name table */
  familyName: string | null
}

/**
 * Format a numeric capHeightOffset fraction into a CSS em string.
 */
export function formatCapHeightOffset(offset: number): string {
  if (Math.abs(offset) < 0.005) {
    return '0em'
  }
  const fixed = offset.toFixed(2)
  return `${fixed === '-0.00' ? '0.00' : fixed}em`
}

/**
 * Calculate optimal capHeightOffset based on font metrics.
 *
 * Baseline is 0; cap height extends upward to capHeightRatio.
 * Negative offset shifts text downward when cap center sits above em midpoint,
 * matching Palo's CSS convention (`translate: 0 var(--font-cap-height-offset)`).
 */
function calculateOptimalOffset(metrics: {
  capHeightRatio: number
  ascenderRatio: number
  descenderRatio: number
  xHeightRatio: number
}): number {
  const capCenterFromBaseline = metrics.capHeightRatio / 2
  const emCenterFromBaseline = (metrics.ascenderRatio + metrics.descenderRatio) / 2

  let offset = emCenterFromBaseline - capCenterFromBaseline

  // Fonts with larger x-heights often need slightly smaller shift
  if (metrics.xHeightRatio > 0.5) {
    offset *= 0.9
  } else if (metrics.xHeightRatio < 0.45) {
    offset *= 1.1
  }

  // Clamp to reasonable range (-0.15 to 0.15)
  offset = Math.max(-0.15, Math.min(0.15, offset))

  return offset
}

interface ParsedFontTables {
  os2?: {
    sCapHeight?: number
    sxHeight?: number
    usWeightClass?: number
  }
  fvar?: {
    axes?: Array<{
      tag?: string
      minValue?: number
      defaultValue?: number
      maxValue?: number
    }>
  }
}

interface ParsedFontLike {
  unitsPerEm: number
  ascender: number
  descender: number
  tables: ParsedFontTables
  names?: {
    preferredFamily?: Record<string, string>
    fontFamily?: Record<string, string>
  }
  charToGlyph(ch: string): { path?: { getBoundingBox(): { y2: number } } } | undefined
}

function parseFontBuffer(buffer: Buffer): ParsedFontLike {
  const arrayBuffer = buffer.buffer.slice(buffer.byteOffset, buffer.byteOffset + buffer.byteLength)
  return opentype.parse(arrayBuffer) as unknown as ParsedFontLike
}

function extractMetricsFromParsedFont(font: ParsedFontLike): FontMetrics {
  const unitsPerEm = font.unitsPerEm

  // Get OS/2 table for more accurate metrics if available
  let capHeight = font.tables.os2?.sCapHeight
  let xHeight = font.tables.os2?.sxHeight

  // Fallback if OS/2 table doesn't have these values
  if (!capHeight || capHeight === 0) {
    const hGlyph = font.charToGlyph('H')
    if (hGlyph?.path) {
      capHeight = hGlyph.path.getBoundingBox().y2
    } else {
      capHeight = font.ascender * 0.7
    }
  }

  if (!xHeight || xHeight === 0) {
    const xGlyph = font.charToGlyph('x')
    if (xGlyph?.path) {
      xHeight = xGlyph.path.getBoundingBox().y2
    } else {
      xHeight = font.ascender * 0.5
    }
  }

  const capHeightRatio = capHeight / unitsPerEm
  const ascenderRatio = font.ascender / unitsPerEm
  const descenderRatio = font.descender / unitsPerEm
  const xHeightRatio = xHeight / unitsPerEm

  const recommendedOffset = calculateOptimalOffset({
    capHeightRatio,
    ascenderRatio,
    descenderRatio,
    xHeightRatio,
  })

  return {
    capHeightRatio,
    ascenderRatio,
    descenderRatio,
    xHeightRatio,
    unitsPerEm,
    recommendedOffset,
  }
}

/**
 * Read a font file and extract metrics
 */
export async function measureFont(fontPath: string): Promise<FontMetrics> {
  const buffer = fs.readFileSync(fontPath)
  const font = parseFontBuffer(buffer)
  return extractMetricsFromParsedFont(font)
}

/**
 * Inspect a font file for both alignment metrics and weight/variable capabilities.
 */
export async function inspectFontFile(fontPath: string): Promise<FontInspection> {
  const buffer = fs.readFileSync(fontPath)
  const font = parseFontBuffer(buffer)
  const metrics = extractMetricsFromParsedFont(font)

  const axes = font.tables.fvar?.axes ?? []
  const isVariable = axes.length > 0
  const wghtAxis = axes.find((axis) => axis.tag === 'wght')
  const weightRange: FontWeightRange | null =
    wghtAxis &&
    typeof wghtAxis.minValue === 'number' &&
    typeof wghtAxis.maxValue === 'number'
      ? {
          min: wghtAxis.minValue,
          max: wghtAxis.maxValue,
          default:
            typeof wghtAxis.defaultValue === 'number' ? wghtAxis.defaultValue : wghtAxis.minValue,
        }
      : null

  const rawWeightClass = font.tables.os2?.usWeightClass
  const staticWeight = typeof rawWeightClass === 'number' ? rawWeightClass : null
  const familyName =
    font.names?.preferredFamily?.en ?? font.names?.fontFamily?.en ?? null

  return {
    ...metrics,
    recommendedOffsetCss: formatCapHeightOffset(metrics.recommendedOffset),
    isVariable,
    weightRange,
    staticWeight,
    familyName,
  }
}

/**
 * Find the appropriate font file for a given font config
 * Prefers variable fonts, then static fonts with body weight
 */
export function findFontFile(
  fontDir: string,
  weights: { body: number }
): string | null {
  if (!fs.existsSync(fontDir)) {
    return null
  }

  const files = fs.readdirSync(fontDir, { recursive: true })

  // First try to find a variable font
  const variableFonts = files.filter((f) =>
    typeof f === 'string' && /variable/i.test(f) && /\.(woff2|woff|ttf|otf)$/i.test(f)
  )

  if (variableFonts.length > 0) {
    const varFont = variableFonts[0]
    return typeof varFont === 'string' ? path.resolve(fontDir, varFont) : null
  }

  // Then try to find static font with body weight
  const weightHints: Record<number, string[]> = {
    100: ['thin', '100'],
    200: ['extralight', 'extra-light', '200'],
    300: ['light', '300'],
    400: ['regular', 'normal', '400'],
    500: ['medium', '500'],
    600: ['semibold', 'semi-bold', '600'],
    700: ['bold', '700'],
    800: ['extrabold', 'extra-bold', '800'],
    900: ['black', '900'],
  }

  const hints = weightHints[weights.body] || weightHints[400]

  for (const hint of hints) {
    for (const file of files) {
      if (typeof file !== 'string') continue
      if (
        file.toLowerCase().includes(hint) &&
        /\.(woff2|woff|ttf|otf)$/i.test(file)
      ) {
        return path.resolve(fontDir, file)
      }
    }
  }

  // Last resort: pick any font file
  const allFonts = files.filter(
    (f) => typeof f === 'string' && /\.(woff2|woff|ttf|otf)$/i.test(f)
  )

  if (allFonts.length > 0) {
    const f = allFonts[0]
    return typeof f === 'string' ? path.resolve(fontDir, f) : null
  }

  return null
}
