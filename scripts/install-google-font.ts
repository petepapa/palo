/**
 * Google Fonts Installer for Palo
 *
 * Downloads a Google Font locally into public/fonts/<Font_Dir>/,
 * keeps optimal variable/static font files compatible with DefaultLayout.astro,
 * inspects weight capabilities, and measures capHeightOffset via font-metrics.ts.
 *
 * Usage:
 *   npm run palo:font -- "Plus Jakarta Sans"
 *   npm run palo:font -- "Instrument Serif" --dir Instrument_Serif --force --json
 */

import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import zlib from 'node:zlib'
import { findFontFile, inspectFontFile, type FontInspection } from './font-metrics.ts'

export interface Css2FontFace {
  weight: number
  weightMax?: number
  style: 'normal' | 'italic'
  url: string
  ext: string
  unicodeRange?: string
}

export interface WeightRecommendation {
  body: number
  accent: number
  heading: number
  warning?: string
}

export interface InstallGoogleFontOptions {
  family: string
  dirName?: string
  force?: boolean
  publicFontsRoot?: string
  fetchImpl?: typeof fetch
}

export interface InstallGoogleFontResult {
  name: string
  dirName: string
  configPath: string
  targetDir: string
  source: 'google-zip' | 'google-css2'
  isVariable: boolean
  availableWeights: {
    min?: number
    max?: number
    staticWeights?: number[]
  }
  recommendedWeights: WeightRecommendation
  capHeightOffset: string
  files: string[]
  warnings: string[]
  inspection: FontInspection | null
}

const FONT_FILE_RE = /\.(woff2|woff|ttf|otf)$/i
const LICENSE_FILE_RE = /^(ofl|license|ufl|readme)\.txt$/i
const FONT_EXT_PRIORITY = ['.woff2', '.woff', '.ttf', '.otf']

/**
 * Normalize a Google Font family name into a safe directory name under public/fonts/.
 */
export function normalizeFontDirName(rawName: string): string {
  const trimmed = rawName.trim()
  if (!trimmed) {
    throw new Error('Font name must not be empty.')
  }
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\')) {
    throw new Error(`Invalid font directory name "${rawName}": path separators and ".." are not allowed.`)
  }
  const normalized = trimmed
    .replace(/[^A-Za-z0-9_-]+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '')

  if (!normalized || normalized === '.' || normalized === '..') {
    throw new Error(`Could not derive a valid directory name from "${rawName}".`)
  }

  return normalized
}

/**
 * Extract files from a standard ZIP buffer (supports Stored=0 and Deflate=8).
 */
