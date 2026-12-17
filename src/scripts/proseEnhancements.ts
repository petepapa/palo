import type MermaidApi from 'mermaid'

let mermaidModulePromise: Promise<typeof MermaidApi> | null = null
let themeObserver: MutationObserver | null = null

const loadMermaid = async (): Promise<typeof MermaidApi> => {
  if (!mermaidModulePromise) {
    mermaidModulePromise = import('mermaid').then((mod) => mod.default)
  }
  return mermaidModulePromise
}

const disconnectMermaidThemeWatcher = () => {
  themeObserver?.disconnect()
  themeObserver = null
}

const renderMermaidWithTheme = async () => {
  const containers = document.querySelectorAll<HTMLElement>('.mermaid-container')
  if (containers.length === 0) return

  const DEBUG = document.documentElement.dataset.paloDebug === 'true'
  const mermaid = await loadMermaid()
  const isDark = document.documentElement.classList.contains('darkmode')

  try {
    const cs = getComputedStyle(document.documentElement)
    const fg = cs.getPropertyValue('--foreground-color')?.trim() || (isDark ? '#fff' : '#111')
    const bg = cs.getPropertyValue('--background-color')?.trim() || (isDark ? '#111' : '#fff')
    const primary =
      cs.getPropertyValue('--link-color')?.trim() || cs.getPropertyValue('--color-primary-400')?.trim() || '#4f46e5'
    const border = cs.getPropertyValue('--border-color')?.trim() || '#888'

    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'default',
      securityLevel: 'strict',
      themeVariables: {
        background: bg,
        textColor: fg,
        primaryColor: primary,
        lineColor: border,
      },
    })
  } catch {
    mermaid.initialize({
      startOnLoad: false,
      theme: isDark ? 'dark' : 'default',
      securityLevel: 'strict',
    })
  }

  containers.forEach((container) => {
    const rawCode = container.dataset.originalCode
    if (!rawCode) return

    container.innerHTML = ''

    const newDiv = document.createElement('div')
    newDiv.className = 'mermaid'
    newDiv.id = `mermaid-${Math.random().toString(36).slice(2, 11)}`
    newDiv.textContent = rawCode

    container.appendChild(newDiv)
  })

  try {
    await mermaid.run()
    if (DEBUG) console.log('[Mermaid] Re-render complete (theme:', isDark ? 'dark' : 'light', ')')
  } catch (err) {
    console.error('[Mermaid] Re-render failed:', err)
  }
}

const initMermaidThemeWatcher = () => {
  disconnectMermaidThemeWatcher()

  if (document.querySelectorAll('.mermaid-container').length === 0) return

  let pending = false
  themeObserver = new MutationObserver(() => {
    if (pending) return
    pending = true

    requestAnimationFrame(() => {
      pending = false
      void renderMermaidWithTheme()
    })
  })

  themeObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class'],
  })
}

const initProseEnhancements = async () => {
  const DEBUG = document.documentElement.dataset.paloDebug === 'true'

  // 1. Table responsive wrapping
  document.querySelectorAll('.prose table').forEach((table) => {
    if (table.parentElement?.classList.contains('table-wrapper')) return

    const wrapper = document.createElement('div')
    wrapper.className = 'table-wrapper overflow-x-auto my-6 max-w-full rounded-lg'

    table.parentNode?.insertBefore(wrapper, table)
    wrapper.appendChild(table)
  })

  // 2. On-demand client-side Mermaid rendering (only loads Mermaid bundle if blocks exist)
  const allMermaidBlocks: HTMLPreElement[] = []
  document.querySelectorAll<HTMLPreElement>('.prose pre').forEach((pre) => {
    if (pre.dataset.paloMermaidProcessed === 'true') return

    const code = pre.querySelector('code')
    if (!code) return

    const isMermaid =
      pre.dataset.language === 'mermaid' ||
      code.classList.contains('language-mermaid') ||
      code.classList.contains('lang-mermaid') ||
      /\blanguage-mermaid\b|\blang-mermaid\b/.test(pre.className)

    if (isMermaid) {
      if (DEBUG) console.log('Found Mermaid block:', pre)
      allMermaidBlocks.push(pre)
    }
  })

  if (allMermaidBlocks.length > 0) {
    try {
      if (DEBUG) console.log('Found', allMermaidBlocks.length, 'Mermaid block(s)')

      allMermaidBlocks.forEach((pre, i) => {
        const code = pre.querySelector('code')
        const content = code?.textContent || pre.textContent || ''

        const container = document.createElement('div')
        container.className = 'mermaid-container'
        container.dataset.originalCode = content.trim()

        const mermaidInner = document.createElement('div')
        mermaidInner.className = 'mermaid'
        mermaidInner.id = `mermaid-${Date.now()}-${i}`
        mermaidInner.textContent = content.trim()

        container.appendChild(mermaidInner)

        pre.dataset.paloMermaidProcessed = 'true'
        pre.replaceWith(container)
      })

      await renderMermaidWithTheme()
      if (DEBUG) console.log('Mermaid render complete')
    } catch (err) {
      console.error('Failed to load or render Mermaid:', err)
    }
  }

  initMermaidThemeWatcher()
}

export const setupProseEnhancements = () => {
  const win = window as Window & { __paloProseEnhancementsBound?: boolean }
  if (!win.__paloProseEnhancementsBound) {
    win.__paloProseEnhancementsBound = true
    document.addEventListener('astro:page-load', () => {
      void initProseEnhancements()
    })
    document.addEventListener('astro:after-swap', () => {
      void initProseEnhancements()
    })
    document.addEventListener('astro:before-swap', disconnectMermaidThemeWatcher)
  }

  if (document.readyState === 'loading') {
    document.addEventListener(
      'DOMContentLoaded',
      () => {
        void initProseEnhancements()
      },
      { once: true },
    )
  } else {
    void initProseEnhancements()
  }
}
