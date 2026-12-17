/**
 * Logo Inline Utility — Build-Time SVG Inlining & Sanitization
 *
 * Reads SVG files from the /public directory at Astro build time,
 * sanitizes them against XSS, and returns clean inline-ready content.
 *
 * Why fs.readFileSync instead of import.meta.glob?
 *   Vite does not process files under /public — they bypass the module
 *   pipeline and are served as static assets.  import.meta.glob cannot
 *   resolve them.  This module mirrors the approach already used in
 *   astro.config.mjs for config.yaml loading.
 *
 * ## Size Warning
 *   SVGs above ~25 KB (uncompressed) will bloat the HTML payload.
 *   Keep logo SVGs lean — strip Illustrator metadata, use SVGO if needed.
 */

import fs from 'node:fs'
import path from 'node:path'
import sanitizeHtml from 'sanitize-html'

// ── Constants ───────────────────────────────────────────────────────────

const PUBLIC_DIR = path.resolve('public')

/** Extensions treated as inline-able vector graphics */
const SVG_EXT = new Set(['.svg'])

/** Extensions that fall back to the <img> raster channel */
const RASTER_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif'])

// ── Format Detection ────────────────────────────────────────────────────

/** Returns true when the configured path ends with a recognised SVG extension. */
export function isSvgPath(p: string): boolean {
  if (!p) return false
  return SVG_EXT.has(path.extname(p).toLowerCase())
}

/** Returns true when the configured path ends with a recognised raster extension. */
export function isRasterPath(p: string): boolean {
  if (!p) return false
  return RASTER_EXT.has(path.extname(p).toLowerCase())
}

// ── Sanitization ────────────────────────────────────────────────────────

/**
 * Sanitize raw SVG markup for safe inline injection.
 *
 * Removes:
 *  - XML declarations / DOCTYPE (invalid in inline SVG)
 *  - <script> blocks
 *  - on* event handler attributes
 *  - javascript: protocol URLs
 *
 * Uses sanitize-html (devDependency, already present in the project).
 * Falls back to a regex-only pass if the library is unavailable.
 */
const ALLOWED_SVG_TAGS = [
  'svg',
  'g',
  'defs',
  'style',
  'title',
  'desc',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'symbol',
  'use',
  'text',
  'tspan',
]

const ALLOWED_SVG_ATTRIBUTES: sanitizeHtml.IOptions['allowedAttributes'] = {
  '*': [
    'id',
    'class',
    'style',
    'fill',
    'fill-opacity',
    'fill-rule',
    'stroke',
    'stroke-width',
    'stroke-linecap',
    'stroke-linejoin',
    'stroke-dasharray',
    'stroke-dashoffset',
    'stroke-opacity',
    'opacity',
    'transform',
    'clip-path',
    'clip-rule',
    'mask',
    'filter',
    'role',
    'aria-label',
    'aria-hidden',
    'focusable',
  ],
  svg: ['xmlns', 'xmlns:xlink', 'version', 'viewBox', 'width', 'height', 'x', 'y', 'preserveAspectRatio'],
  path: ['d', 'pathLength'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry'],
  circle: ['cx', 'cy', 'r'],
  ellipse: ['cx', 'cy', 'rx', 'ry'],
  line: ['x1', 'y1', 'x2', 'y2'],
  polyline: ['points'],
  polygon: ['points'],
  linearGradient: ['x1', 'y1', 'x2', 'y2', 'gradientUnits', 'gradientTransform'],
  radialGradient: ['cx', 'cy', 'r', 'fx', 'fy', 'gradientUnits', 'gradientTransform'],
  stop: ['offset', 'stop-color', 'stop-opacity'],
  use: ['href', 'xlink:href', 'x', 'y', 'width', 'height'],
  text: ['x', 'y', 'dx', 'dy', 'text-anchor', 'font-family', 'font-size', 'font-weight'],
  tspan: ['x', 'y', 'dx', 'dy'],
}

function sanitizeSvg(raw: string): string {
  let cleaned = raw

  // 1. Strip XML prolog and DOCTYPE — invalid inside HTML <body>
  cleaned = cleaned.replace(/<\?xml[^?]*\?>/gi, '')
  cleaned = cleaned.replace(/<!DOCTYPE[^>]*>/gi, '')

  // 2. Strict SVG whitelist sanitization via sanitize-html
  cleaned = sanitizeHtml(cleaned, {
    allowedTags: ALLOWED_SVG_TAGS,
    allowedAttributes: ALLOWED_SVG_ATTRIBUTES,
    allowedSchemes: ['http', 'https'],
    allowVulnerableTags: true, // needed for <style> inside SVG
    parser: {
      lowerCaseTags: false,
      lowerCaseAttributeNames: false,
    },
  })

  // 3. Strip dangerous CSS constructs inside <style> blocks and any leftover js: URLs
  cleaned = cleaned
    .replace(/<style\b[^>]*>([\s\S]*?)<\/style>/gi, (_match, cssBody: string) => {
      const safeCss = cssBody
        .replace(/expression\s*\(/gi, '/* blocked */(')
        .replace(/javascript\s*:/gi, '/* blocked */:')
        .replace(/@import\b/gi, '/* blocked */')
        .replace(/url\s*\(\s*["']?\s*javascript:/gi, 'url(/* blocked */')
      return `<style>${safeCss}</style>`
    })
    .replace(/\s+on\w+\s*=\s*["'][^"']*["']/gi, '')
    .replace(/\s+on\w+\s*=\s*[^\s>]+/gi, '')
    .replace(/javascript\s*:/gi, '')

  return cleaned
}

// ── Public API ──────────────────────────────────────────────────────────

/**
 * Read an SVG from /public and return sanitized inline-ready content.
 *
 * @param logoPath  Config-resolved path, e.g. '/branding/logo-light.svg'
 * @returns         Clean SVG string, or null if the file is missing/unreadable.
 */
export function getLogoSvg(logoPath: string): string | null {
  if (!logoPath || !isSvgPath(logoPath)) return null

  const normalizedPath = logoPath.replace(/^\/+/, '')
  const fullPath = path.resolve(PUBLIC_DIR, normalizedPath)
  if (fullPath !== PUBLIC_DIR && !fullPath.startsWith(PUBLIC_DIR + path.sep)) {
    console.warn(`[logoInline] Blocked path traversal attempt: ${logoPath}`)
    return null
  }

  if (!fs.existsSync(fullPath)) {
    console.warn(`[logoInline] SVG not found: ${fullPath}`)
    return null
  }

  // Guard against accidentally inlining huge SVGs (safety net — 64 KB)
  const stat = fs.statSync(fullPath)
  if (stat.size > 64 * 1024) {
    console.warn(
      `[logoInline] SVG too large (${(stat.size / 1024).toFixed(1)} KB), skipping inline: ${fullPath}`,
    )
    return null
  }

  try {
    const raw = fs.readFileSync(fullPath, 'utf-8')
    return sanitizeSvg(raw)
  } catch (err) {
    console.error(`[logoInline] Failed to read SVG: ${fullPath}`, err)
    return null
  }
}