export function extractZipEntries(zipBuffer: Buffer): Map<string, Buffer> {
  if (zipBuffer.length < 22) {
    throw new Error('Invalid ZIP archive: buffer is too small.')
  }

  // Locate End of Central Directory record (0x06054b50)
  const minOffset = Math.max(0, zipBuffer.length - 65535 - 22)
  let eocdOffset = -1
  for (let offset = zipBuffer.length - 22; offset >= minOffset; offset -= 1) {
    if (zipBuffer.readUInt32LE(offset) === 0x06054b50) {
      eocdOffset = offset
      break
    }
  }

  if (eocdOffset === -1) {
    throw new Error('Invalid ZIP archive: End of Central Directory signature not found.')
  }

  const entryCount = zipBuffer.readUInt16LE(eocdOffset + 10)
  const centralDirOffset = zipBuffer.readUInt32LE(eocdOffset + 16)

  const entries = new Map<string, Buffer>()
  let cursor = centralDirOffset

  for (let i = 0; i < entryCount; i += 1) {
    if (cursor + 46 > zipBuffer.length || zipBuffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new Error('Invalid ZIP archive: malformed Central Directory header.')
    }

    const compressionMethod = zipBuffer.readUInt16LE(cursor + 10)
    const compressedSize = zipBuffer.readUInt32LE(cursor + 20)
    const fileNameLen = zipBuffer.readUInt16LE(cursor + 28)
    const extraLen = zipBuffer.readUInt16LE(cursor + 30)
    const commentLen = zipBuffer.readUInt16LE(cursor + 32)
    const localHeaderOffset = zipBuffer.readUInt32LE(cursor + 42)

    const rawName = zipBuffer.subarray(cursor + 46, cursor + 46 + fileNameLen).toString('utf8')
    cursor += 46 + fileNameLen + extraLen + commentLen

    if (rawName.endsWith('/')) {
      continue
    }

    const normalizedName = rawName.replace(/\\/g, '/')
    const segments = normalizedName.split('/')
    if (
      normalizedName.startsWith('/') ||
      segments.some((segment) => segment === '..')
    ) {
      throw new Error(`Unsafe ZIP entry path rejected: "${rawName}"`)
    }

    if (
      localHeaderOffset + 30 > zipBuffer.length ||
      zipBuffer.readUInt32LE(localHeaderOffset) !== 0x04034b50
    ) {
      throw new Error(`Invalid ZIP archive: malformed local file header for "${rawName}".`)
    }

    const localFileNameLen = zipBuffer.readUInt16LE(localHeaderOffset + 26)
    const localExtraLen = zipBuffer.readUInt16LE(localHeaderOffset + 28)
    const dataStart = localHeaderOffset + 30 + localFileNameLen + localExtraLen
    const dataEnd = dataStart + compressedSize

    if (dataEnd > zipBuffer.length) {
      throw new Error(`Invalid ZIP archive: compressed data out of bounds for "${rawName}".`)
    }

    const compressedSlice = zipBuffer.subarray(dataStart, dataEnd)
    let content: Buffer
    if (compressionMethod === 0) {
      content = Buffer.from(compressedSlice)
    } else if (compressionMethod === 8) {
      content = zlib.inflateRawSync(compressedSlice)
    } else {
      throw new Error(`Unsupported ZIP compression method (${compressionMethod}) for "${rawName}".`)
    }

    entries.set(normalizedName, content)
  }

  return entries
}

function pickBestVariableFile(candidates: string[]): string | null {
  if (candidates.length === 0) return null

  for (const ext of FONT_EXT_PRIORITY) {
    const extMatches = candidates
      .filter((entryPath) => path.posix.extname(entryPath).toLowerCase() === ext)
      .sort()
    if (extMatches.length === 0) continue

    const wghtMatch = extMatches.find((entryPath) => /wght/i.test(path.posix.basename(entryPath)))
    return wghtMatch ?? extMatches[0]
  }

  return candidates.sort()[0] ?? null
}

/**
 * Select the cleanest set of font + license files from an extracted Google Fonts archive.
 *
 * When VariableFont files are present, keeps only the best normal and italic variable files
 * (skipping redundant `static/` copies). Otherwise keeps the static font files flat.
 */
