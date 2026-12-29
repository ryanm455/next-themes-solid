/**
 * The serializable core.
 *
 * The pre-paint script and the running provider must apply a theme *identically* —
 * any disagreement between them is, by construction, a flash. So there is exactly
 * one implementation ({@link applyTheme}), used directly at runtime and serialized
 * into the inline script via `toString()`.
 *
 * That serialization is why {@link applyTheme} must stay **self-contained**: no
 * imports, no module-scope references, and none of the syntax bundlers desugar
 * into injected helpers (spread in calls, `for...of`, `async`). It reads its whole
 * world from the `config` argument. Keep it that way — a reference to anything
 * outside its own body compiles fine and breaks only in the browser, silently, as
 * the flash this package exists to prevent.
 */

export type ThemeAttribute = 'class' | `data-${string}`

/** Fully-resolved settings. Serialized into the script as a JSON payload. */
export type ThemeConfig = {
  attribute: ThemeAttribute[]
  storageKey: string
  defaultTheme: string
  forcedTheme?: string
  themes: string[]
  value: Record<string, string> | null
  enableSystem: boolean
  enableColorScheme: boolean
}

export type ThemeScriptOptions = Partial<Omit<ThemeConfig, 'attribute'>> & {
  attribute?: ThemeAttribute | ThemeAttribute[]
}

export const MEDIA = '(prefers-color-scheme: dark)'

/**
 * Put an already-resolved mode on the element. `mode` is concrete — `"system"`
 * has been resolved to `"light"`/`"dark"` by the caller, which is the only step
 * the script and the provider do differently (`matchMedia` vs. a signal).
 *
 * Self-contained by contract — see the module header before editing.
 */
export function applyTheme(config: ThemeConfig, mode: string, element: HTMLElement): void {
  const map = config.value
  const hasOwn = ({}).hasOwnProperty
  const val = (key: string) => (map && hasOwn.call(map, key) ? (map[key] ?? '') : key)
  const name = val(mode)
  const toggle = (cls: string, add: boolean) =>
    cls.split(/\s+/).forEach((part) => part && element.classList[add ? 'add' : 'remove'](part))

  config.attribute.forEach((attr) => {
    if (!attr) return
    if (attr === 'class') {
      config.themes.forEach((t) => t && toggle(val(t), false))
      toggle(name, true)
    } else if (name) {
      element.setAttribute(attr, name)
    } else {
      element.removeAttribute(attr)
    }
  })

  element.style.colorScheme =
    config.enableColorScheme !== false && (mode === 'light' || mode === 'dark') ? mode : ''
}

/** Fill in every default and normalize `attribute` to an array. */
export function resolveThemeConfig(options: ThemeScriptOptions = {}): ThemeConfig {
  const enableSystem = options.enableSystem !== false
  return {
    attribute:
      options.attribute === undefined
        ? ['data-theme']
        : Array.isArray(options.attribute)
          ? options.attribute
          : [options.attribute],
    storageKey: options.storageKey ?? 'theme',
    defaultTheme: options.defaultTheme ?? (enableSystem ? 'system' : 'light'),
    forcedTheme: options.forcedTheme,
    themes: options.themes ?? ['light', 'dark'],
    value: options.value ?? null,
    enableSystem,
    enableColorScheme: options.enableColorScheme !== false,
  }
}

/** Escape characters that can break out of an inline `<script>` or JS string. */
function escapeScriptJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
}

/**
 * The pre-paint script: reads the stored preference and applies it before the
 * browser paints. Place it in `<head>` — that is the only position that
 * reliably beats first paint (see `<ThemeProvider injectScript={false}>`).
 *
 * Only the fields `applyTheme` reads are serialized, and non-default options
 * are included only when needed so the inline payload stays minimal.
 */
export function themeScript(options: ThemeScriptOptions = {}): string {
  const config = resolveThemeConfig(options)
  const payload: Partial<ThemeConfig> = {
    attribute: config.attribute,
    themes: config.themes,
  }
  if (config.value) payload.value = config.value
  if (!config.enableColorScheme) payload.enableColorScheme = false

  const mq = `window.matchMedia(${escapeScriptJson(MEDIA)}).matches?"dark":"light"`
  const resolveMode = config.forcedTheme
    ? `var m=${escapeScriptJson(config.forcedTheme)};`
    : `var m;try{m=localStorage.getItem(${escapeScriptJson(config.storageKey)})}catch(e){}` +
      (config.enableSystem && config.defaultTheme === 'system'
        ? `if(!m||m==="system")m=${mq};`
        : `m=m||${escapeScriptJson(config.defaultTheme)};` +
          (config.enableSystem ? `if(m==="system")m=${mq};` : ''))

  return `(function(){${resolveMode}(${applyTheme.toString()})(${escapeScriptJson(payload)},m,document.documentElement)})()`
}
