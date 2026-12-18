import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import test from 'node:test'
import yaml from 'js-yaml'
import { checkPaloConfig, oklchToSrgb, srgbToOklch, wcagContrastRatio } from './check-palo-config.ts'

function createFixtureWorkspace(t: test.TestContext): {
  root: string
  configPath: string
  publicDir: string
  writeConfig: (mutator: (cfg: Record<string, unknown>) => void) => void
} {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'palo-check-test-'))
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const publicDir = path.join(root, 'public')
  const configPath = path.join(root, 'config.yaml')

  fs.mkdirSync(path.join(publicDir, 'fonts/League_Spartan'), { recursive: true })
  fs.mkdirSync(path.join(publicDir, 'branding'), { recursive: true })
  fs.copyFileSync(
    path.resolve('public/fonts/League_Spartan/LeagueSpartan-VariableFont_wght.ttf'),
    path.join(publicDir, 'fonts/League_Spartan/LeagueSpartan-VariableFont_wght.ttf'),
  )
  fs.writeFileSync(path.join(publicDir, 'branding/logo-light.svg'), '<svg></svg>')
  fs.writeFileSync(path.join(publicDir, 'branding/logo-dark.svg'), '<svg></svg>')
  fs.writeFileSync(path.join(publicDir, 'branding/favicon.svg'), '<svg></svg>')
  fs.writeFileSync(path.join(publicDir, 'branding/social-preview-image.gif'), 'GIF89a')

  const baseConfig = yaml.load(fs.readFileSync(path.resolve('src/config.yaml'), 'utf8')) as Record<
    string,
    unknown
  >
  fs.writeFileSync(configPath, yaml.dump(baseConfig), 'utf8')

  return {
    root,
    configPath,
    publicDir,
    writeConfig(mutator) {
      const cloned = structuredClone(baseConfig)
      mutator(cloned)
      fs.writeFileSync(configPath, yaml.dump(cloned), 'utf8')
    },
  }
}

test('current repo config.yaml passes palo:check with 0 errors', async () => {
  const report = await checkPaloConfig({
    configPath: path.resolve('src/config.yaml'),
    publicDir: path.resolve('public'),
  })

  assert.equal(report.ok, true)
  assert.deepEqual(report.errors, [])
  assert.equal(report.font?.name, 'League Spartan')
  assert.equal(report.font?.isVariable, true)
  assert.ok(report.contrast.length >= 4)
})

test('reports error when font directory is missing', async (t) => {
  const fx = createFixtureWorkspace(t)
  fx.writeConfig((cfg) => {
    const branding = cfg.branding as Record<string, unknown>
    const font = branding.font as Record<string, unknown>
    font.path = '/fonts/NonExistent/'
  })

  const report = await checkPaloConfig({ configPath: fx.configPath, publicDir: fx.publicDir })
  assert.equal(report.ok, false)
  assert.ok(report.errors.some((e) => e.includes('No font files')))
})

test('reports error when static font directory lacks a configured weight file', async (t) => {
  const fx = createFixtureWorkspace(t)
  const staticDir = path.join(fx.publicDir, 'fonts/Static_Sans')
  fs.mkdirSync(staticDir, { recursive: true })
  fs.writeFileSync(path.join(staticDir, 'StaticSans-Regular.ttf'), 'dummy')

  fx.writeConfig((cfg) => {
    const branding = cfg.branding as Record<string, unknown>
    const font = branding.font as Record<string, unknown>
    font.name = 'Static Sans'
    font.path = '/fonts/Static_Sans/'
    font.weights = { body: 400, accent: 500, heading: 700 }
  })

  const report = await checkPaloConfig({ configPath: fx.configPath, publicDir: fx.publicDir })
  assert.equal(report.ok, false)
  assert.ok(report.errors.some((e) => e.includes('accent=500') && e.includes('heading=700')))
})

test('warns on high-chroma neutral and low-contrast primary link color', async (t) => {
  const fx = createFixtureWorkspace(t)
  fx.writeConfig((cfg) => {
    const branding = cfg.branding as Record<string, unknown>
    const colors = branding.colors as Record<string, string>
    colors.primary = '#ffee00'
    colors.neutral = '#ff0000'
  })

  const report = await checkPaloConfig({ configPath: fx.configPath, publicDir: fx.publicDir })
  assert.equal(report.ok, true)
  assert.ok(report.contrastWarnings.some((w) => w.includes('high OKLCH chroma')))
  assert.ok(report.contrastWarnings.some((w) => w.includes('Light mode --link-color')))

  const strictReport = await checkPaloConfig({
    configPath: fx.configPath,
    publicDir: fx.publicDir,
    strictContrast: true,
  })
  assert.equal(strictReport.ok, false)
})

test('reports missing image asset error and supports textLogo mode when logos are empty', async (t) => {
  const fx = createFixtureWorkspace(t)
  fx.writeConfig((cfg) => {
    const branding = cfg.branding as Record<string, unknown>
    branding.logoLight = '/branding/missing.svg'
  })

  const missingReport = await checkPaloConfig({
    configPath: fx.configPath,
    publicDir: fx.publicDir,
  })
  assert.equal(missingReport.ok, false)
  assert.ok(missingReport.errors.some((e) => e.includes('branding.logoLight')))

  fx.writeConfig((cfg) => {
    const branding = cfg.branding as Record<string, unknown>
    branding.logoLight = ''
    branding.logoDark = ''
    branding.textLogo = 'My**Studio**'
  })

  const textLogoReport = await checkPaloConfig({
    configPath: fx.configPath,
    publicDir: fx.publicDir,
  })
  assert.equal(textLogoReport.ok, true)
  assert.ok(textLogoReport.info.some((line) => line.includes('textLogo')))
})

test('OKLCH round-trip and WCAG contrast helper sanity check', () => {
  const blue = { r: 0, g: 85, b: 204 }
  const oklch = srgbToOklch(blue)
  const back = oklchToSrgb(oklch.l, oklch.c, oklch.h)
  assert.ok(Math.abs(back.r - blue.r) <= 2)
  assert.ok(Math.abs(back.g - blue.g) <= 2)
  assert.ok(Math.abs(back.b - blue.b) <= 2)

  assert.equal(
    Number(wcagContrastRatio({ r: 0, g: 0, b: 0 }, { r: 255, g: 255, b: 255 }).toFixed(1)),
    21.0,
  )
})