export function selectBestFontArchiveFiles(entries: Map<string, Buffer>): Map<string, Buffer> {
  const selected = new Map<string, Buffer>()
  const fontPaths: string[] = []
  const licensePaths: string[] = []

  for (const entryPath of entries.keys()) {
    const normalized = entryPath.replace(/\\/g, '/')
    if (normalized.startsWith('__MACOSX/')) continue
    const base = path.posix.basename(normalized)
    if (!base || base.startsWith('._')) continue

    if (FONT_FILE_RE.test(base)) {
      fontPaths.push(normalized)
    } else if (LICENSE_FILE_RE.test(base)) {
      licensePaths.push(normalized)
    }
  }

  const variablePaths = fontPaths.filter((p) => /variablefont/i.test(path.posix.basename(p)))
  if (variablePaths.length > 0) {
    const normalVar = pickBestVariableFile(
      variablePaths.filter((p) => !/italic/i.test(path.posix.basename(p))),
    )
    const italicVar = pickBestVariableFile(
      variablePaths.filter((p) => /italic/i.test(path.posix.basename(p))),
    )
    if (normalVar) {
      selected.set(path.posix.basename(normalVar), entries.get(normalVar)!)
    }
    if (italicVar) {
      selected.set(path.posix.basename(italicVar), entries.get(italicVar)!)
    }
  } else {
    // Static-only font archive: flatten into target dir and prefer higher-priority format on stem collision
    const byStem = new Map<string, string>()
    for (const fontPath of fontPaths.sort()) {
      const base = path.posix.basename(fontPath)
      const ext = path.posix.extname(base).toLowerCase()
      const stem = base.slice(0, base.length - ext.length)
      const existing = byStem.get(stem)
      if (!existing) {
        byStem.set(stem, fontPath)
        continue
      }
      const existingPriority = FONT_EXT_PRIORITY.indexOf(path.posix.extname(existing).toLowerCase())
      const nextPriority = FONT_EXT_PRIORITY.indexOf(ext)
      if (nextPriority !== -1 && (existingPriority === -1 || nextPriority < existingPriority)) {
        byStem.set(stem, fontPath)
      }
    }

    for (const chosenPath of byStem.values()) {
      selected.set(path.posix.basename(chosenPath), entries.get(chosenPath)!)
    }
  }

  for (const licensePath of licensePaths.sort()) {
    const base = path.posix.basename(licensePath)
    if (!selected.has(base)) {
      selected.set(base, entries.get(licensePath)!)
    }
  }

  return selected
}

/**
 * Parse @font-face declarations returned by Google Fonts CSS2 API.
 */
