import { describe, expect, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { createComponent, renderToString } from '@solidjs/web'

import * as serverEntry from '../dist/server.js'

const rootDir = path.resolve(import.meta.dir, '..')

describe('SSR rendering (dist/server.js)', () => {
  test('renders ThemeProvider without window or localStorage (noopStorage works)', () => {
    const prevWindow = (globalThis as Record<string, unknown>).window
    const prevStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')

    // Ensure localStorage throws if anything tries to access it during SSR.
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      get() {
        throw new Error('localStorage must not be accessed during SSR')
      },
    })
    delete (globalThis as Record<string, unknown>).window

    try {
      const html = renderToString(() =>
        createComponent(serverEntry.ThemeProvider, {
          children: 'hello-ssr',
        }),
      )
      expect(html).toContain('<script')
      expect(html).toContain('</script>')
      expect(html).toContain('hello-ssr')
    } finally {
      if (prevWindow !== undefined) {
        (globalThis as Record<string, unknown>).window = prevWindow
      }
      if (prevStorage) {
        Object.defineProperty(globalThis, 'localStorage', prevStorage)
      } else {
        delete (globalThis as Record<string, unknown>).localStorage
      }
    }
  })

  test('injects inline script with nonce when provided and omits it when injectScript={false}', () => {
    const withNonce = renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        nonce: 'test-nonce-123',
        children: 'content',
      }),
    )
    expect(withNonce).toContain('nonce="test-nonce-123"')
    expect(withNonce).toContain('<script')
    expect(withNonce).toContain('applyTheme')

    const withoutScript = renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        injectScript: false,
        children: 'content-only',
      }),
    )
    expect(withoutScript).not.toContain('<script')
    expect(withoutScript).toContain('content-only')
  })

  test('injected SSR script escapes </script> in config options', () => {
    const html = renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        forcedTheme: '</script><script>alert(1)</script>',
        children: 'safe',
      }),
    )
    const scriptMatches = html.match(/<\/script>/gi) ?? []
    expect(scriptMatches.length).toBe(1)
    expect(html).toContain('\\u003c/script>')
  })

  test('useTheme returns expected values, deduplicates "system", and matches enableSystem=false', () => {
    let captured: serverEntry.ThemeContextValue | undefined

    function Consumer() {
      captured = serverEntry.useTheme()
      return 'ok'
    }

    renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        themes: ['light', 'dark', 'system', 'sepia'],
        forcedTheme: 'dark',
        get children() {
          return createComponent(Consumer, {})
        },
      }),
    )

    expect(captured).toBeDefined()
    expect(captured!.theme()).toBe('system')
    expect(captured!.resolvedTheme()).toBe('light')
    expect(captured!.systemTheme()).toBe('light')
    expect(captured!.forcedTheme).toBe('dark')
    expect(captured!.themes).toEqual(['light', 'dark', 'system', 'sepia'])
    expect(captured!.themes.filter((t) => t === 'system').length).toBe(1)
    expect(typeof captured!.setTheme).toBe('function')

    let noSystemCaptured: serverEntry.ThemeContextValue | undefined
    function NoSystemConsumer() {
      noSystemCaptured = serverEntry.useTheme()
      return 'ok'
    }

    renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        enableSystem: false,
        themes: ['light', 'dark'],
        get children() {
          return createComponent(NoSystemConsumer, {})
        },
      }),
    )

    expect(noSystemCaptured).toBeDefined()
    expect(noSystemCaptured!.theme()).toBe('light')
    expect(noSystemCaptured!.resolvedTheme()).toBe('light')
    expect(noSystemCaptured!.themes).toEqual(['light', 'dark'])
  })

  test('useTheme appends "system" when enableSystem=true and themes omits it', () => {
    let captured: serverEntry.ThemeContextValue | undefined
    function Consumer() {
      captured = serverEntry.useTheme()
      return 'ok'
    }

    renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        themes: ['light', 'dark', 'sepia'],
        get children() {
          return createComponent(Consumer, {})
        },
      }),
    )

    expect(captured!.themes).toEqual(['light', 'dark', 'sepia', 'system'])
  })

  test('nested ThemeProvider passes through without duplicating script or overriding outer context', () => {
    let innerCtx: serverEntry.ThemeContextValue | undefined
    function Consumer() {
      innerCtx = serverEntry.useTheme()
      return 'nested'
    }

    const html = renderToString(() =>
      createComponent(serverEntry.ThemeProvider, {
        defaultTheme: 'dark',
        get children() {
          return createComponent(serverEntry.ThemeProvider, {
            defaultTheme: 'light',
            get children() {
              return createComponent(Consumer, {})
            },
          })
        },
      }),
    )

    expect(html.match(/<script\b/g)?.length ?? 0).toBe(1)
    expect(innerCtx!.theme()).toBe('dark')
  })

  test('useTheme throws a helpful error outside ThemeProvider', () => {
    expect(() => {
      renderToString(() => {
        serverEntry.useTheme()
        return 'never'
      })
    }).toThrow('useTheme must be used within a <ThemeProvider>')
  })
})

