import { describe, expect, test } from 'bun:test'
import vm from 'node:vm'

import * as distScript from '../dist/script.js'
import * as srcScript from '../src/script.ts'

type ScriptModule = typeof srcScript

const implementations: Array<{ label: string; mod: ScriptModule }> = [
  { label: 'src/script.ts', mod: srcScript },
  { label: 'dist/script.js', mod: distScript },
]

function createMockElement() {
  const classes = new Set<string>()
  const attributes = new Map<string, string>()
  const style: Record<string, string> = { colorScheme: '' }

  const element = {
    classList: {
      add: (...tokens: string[]) => {
        for (const token of tokens) {
          if (token) classes.add(token)
        }
      },
      remove: (...tokens: string[]) => {
        for (const token of tokens) {
          classes.delete(token)
        }
      },
      contains: (token: string) => classes.has(token),
    },
    setAttribute: (name: string, value: string) => {
      attributes.set(name, value)
    },
    removeAttribute: (name: string) => {
      attributes.delete(name)
    },
    getAttribute: (name: string) => attributes.get(name) ?? null,
    style,
  }

  return {
    element: element as unknown as HTMLElement,
    classes,
    attributes,
    style,
  }
}

function runThemeScript(
  code: string,
  options: {
    stored?: string | null
    storageThrows?: boolean
    prefersDark?: boolean
    initialClasses?: string[]
    initialAttributes?: Record<string, string>
    initialColorScheme?: string
  } = {},
) {
  const mock = createMockElement()
  for (const cls of options.initialClasses ?? []) {
    mock.classes.add(cls)
  }
  for (const [k, v] of Object.entries(options.initialAttributes ?? {})) {
    mock.attributes.set(k, v)
  }
  if (options.initialColorScheme !== undefined) {
    mock.style.colorScheme = options.initialColorScheme
  }

  const sandbox = {
    document: { documentElement: mock.element },
    localStorage: {
      getItem: () => {
        if (options.storageThrows) throw new Error('SecurityError: storage disabled')
        return options.stored ?? null
      },
    },
    window: {
      matchMedia: (query: string) => ({
        media: query,
        matches: options.prefersDark ?? false,
      }),
    },
  }

  vm.runInNewContext(code, sandbox)
  return mock
}