export function parseGoogleCss2FontFaces(cssText: string): Css2FontFace[] {
  const faces: Css2FontFace[] = []
  const blockRe = /@font-face\s*\{([\s\S]*?)\}/gi

  let match: RegExpExecArray | null
  while ((match = blockRe.exec(cssText)) !== null) {
    const block = match[1]
    const styleMatch = block.match(/font-style:\s*(normal|italic)/i)
    const weightMatch = block.match(/font-weight:\s*(\d{3})(?:\s+(\d{3}))?/i)
    const urlMatch = block.match(/url\((['"]?)(https?:\/\/[^)'"]+)\1\)/i)
    const unicodeMatch = block.match(/unicode-range:\s*([^;]+)/i)

    if (!weightMatch || !urlMatch) continue

    const weight = Number.parseInt(weightMatch[1], 10)
    const weightMax = weightMatch[2] ? Number.parseInt(weightMatch[2], 10) : undefined
    const style = styleMatch?.[1]?.toLowerCase() === 'italic' ? 'italic' : 'normal'
    const url = urlMatch[2]
    const urlExtMatch = url.match(/\.(woff2|woff|ttf|otf)(?:[?#]|$)/i)
    const formatMatch = block.match(/format\(['"]?(woff2|woff|truetype|opentype)['"]?\)/i)
    let ext = urlExtMatch ? `.${urlExtMatch[1].toLowerCase()}` : '.ttf'
    if (!urlExtMatch && formatMatch) {
      const fmt = formatMatch[1].toLowerCase()
      ext = fmt === 'truetype' ? '.ttf' : fmt === 'opentype' ? '.otf' : `.${fmt}`
    }

    faces.push({
      weight,
      ...(weightMax !== undefined ? { weightMax } : {}),
      style,
      url,
      ext,
      ...(unicodeMatch ? { unicodeRange: unicodeMatch[1].trim() } : {}),
    })
  }

  return faces
}

function snapWeightInRange(target: number, min: number, max: number): number {
  const clamped = Math.max(min, Math.min(max, target))
  const step = max - min >= 200 ? 100 : 50
  const snapped = Math.round(clamped / step) * step
  return Math.max(min, Math.min(max, snapped))
}

/**
 * Recommend body / accent / heading weights from a font's available weight range.
 */
export function recommendFontWeights(available: {
  isVariable: boolean
  min?: number
  max?: number
  staticWeights?: number[]
}): WeightRecommendation {
  if (available.isVariable) {
    const min = available.min ?? 100
    const max = available.max ?? 900
    const body = snapWeightInRange(400, min, max)
    let accent = snapWeightInRange(500, min, max)
    if (accent === body && max >= body + 100) {
      accent = Math.min(max, body + 100)
    }
    let heading = snapWeightInRange(700, min, max)
    if (heading <= accent && max >= accent + 100) {
      heading = Math.min(max, accent + 100)
    }

    const warning =
      max - min < 200
        ? `Variable weight range (${min}-${max}) is narrow; headings and body will have subtle weight contrast.`
        : undefined

    return { body, accent, heading, ...(warning ? { warning } : {}) }
  }

  const uniqueWeights = [...new Set(available.staticWeights ?? [])]
    .filter((w) => Number.isFinite(w) && w >= 100 && w <= 900)
    .sort((a, b) => a - b)

  if (uniqueWeights.length === 0) {
    return {
      body: 400,
      accent: 500,
      heading: 700,
      warning: 'Could not detect static font weights; falling back to 400/500/700.',
    }
  }

  const pickClosest = (target: number, preferHigher: boolean): number => {
    let best = uniqueWeights[0]
    let bestDiff = Math.abs(best - target)
    for (const w of uniqueWeights) {
      const diff = Math.abs(w - target)
      if (diff < bestDiff || (diff === bestDiff && preferHigher && w > best)) {
        best = w
        bestDiff = diff
      }
    }
    return best
  }

  const body = pickClosest(400, false)
  let accent = pickClosest(500, true)
  if (accent === body) {
    const nextUp = uniqueWeights.find((w) => w > body)
    if (nextUp !== undefined) accent = nextUp
  }
  let heading = pickClosest(700, true)
  if (heading <= accent) {
    const topWeight = uniqueWeights[uniqueWeights.length - 1]
    if (topWeight > accent) heading = topWeight
  }

  const warning =
    uniqueWeights.length < 2
      ? `Only 1 static weight (${uniqueWeights[0]}) is available. Consider picking a multi-weight or variable Google Font so headings and body text maintain visual hierarchy.`
      : undefined

  return { body, accent, heading, ...(warning ? { warning } : {}) }
}

function levenshtein(a: string, b: string): number {
  const m = a.length
  const n = b.length
  const dp: number[] = Array.from({ length: n + 1 }, (_, j) => j)

  for (let i = 1; i <= m; i += 1) {
    let prev = dp[0]
    dp[0] = i
    for (let j = 1; j <= n; j += 1) {
      const temp = dp[j]
      const cost = a[i - 1] === b[j - 1] ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = temp
    }
  }

  return dp[n]
}

/**
 * Find closest matching Google Font names for typo recovery.
 */
export function findClosestGoogleFontNames(
  query: string,
  catalogNames: string[],
  limit = 5,
): string[] {
  const needle = query.trim().toLowerCase()
  if (!needle || catalogNames.length === 0) return []

  const scored = catalogNames.map((name) => {
    const lower = name.toLowerCase()
    const exact = lower === needle ? 0 : 1
    const prefix = lower.startsWith(needle) ? 0 : 1
    const includes = lower.includes(needle) || needle.includes(lower) ? 0 : 1
    const dist = levenshtein(needle, lower)
    return { name, exact, prefix, includes, dist }
  })

  scored.sort(
    (a, b) =>
      a.exact - b.exact ||
      a.prefix - b.prefix ||
      a.includes - b.includes ||
      a.dist - b.dist ||
      a.name.localeCompare(b.name),
  )

  return scored.slice(0, limit).map((item) => item.name)
}

function isNetworkError(error: unknown): boolean {
  if (!(error instanceof Error)) return false
  const message = `${error.message} ${String((error as { cause?: unknown }).cause ?? '')}`.toLowerCase()
  return (
    message.includes('fetch failed') ||
    message.includes('enotfound') ||
    message.includes('econnrefused') ||
    message.includes('eai_again') ||
    message.includes('etimedout') ||
    message.includes('network')
  )
}

async function fetchGoogleFontSuggestions(
  family: string,
  fetchImpl: typeof fetch,
): Promise<string[]> {
  try {
    const res = await fetchImpl('https://fonts.google.com/metadata/fonts')
    if (!res.ok) return []
    const text = await res.text()
    const cleaned = text.replace(/^\)\]\}'\s*\n?/, '')
    const parsed = JSON.parse(cleaned) as { familyMetadataList?: Array<{ family?: string }> }
    const names = (parsed.familyMetadataList ?? [])
      .map((item) => item.family)
      .filter((name): name is string => typeof name === 'string' && name.length > 0)
    return findClosestGoogleFontNames(family, names, 5)
  } catch {
    return []
  }
}

function selectPrimaryCss2Faces(faces: Css2FontFace[]): Css2FontFace[] {
  const byKey = new Map<string, Css2FontFace>()
  for (const face of faces) {
    const key = `${face.style}:${face.weight}:${face.weightMax ?? face.weight}`
    const existing = byKey.get(key)
    const isLatin = !face.unicodeRange || /U\+0000-00FF/i.test(face.unicodeRange)
    if (!existing || isLatin) {
      byKey.set(key, face)
    }
  }
  return [...byKey.values()]
}

async function tryCss2Fallback(
  family: string,
  dirName: string,
  fetchImpl: typeof fetch,
): Promise<Map<string, Buffer> | null> {
  const encoded = encodeURIComponent(family).replace(/%20/g, '+')
  const candidateUrls = [
    `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,100..900;1,100..900&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}:wght@100..900&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}:ital,wght@0,200;0,300;0,400;0,500;0,600;0,700;0,800;1,400;1,700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}:wght@300;400;500;600;700&display=swap`,
    `https://fonts.googleapis.com/css2?family=${encoded}&display=swap`,
  ]

  let parsedFaces: Css2FontFace[] = []
  for (const url of candidateUrls) {
    const res = await fetchImpl(url, {
      headers: {
        // Older desktop UA prompts Google Fonts CSS2 to serve TTF binaries (compatible with opentype.js and DefaultLayout.astro)
        'User-Agent': 'Mozilla/5.0 (compatible)',
      },
    })
    if (!res.ok) continue
    const css = await res.text()
    const faces = selectPrimaryCss2Faces(parseGoogleCss2FontFaces(css))
    if (faces.length > 0) {
      parsedFaces = faces
      break
    }
  }

  if (parsedFaces.length === 0) return null

  const downloaded = new Map<string, Buffer>()
  for (const face of parsedFaces) {
    const fileRes = await fetchImpl(face.url)
    if (!fileRes.ok) continue
    const buf = Buffer.from(await fileRes.arrayBuffer())
    const isVarRange = face.weightMax !== undefined && face.weightMax > face.weight
    const suffix = face.style === 'italic' ? 'Italic' : ''
    const fileName = isVarRange
      ? `${dirName}-VariableFont_wght${suffix}${face.ext}`
      : `${dirName}-${face.weight}${suffix}${face.ext}`
    downloaded.set(fileName, buf)
  }

  return downloaded.size > 0 ? downloaded : null
}

/**
 * Download and install a Google Font locally into public/fonts/<dirName>/,
 * then inspect its weight capabilities and capHeightOffset.
 */
export async function installGoogleFont(
  options: InstallGoogleFontOptions,
): Promise<InstallGoogleFontResult> {
  const family = options.family.trim()
  const dirName = normalizeFontDirName(options.dirName ?? family)
  const publicFontsRoot = path.resolve(
    options.publicFontsRoot ?? path.resolve(process.cwd(), 'public/fonts'),
  )
  const targetDir = path.resolve(publicFontsRoot, dirName)
  const fetchImpl = options.fetchImpl ?? fetch

  if (!targetDir.startsWith(publicFontsRoot + path.sep) && targetDir !== publicFontsRoot) {
    throw new Error(`Resolved target directory "${targetDir}" escapes "${publicFontsRoot}".`)
  }

  if (fs.existsSync(targetDir)) {
    const existingEntries = fs.readdirSync(targetDir)
    if (existingEntries.length > 0 && !options.force) {
      throw new Error(
        `Target font directory "${targetDir}" already exists and is not empty. Pass --force to overwrite.`,
      )
    }
  }

  let selectedFiles: Map<string, Buffer> | null = null
  let source: 'google-zip' | 'google-css2' = 'google-zip'

  try {
    const zipUrl = `https://fonts.google.com/download?family=${encodeURIComponent(family)}`
    const zipRes = await fetchImpl(zipUrl)

    if (zipRes.ok) {
      const archiveBuffer = Buffer.from(await zipRes.arrayBuffer())
      if (archiveBuffer.length >= 4 && archiveBuffer[0] === 0x50 && archiveBuffer[1] === 0x4b) {
        const entries = extractZipEntries(archiveBuffer)
        const bestFiles = selectBestFontArchiveFiles(entries)
        const hasFont = [...bestFiles.keys()].some((name) => FONT_FILE_RE.test(name))
        if (hasFont) {
          selectedFiles = bestFiles
          source = 'google-zip'
        }
      }
    }

    if (!selectedFiles) {
      const css2Files = await tryCss2Fallback(family, dirName, fetchImpl)
      if (css2Files) {
        selectedFiles = css2Files
        source = 'google-css2'
      }
    }
  } catch (error) {
    if (isNetworkError(error)) {
      throw new Error(
        `Unable to reach Google Fonts (network access may be blocked in this environment). Ask the user to run this command in a normal terminal with internet access:\n\n  npm run palo:font -- "${family}"\n`,
      )
    }
    throw error
  }

  if (!selectedFiles || selectedFiles.size === 0) {
    const suggestions = await fetchGoogleFontSuggestions(family, fetchImpl)
    const hint =
      suggestions.length > 0
        ? ` Closest Google Fonts matches: ${suggestions.join(', ')}.`
        : ' Verify the exact family name at https://fonts.google.com/.'
    throw new Error(`Google Font "${family}" was not found.${hint}`)
  }

  if (options.force && fs.existsSync(targetDir)) {
    fs.rmSync(targetDir, { recursive: true, force: true })
  }
  fs.mkdirSync(targetDir, { recursive: true })

  const writtenFiles: string[] = []
  for (const [fileName, content] of selectedFiles.entries()) {
    const outPath = path.resolve(targetDir, fileName)
    fs.writeFileSync(outPath, content)
    writtenFiles.push(fileName)
  }

  const fontFiles = writtenFiles.filter((name) => FONT_FILE_RE.test(name)).sort()
  const variableFontName =
    fontFiles.find((name) => /variablefont/i.test(name) && !/italic/i.test(name)) ??
    fontFiles.find((name) => /variablefont/i.test(name))

  const warnings: string[] = []
  let inspection: FontInspection | null = null
  let isVariable = false
  let availableWeights: InstallGoogleFontResult['availableWeights'] = {}

  const primaryFontPath =
    (variableFontName ? path.resolve(targetDir, variableFontName) : null) ??
    findFontFile(targetDir, { body: 400 }) ??
    (fontFiles[0] ? path.resolve(targetDir, fontFiles[0]) : null)

  if (primaryFontPath) {
    try {
      inspection = await inspectFontFile(primaryFontPath)
    } catch (err) {
      warnings.push(
        `Could not parse OpenType metrics from "${path.basename(primaryFontPath)}": ${err instanceof Error ? err.message : String(err)}`,
      )
    }
  }

  if (variableFontName && inspection?.isVariable && inspection.weightRange) {
    isVariable = true
    availableWeights = {
      min: inspection.weightRange.min,
      max: inspection.weightRange.max,
    }
  } else if (variableFontName) {
    isVariable = true
    availableWeights = { min: 100, max: 900 }
  } else {
    const detectedWeights: number[] = []
    for (const fileName of fontFiles) {
      if (/italic/i.test(fileName)) continue
      const fullPath = path.resolve(targetDir, fileName)
      try {
        const info = await inspectFontFile(fullPath)
        if (info.staticWeight) {
          detectedWeights.push(info.staticWeight)
          continue
        }
      } catch {
        // Fall through to filename hint
      }
      const weightHintMatch = fileName.match(/(?:^|[-_])([1-9]00)(?:[-_.]|$)/)
      if (weightHintMatch) {
        detectedWeights.push(Number.parseInt(weightHintMatch[1], 10))
      }
    }
    availableWeights = {
      staticWeights: [...new Set(detectedWeights)].sort((a, b) => a - b),
    }
  }

  const recommendedWeights = recommendFontWeights({
    isVariable,
    min: availableWeights.min,
    max: availableWeights.max,
    staticWeights: availableWeights.staticWeights,
  })
  if (recommendedWeights.warning) {
    warnings.push(recommendedWeights.warning)
  }

  const capHeightOffset = inspection?.recommendedOffsetCss ?? '-0.05em'

  return {
    name: family,
    dirName,
    configPath: `/fonts/${dirName}/`,
    targetDir,
    source,
    isVariable,
    availableWeights,
    recommendedWeights,
    capHeightOffset,
    files: writtenFiles.sort(),
    warnings,
    inspection,
  }
}

function parseCliArgs(argv: string[]): {
  family: string
  dirName?: string
  force: boolean
  json: boolean
} {
  let dirName: string | undefined
  let force = false
  let json = false
  const positionals: string[] = []

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]
    if (arg === '--force') {
      force = true
    } else if (arg === '--json') {
      json = true
    } else if (arg === '--dir') {
      dirName = argv[i + 1]
      i += 1
    } else if (arg.startsWith('--dir=')) {
      dirName = arg.slice('--dir='.length)
    } else if (arg === '--help' || arg === '-h') {
      console.log('Usage: npm run palo:font -- "<Google Font Name>" [--dir <Subdir>] [--force] [--json]')
      process.exit(0)
    } else {
      positionals.push(arg)
    }
  }

  const family = positionals.join(' ').trim()
  if (!family) {
    console.error('Error: Please provide a Google Font family name.\nUsage: npm run palo:font -- "<Google Font Name>" [--dir <Subdir>] [--force] [--json]')
    process.exit(1)
  }

  return { family, dirName, force, json }
}

async function main(): Promise<void> {
  const args = parseCliArgs(process.argv.slice(2))
  const result = await installGoogleFont(args)

  if (args.json) {
    console.log(JSON.stringify(result, null, 2))
    return
  }

  console.log(`\n✅ Installed Google Font "${result.name}" (${result.source})`)
  console.log(`   Directory: ${result.configPath}`)
  console.log(`   Files:     ${result.files.join(', ')}`)
  if (result.isVariable) {
    console.log(
      `   Type:      Variable font (weight ${result.availableWeights.min}..${result.availableWeights.max})`,
    )
  } else {
    console.log(
      `   Type:      Static weights (${result.availableWeights.staticWeights?.join(', ') || 'unknown'})`,
    )
  }

  if (result.warnings.length > 0) {
    console.log('\n⚠️  Warnings:')
    for (const warning of result.warnings) {
      console.log(`   • ${warning}`)
    }
  }

  console.log('\nPaste into src/config.yaml under branding.font:')
  console.log(`  font:
    name: '${result.name}'
    path: '${result.configPath}'
    weights:
      body: ${result.recommendedWeights.body}
      accent: ${result.recommendedWeights.accent}
      heading: ${result.recommendedWeights.heading}
    capHeightOffset: '${result.capHeightOffset}'`)
  console.log('')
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