describe('package exports and dist artifacts', () => {
  test('package has zero runtime dependencies and all exports exist in files[]', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>
      files: string[]
      exports: Record<string, string | Record<string, string>>
    }

    expect(Object.keys(pkg.dependencies ?? {})).toEqual([])
    expect(pkg.files).toContain('dist')
    expect(pkg.files).not.toContain('tests')

    for (const [, target] of Object.entries(pkg.exports)) {
      const paths = typeof target === 'string' ? [target] : Object.values(target)
      for (const relPath of paths) {
        expect(fs.existsSync(path.join(rootDir, relPath))).toBe(true)
      }
    }
  })

  test('dist/client.js, dist/server.js, and dist/index.jsx have valid imports and expected exports', () => {
    const client = fs.readFileSync(path.join(rootDir, 'dist/client.js'), 'utf8')
    const server = fs.readFileSync(path.join(rootDir, 'dist/server.js'), 'utf8')
    const jsx = fs.readFileSync(path.join(rootDir, 'dist/index.jsx'), 'utf8')

    // All three must use explicit .js extension for Node ESM compatibility.
    for (const content of [client, server, jsx]) {
      expect(content).toMatch(/from ['"]\.\/script\.js['"]/)
      expect(content).toMatch(/export\s*\{\s*themeScript\s*,?\s*\}\s*from\s*['"]\.\/script\.js['"]/)
      expect(content).toMatch(/export\s+(?:const|let)\s+useTheme\b/)
      expect(content).toMatch(/export\s+function\s+ThemeProvider\b/)
    }

    // dist/index.jsx must preserve JSX for the "solid" export condition.
    expect(jsx).toContain('<ThemeContext value={value}>')
    expect(jsx).toContain('<script ')

    // dist/client.js, dist/server.js, and dist/script.js must all pass Node syntax checks.
    for (const file of ['dist/client.js', 'dist/server.js', 'dist/script.js']) {
      expect(() =>
        execFileSync('node', ['--check', path.join(rootDir, file)], { stdio: 'pipe' }),
      ).not.toThrow()
    }
    expect(client).toContain('template as _$template')
    expect(client).toContain('_$setProperty(_el$, "innerHTML", t)')
    expect(server).toContain('ssr as _$ssr')
    expect(server).not.toContain('document.querySelector')
  })

  test('dist/*.d.ts declare the full public API surface', () => {
    const indexDts = fs.readFileSync(path.join(rootDir, 'dist/index.d.ts'), 'utf8')
    const scriptDts = fs.readFileSync(path.join(rootDir, 'dist/script.d.ts'), 'utf8')

    for (const sym of [
      'export type Theme =',
      'export type ThemeProviderProps =',
      'export type ThemeContextValue =',
      'export declare const useTheme:',
      'export declare function ThemeProvider(',
      'themeScript',
      'ThemeAttribute',
      'ThemeConfig',
      'ThemeScriptOptions',
    ]) {
      expect(indexDts).toContain(sym)
    }

    for (const sym of [
      'export type ThemeAttribute =',
      'export type ThemeConfig =',
      'export type ThemeScriptOptions =',
      'export declare const MEDIA',
      'export declare function applyTheme(',
      'export declare function resolveThemeConfig(',
      'export declare function themeScript(',
    ]) {
      expect(scriptDts).toContain(sym)
    }
  })

  test('node self-reference import works for next-themes-solid and next-themes-solid/script', async () => {
    const main = await import('next-themes-solid')
    const script = await import('next-themes-solid/script')

    expect(typeof main.ThemeProvider).toBe('function')
    expect(typeof main.useTheme).toBe('function')
    expect(typeof main.themeScript).toBe('function')
    expect(typeof script.themeScript).toBe('function')
    expect(typeof script.applyTheme).toBe('function')
    expect(typeof script.resolveThemeConfig).toBe('function')
    expect(script.MEDIA).toBe('(prefers-color-scheme: dark)')
  })
})
