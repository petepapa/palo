import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import zlib from 'node:zlib'
import { inspectFontFile, measureFont } from './font-metrics.ts'
import {
  extractZipEntries,
  findClosestGoogleFontNames,
  installGoogleFont,
  normalizeFontDirName,
  parseGoogleCss2FontFaces,
  recommendFontWeights,
  selectBestFontArchiveFiles,
} from './install-google-font.ts'

/**
 * Minimal deterministic ZIP builder (supports Store=0 and Deflate=8) for offline tests.
 */
function buildTestZip(
  entries: Array<{ name: string; data: Buffer; compress?: boolean }>,
): Buffer {
  const localParts: Buffer[] = []
  const centralParts: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, 'utf8')
    const useDeflate = Boolean(entry.compress)
    const method = useDeflate ? 8 : 0
    const payload = useDeflate ? zlib.deflateRawSync(entry.data) : entry.data

    const localHeader = Buffer.alloc(30)
    localHeader.writeUInt32LE(0x04034b50, 0)
    localHeader.writeUInt16LE(20, 4)
    localHeader.writeUInt16LE(0, 6)
    localHeader.writeUInt16LE(method, 8)
    localHeader.writeUInt32LE(0, 14) // CRC unused by extractZipEntries
    localHeader.writeUInt32LE(payload.length, 18)
    localHeader.writeUInt32LE(entry.data.length, 22)
    localHeader.writeUInt16LE(nameBuf.length, 26)
    localHeader.writeUInt16LE(0, 28)

    localParts.push(localHeader, nameBuf, payload)

    const centralHeader = Buffer.alloc(46)
    centralHeader.writeUInt32LE(0x02014b50, 0)
    centralHeader.writeUInt16LE(20, 4)
    centralHeader.writeUInt16LE(20, 6)
    centralHeader.writeUInt16LE(0, 8)
    centralHeader.writeUInt16LE(method, 10)
    centralHeader.writeUInt32LE(0, 16)
    centralHeader.writeUInt32LE(payload.length, 20)
    centralHeader.writeUInt32LE(entry.data.length, 24)
    centralHeader.writeUInt16LE(nameBuf.length, 28)
    centralHeader.writeUInt16LE(0, 30)
    centralHeader.writeUInt16LE(0, 32)
    centralHeader.writeUInt32LE(offset, 42)

    centralParts.push(centralHeader, nameBuf)
    offset += localHeader.length + nameBuf.length + payload.length
  }

  const centralDir = Buffer.concat(centralParts)
  const eocd = Buffer.alloc(22)
  eocd.writeUInt32LE(0x06054b50, 0)
  eocd.writeUInt16LE(0, 4)
  eocd.writeUInt16LE(0, 6)
  eocd.writeUInt16LE(entries.length, 8)
  eocd.writeUInt16LE(entries.length, 10)
  eocd.writeUInt32LE(centralDir.length, 12)
  eocd.writeUInt32LE(offset, 16)
  eocd.writeUInt16LE(0, 20)

  return Buffer.concat([...localParts, centralDir, eocd])
}

test('font-metrics measures League Spartan with negative capHeightOffset and variable range', async () => {
  const fontPath = path.resolve('public/fonts/League_Spartan/LeagueSpartan-VariableFont_wght.ttf')
  const metrics = await measureFont(fontPath)
  assert.ok(metrics.recommendedOffset < -0.05 && metrics.recommendedOffset > -0.15)

  const inspection = await inspectFontFile(fontPath)
  assert.equal(inspection.recommendedOffsetCss, '-0.10em')
  assert.equal(inspection.isVariable, true)
  assert.deepEqual(inspection.weightRange, { min: 100, max: 900, default: 100 })
})

test('normalizeFontDirName sanitizes names and rejects path traversal', () => {
  assert.equal(normalizeFontDirName('Plus Jakarta Sans'), 'Plus_Jakarta_Sans')
  assert.equal(normalizeFontDirName('  IBM Plex Mono  '), 'IBM_Plex_Mono')
  assert.throws(() => normalizeFontDirName(''), /empty/i)
  assert.throws(() => normalizeFontDirName('../escape'), /not allowed/i)
  assert.throws(() => normalizeFontDirName('a/b'), /not allowed/i)
})

test('extractZipEntries extracts stored and deflated entries and rejects path traversal', () => {
  const zip = buildTestZip([
    { name: 'Font-VariableFont_wght.ttf', data: Buffer.from('var-font-bytes'), compress: true },
    { name: 'OFL.txt', data: Buffer.from('SIL Open Font License'), compress: false },
  ])

  const extracted = extractZipEntries(zip)
  assert.equal(extracted.get('Font-VariableFont_wght.ttf')?.toString(), 'var-font-bytes')
  assert.equal(extracted.get('OFL.txt')?.toString(), 'SIL Open Font License')

  const badZip = buildTestZip([{ name: '../../evil.txt', data: Buffer.from('bad') }])
  assert.throws(() => extractZipEntries(badZip), /Unsafe ZIP entry path/)
})