for (const { label, mod } of implementations) {
  describe(`${label} — resolveThemeConfig`, () => {
    test('uses expected default values when enableSystem is omitted (true)', () => {
      expect(mod.resolveThemeConfig()).toEqual({
        attribute: ['data-theme'],
        storageKey: 'theme',
        defaultTheme: 'system',
        forcedTheme: undefined,
        themes: ['light', 'dark'],
        value: null,
        enableSystem: true,
        enableColorScheme: true,
      })
    })

    test('defaults defaultTheme to "light" when enableSystem is false', () => {
      const cfg = mod.resolveThemeConfig({ enableSystem: false })
      expect(cfg.enableSystem).toBe(false)
      expect(cfg.defaultTheme).toBe('light')
    })

    test('respects explicit defaultTheme even when enableSystem is false', () => {
      const cfg = mod.resolveThemeConfig({ enableSystem: false, defaultTheme: 'sepia' })
      expect(cfg.enableSystem).toBe(false)
      expect(cfg.defaultTheme).toBe('sepia')
    })

    test('respects custom attribute (string and array), themes, value, storageKey, forcedTheme, enableColorScheme', () => {
      const single = mod.resolveThemeConfig({
        attribute: 'class',
        storageKey: 'app-theme',
        defaultTheme: 'dark',
        forcedTheme: 'high-contrast',
        themes: ['light', 'dark', 'high-contrast'],
        value: { light: 'theme-light', dark: 'theme-dark' },
        enableColorScheme: false,
      })
      expect(single).toEqual({
        attribute: ['class'],
        storageKey: 'app-theme',
        defaultTheme: 'dark',
        forcedTheme: 'high-contrast',
        themes: ['light', 'dark', 'high-contrast'],
        value: { light: 'theme-light', dark: 'theme-dark' },
        enableSystem: true,
        enableColorScheme: false,
      })

      const multi = mod.resolveThemeConfig({ attribute: ['class', 'data-mode'] })
      expect(multi.attribute).toEqual(['class', 'data-mode'])
    })
  })

  describe(`${label} — applyTheme`, () => {
    test('handles attribute="class": adds/removes classes cleanly and preserves unrelated classes', () => {
      const mock = createMockElement()
      mock.classes.add('app-root')

      const cfg = mod.resolveThemeConfig({
        attribute: 'class',
        themes: ['light', 'dark', 'sepia'],
      })

      mod.applyTheme(cfg, 'dark', mock.element)
      expect([...mock.classes].toSorted()).toEqual(['app-root', 'dark'])

      mod.applyTheme(cfg, 'light', mock.element)
      expect([...mock.classes].toSorted()).toEqual(['app-root', 'light'])
    })

    test('handles multi-class space-separated values and empty-string value mapping for class attribute', () => {
      const mock = createMockElement()
      mock.classes.add('keep-me')

      const cfg = mod.resolveThemeConfig({
        attribute: 'class',
        themes: ['light', 'dark', 'midnight'],
        value: {
          light: '',
          dark: 'dark   theme-dark',
          midnight: 'dark theme-midnight',
        },
      })

      mod.applyTheme(cfg, 'dark', mock.element)
      expect([...mock.classes].toSorted()).toEqual(['dark', 'keep-me', 'theme-dark'])

      mod.applyTheme(cfg, 'midnight', mock.element)
      expect([...mock.classes].toSorted()).toEqual(['dark', 'keep-me', 'theme-midnight'])

      mod.applyTheme(cfg, 'light', mock.element)
      expect([...mock.classes].toSorted()).toEqual(['keep-me'])
    })

    test('handles attribute="data-theme": sets attribute and removes it when value maps theme to ""', () => {
      const mock = createMockElement()
      const cfg = mod.resolveThemeConfig({
        attribute: 'data-theme',
        themes: ['light', 'dark'],
        value: { light: '', dark: 'night' },
      })

      mod.applyTheme(cfg, 'dark', mock.element)
      expect(mock.attributes.get('data-theme')).toBe('night')

      mod.applyTheme(cfg, 'light', mock.element)
      expect(mock.attributes.has('data-theme')).toBe(false)
    })

    test('handles array of attributes simultaneously', () => {
      const mock = createMockElement()
      const cfg = mod.resolveThemeConfig({
        attribute: ['class', 'data-theme', 'data-mode'],
        themes: ['light', 'dark'],
        value: { light: 'day-cls', dark: 'night-cls' },
      })

      mod.applyTheme(cfg, 'dark', mock.element)
      expect([...mock.classes]).toEqual(['night-cls'])
      expect(mock.attributes.get('data-theme')).toBe('night-cls')
      expect(mock.attributes.get('data-mode')).toBe('night-cls')

      mod.applyTheme(cfg, 'light', mock.element)
      expect([...mock.classes]).toEqual(['day-cls'])
      expect(mock.attributes.get('data-theme')).toBe('day-cls')
      expect(mock.attributes.get('data-mode')).toBe('day-cls')
    })

    test('ignores Object.prototype keys in value mapping', () => {
      const mock = createMockElement()
      const cfg = mod.resolveThemeConfig({
        attribute: ['class', 'data-theme'],
        themes: ['light', 'dark', 'toString', 'constructor', '__proto__'],
        value: { light: 'l', dark: 'd' },
      })

      for (const key of ['toString', 'constructor', '__proto__']) {
        mod.applyTheme(cfg, key, mock.element)
        expect(mock.attributes.get('data-theme')).toBe(key)
        expect(mock.classes.has(key)).toBe(true)
      }
    })

    test('sets colorScheme for light/dark and clears it for custom themes or enableColorScheme=false', () => {
      const mock = createMockElement()
      const enabled = mod.resolveThemeConfig({
        attribute: 'data-theme',
        themes: ['light', 'dark', 'sepia'],
        enableColorScheme: true,
      })

      mod.applyTheme(enabled, 'dark', mock.element)
      expect(mock.style.colorScheme).toBe('dark')

      mod.applyTheme(enabled, 'light', mock.element)
      expect(mock.style.colorScheme).toBe('light')

      mod.applyTheme(enabled, 'sepia', mock.element)
      expect(mock.style.colorScheme).toBe('')

      const disabled = mod.resolveThemeConfig({
        attribute: 'data-theme',
        enableColorScheme: false,
      })
      mock.style.colorScheme = 'dark'
      mod.applyTheme(disabled, 'dark', mock.element)
      expect(mock.style.colorScheme).toBe('')
    })
  })

  describe(`${label} — themeScript`, () => {
    test('serialized applyTheme has no external helper dependencies and executes in isolated vm', () => {
      const source = mod.applyTheme.toString()
      expect(source).not.toMatch(/__assign|__spread|__values|__read|_extends|_typeof|export\s/)
      expect(source).not.toMatch(/\bresolveThemeConfig\b|\bthemeScript\b|\bMEDIA\b/)

      // Execute ONLY the serialized applyTheme function in a completely empty sandbox.
      const standalone = vm.runInNewContext(`(${source})`, {})
      expect(typeof standalone).toBe('function')

      const mock = createMockElement()
      standalone(mod.resolveThemeConfig({ attribute: 'data-theme' }), 'dark', mock.element)
      expect(mock.attributes.get('data-theme')).toBe('dark')
      expect(mock.style.colorScheme).toBe('dark')
    })

    test('escapes </script>, <!--, U+2028, and U+2029 so script tags cannot break out', () => {
      const payload = '</script><script>alert(1)</script><!--\u2028\u2029'
      const script = mod.themeScript({
        storageKey: payload,
        defaultTheme: payload,
        themes: [payload],
        value: { [payload]: 'safe-val' },
      })

      expect(script.toLowerCase()).not.toContain('</script')
      expect(script).not.toContain('<!--')
      expect(script).not.toContain('\u2028')
      expect(script).not.toContain('\u2029')
      expect(script).toContain('\\u003c/script>')
      expect(script).toContain('\\u003c!--')
      expect(script).toContain('\\u2028')
      expect(script).toContain('\\u2029')

      // Still valid executable JS that faithfully preserves the original values at runtime.
      const mock = runThemeScript(script)
      expect(mock.attributes.get('data-theme')).toBe('safe-val')
    })

    test('applies forcedTheme over stored theme and system preference', () => {
      const script = mod.themeScript({ forcedTheme: 'dark' })
      const mock = runThemeScript(script, { stored: 'light', prefersDark: false })
      expect(mock.attributes.get('data-theme')).toBe('dark')
      expect(mock.style.colorScheme).toBe('dark')
    })

    test('applies stored theme over defaultTheme and system preference', () => {
      const script = mod.themeScript({ defaultTheme: 'system', storageKey: 'my-theme' })
      const mock = runThemeScript(script, { stored: 'sepia', prefersDark: true })
      expect(mock.attributes.get('data-theme')).toBe('sepia')
      expect(mock.style.colorScheme).toBe('')
    })

    test('resolves system theme using matchMedia for both dark and light preferences', () => {
      const script = mod.themeScript()

      const dark = runThemeScript(script, { prefersDark: true })
      expect(dark.attributes.get('data-theme')).toBe('dark')
      expect(dark.style.colorScheme).toBe('dark')

      const light = runThemeScript(script, { prefersDark: false })
      expect(light.attributes.get('data-theme')).toBe('light')
      expect(light.style.colorScheme).toBe('light')
    })

    test('uses light default without flash when enableSystem is false even if OS prefers dark', () => {
      const script = mod.themeScript({ enableSystem: false })
      expect(script).not.toContain('matchMedia')
      const mock = runThemeScript(script, { prefersDark: true })
      expect(mock.attributes.get('data-theme')).toBe('light')
      expect(mock.style.colorScheme).toBe('light')

      // Stored literal "system" stays literal when enableSystem is false.
      const literal = runThemeScript(script, { stored: 'system', prefersDark: true })
      expect(literal.attributes.get('data-theme')).toBe('system')
      expect(literal.style.colorScheme).toBe('')
    })

    test('resolves stored "system" via matchMedia even when defaultTheme is non-system', () => {
      const script = mod.themeScript({ defaultTheme: 'dark', enableSystem: true })
      const mock = runThemeScript(script, { stored: 'system', prefersDark: true })
      expect(mock.attributes.get('data-theme')).toBe('dark')
      expect(mock.style.colorScheme).toBe('dark')

      const fallback = runThemeScript(script, { stored: null, prefersDark: false })
      expect(fallback.attributes.get('data-theme')).toBe('dark')
    })

    test('omits localStorage and matchMedia when forcedTheme is set', () => {
      const script = mod.themeScript({ forcedTheme: 'dark' })
      expect(script).not.toContain('localStorage')
      expect(script).not.toContain('matchMedia')
    })

    if (label === 'dist/script.js') {
      test('default themeScript() output stays compact (< 900 B raw)', () => {
        const script = mod.themeScript()
        expect(Buffer.byteLength(script, 'utf8')).toBeLessThan(900)
      })
    }

    test('falls back to defaultTheme when localStorage.getItem throws', () => {
      const script = mod.themeScript({ defaultTheme: 'dark' })
      const mock = runThemeScript(script, { storageThrows: true, prefersDark: false })
      expect(mock.attributes.get('data-theme')).toBe('dark')
      expect(mock.style.colorScheme).toBe('dark')
    })
  })
}