test('selectBestFontArchiveFiles prefers variable fonts and falls back to static files', () => {
  const mixedArchive = new Map<string, Buffer>([
    ['__MACOSX/._Foo-VariableFont_wght.ttf', Buffer.from('junk')],
    ['Foo-VariableFont_wght.ttf', Buffer.from('var-normal')],
    ['Foo-Italic-VariableFont_wght.ttf', Buffer.from('var-italic')],
    ['static/Foo-Regular.ttf', Buffer.from('static-reg')],
    ['static/Foo-Bold.ttf', Buffer.from('static-bold')],
    ['OFL.txt', Buffer.from('license')],
  ])

  const selectedVar = selectBestFontArchiveFiles(mixedArchive)
  assert.deepEqual([...selectedVar.keys()].sort(), [
    'Foo-Italic-VariableFont_wght.ttf',
    'Foo-VariableFont_wght.ttf',
    'OFL.txt',
  ])

  const staticArchive = new Map<string, Buffer>([
    ['static/Bar-Regular.ttf', Buffer.from('reg')],
    ['static/Bar-Bold.ttf', Buffer.from('bold')],
    ['README.txt', Buffer.from('readme')],
  ])

  const selectedStatic = selectBestFontArchiveFiles(staticArchive)
  assert.deepEqual([...selectedStatic.keys()].sort(), [
    'Bar-Bold.ttf',
    'Bar-Regular.ttf',
    'README.txt',
  ])
})

test('parseGoogleCss2FontFaces parses normal, italic, and variable weights', () => {
  const css = `
    /* latin */
    @font-face {
      font-family: 'Space Grotesk';
      font-style: normal;
      font-weight: 300 700;
      src: url(https://fonts.gstatic.com/s/spacegrotesk/v16/var.ttf) format('truetype');
      unicode-range: U+0000-00FF;
    }
    @font-face {
      font-family: 'Space Grotesk';
      font-style: italic;
      font-weight: 700;
      src: url(https://fonts.gstatic.com/s/spacegrotesk/v16/bolditalic.ttf) format('truetype');
    }
  `

  const faces = parseGoogleCss2FontFaces(css)
  assert.equal(faces.length, 2)
  assert.deepEqual(faces[0], {
    weight: 300,
    weightMax: 700,
    style: 'normal',
    url: 'https://fonts.gstatic.com/s/spacegrotesk/v16/var.ttf',
    ext: '.ttf',
    unicodeRange: 'U+0000-00FF',
  })
  assert.equal(faces[1].style, 'italic')
  assert.equal(faces[1].weight, 700)
})

test('recommendFontWeights clamps variable ranges and warns on single-weight static fonts', () => {
  assert.deepEqual(recommendFontWeights({ isVariable: true, min: 300, max: 700 }), {
    body: 400,
    accent: 500,
    heading: 700,
  })

  assert.deepEqual(recommendFontWeights({ isVariable: true, min: 400, max: 600 }), {
    body: 400,
    accent: 500,
    heading: 600,
  })

  const staticMulti = recommendFontWeights({
    isVariable: false,
    staticWeights: [300, 400, 600, 700],
  })
  assert.equal(staticMulti.body, 400)
  assert.equal(staticMulti.accent, 600)
  assert.equal(staticMulti.heading, 700)
  assert.equal(staticMulti.warning, undefined)

  const staticSingle = recommendFontWeights({ isVariable: false, staticWeights: [400] })
  assert.equal(staticSingle.body, 400)
  assert.match(staticSingle.warning ?? '', /Only 1 static weight/)
})

test('findClosestGoogleFontNames suggests close matches for typos', () => {
  const catalog = ['Inter', 'Instrument Serif', 'Space Grotesk', 'Plus Jakarta Sans', 'Syne']
  const suggestions = findClosestGoogleFontNames('Plus Jakrta Sans', catalog, 3)
  assert.equal(suggestions[0], 'Plus Jakarta Sans')
})

test('installGoogleFont writes ZIP font files and measures real font metrics offline', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'palo-font-test-'))
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }))

  const realTtfBytes = fs.readFileSync(
    path.resolve('public/fonts/League_Spartan/LeagueSpartan-VariableFont_wght.ttf'),
  )
  const fakeZip = buildTestZip([
    { name: 'TestFont-VariableFont_wght.ttf', data: realTtfBytes, compress: true },
    { name: 'static/TestFont-Regular.ttf', data: Buffer.from('ignored-static') },
    { name: 'OFL.txt', data: Buffer.from('OFL') },
  ])

  const mockFetch: typeof fetch = async () =>
    new Response(new Uint8Array(fakeZip), {
      status: 200,
      headers: { 'content-type': 'application/zip' },
    })

  const result = await installGoogleFont({
    family: 'Test Grotesk',
    publicFontsRoot: tmpRoot,
    fetchImpl: mockFetch,
  })

  assert.equal(result.name, 'Test Grotesk')
  assert.equal(result.configPath, '/fonts/Test_Grotesk/')
  assert.equal(result.source, 'google-zip')
  assert.equal(result.isVariable, true)
  assert.equal(result.capHeightOffset, '-0.10em')
  assert.deepEqual(result.files, ['OFL.txt', 'TestFont-VariableFont_wght.ttf'])
  assert.ok(fs.existsSync(path.join(tmpRoot, 'Test_Grotesk', 'TestFont-VariableFont_wght.ttf')))
  assert.ok(!fs.existsSync(path.join(tmpRoot, 'Test_Grotesk', 'TestFont-Regular.ttf')))
})

test('installGoogleFont gives actionable guidance when sandbox blocks network', async (t) => {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'palo-font-net-test-'))
  t.after(() => fs.rmSync(tmpRoot, { recursive: true, force: true }))

  const offlineFetch: typeof fetch = async () => {
    throw new TypeError('fetch failed')
  }

  await assert.rejects(
    () =>
      installGoogleFont({
        family: 'Instrument Sans',
        publicFontsRoot: tmpRoot,
        fetchImpl: offlineFetch,
      }),
    /npm run palo:font -- "Instrument Sans"/,
  )
})
