import {
  createContext,
  createEffect,
  createMemo,
  createSignal,
  onCleanup,
  Show,
  untrack,
  useContext,
  type Accessor,
} from 'solid-js'
import { isServer, type JSX } from '@solidjs/web'

import {
  applyTheme,
  MEDIA,
  resolveThemeConfig,
  themeScript,
  type ThemeAttribute,
  type ThemeConfig,
} from './script.js'

export {
  themeScript,
  type ThemeAttribute,
  type ThemeConfig,
  type ThemeScriptOptions,
} from './script.js'

/**
 * No-flash, system-aware theming for Solid 2 and TanStack Start.
 *
 * Feature-complete against the next-themes contract with zero runtime
 * dependencies, built solid-first:
 *
 * - **One applier, two callers.** The provider and the pre-paint script share
 *   a single `applyTheme` implementation (see `./script`), so they cannot
 *   disagree about what a theme means — a disagreement is exactly a flash.
 * - **Persistence & cross-tab sync** via a small SSR-safe `localStorage` signal
 *   with an identity codec (`dark`, not `"dark"`) and `storage` event listener,
 *   wrapped in `try/catch` so restricted storage never throws.
 * - **Live system tracking** via `matchMedia(MEDIA)` with a `change` listener
 *   cleaned up on dispose: OS switches update `system` followers instantly.
 * - **Zero unnecessary effects**: DOM application is a `createEffect`
 *   (external system sync) while all derived values are `createMemo`.
 *
 * **Placement matters.** For no flash the script must run before first paint,
 * which means `<head>` — ahead of where a provider in `<body>` can put it.
 * The convenience default (`injectScript`) renders it inline where the
 * provider sits; prefer the explicit form:
 *
 * ```tsx
 * <head><script innerHTML={themeScript(options)} /></head>
 * <body><ThemeProvider {...options} injectScript={false}>…</ThemeProvider></body>
 * ```
 */

export type Theme = string

export type ThemeProviderProps = {
  children: JSX.Element
  /** Available theme names. Default `['light', 'dark']` (+ `'system'`). */
  themes?: Theme[]
  /** Lock the page to this theme regardless of preference. */
  forcedTheme?: Theme
  /** Follow `prefers-color-scheme` when the preference is `"system"`. Default true. */
  enableSystem?: boolean
  /** Suppress CSS transitions during a switch. Default false. */
  disableTransitionOnChange?: boolean
  /** Mirror the resolved mode into `<html style="color-scheme">`. Default true. */
  enableColorScheme?: boolean
  /** localStorage key. Default `"theme"`. */
  storageKey?: string
  /** Default when nothing is stored. `"system"` when enableSystem, else `"light"`. */
  defaultTheme?: Theme
  /**
   * Where the mode lands: `"class"`, any `data-*` attribute (default
   * `"data-theme"`), or several at once.
   */
  attribute?: ThemeAttribute | ThemeAttribute[]
  /** Remap theme names to attribute/class values. */
  value?: Record<string, string>
  /** CSP nonce for the injected pre-paint script. */
  nonce?: string
  /** Render the pre-paint script yourself, in `<head>`. Default true. */
  injectScript?: boolean
}

export type ThemeContextValue = {
  themes: Theme[]
  forcedTheme: Theme | undefined
  theme: Accessor<Theme>
  resolvedTheme: Accessor<Theme>
  systemTheme: Accessor<'light' | 'dark'>
  /** Accepts a theme name or an updater, like the next-themes setter. */
  setTheme: (theme: Theme | ((prev: Theme) => Theme)) => void
}

const noThemeContext = Symbol('no-theme-context')
const ThemeContext = createContext<ThemeContextValue | typeof noThemeContext>(noThemeContext)

export const useTheme = (): ThemeContextValue => {
  const ctx = useContext(ThemeContext)
  if (ctx === noThemeContext) throw new Error('useTheme must be used within a <ThemeProvider>')
  return ctx
}

/** Suppress CSS transitions for a single paint cycle. */
function suppressTransitionsOnce(nonce?: string) {
  const style = document.createElement('style')
  if (nonce) style.nonce = nonce
  style.textContent = '*,*::before,*::after{transition:none!important}'
  document.head.appendChild(style)
  // Force a style recalculation so the rule takes before the DOM change.
  if (document.body) void window.getComputedStyle(document.body).transition
  setTimeout(() => style.remove(), 1)
}

/** Read a stored theme safely (Safari private mode, disabled storage, quota errors). */
function readStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

/** SSR-safe localStorage signal using an identity codec and cross-tab sync. */
function createPersistedTheme(
  storageKey: string,
  defaultTheme: Theme,
): [Accessor<Theme>, (update: Theme | ((prev: Theme) => Theme)) => void] {
  const [theme, setRaw] = createSignal<Theme>(
    isServer ? defaultTheme : readStorage(storageKey) || defaultTheme,
  )

  if (!isServer) {
    const onStorage = (e: StorageEvent) => {
      if (e.key === storageKey || e.key === null) {
        setRaw(e.newValue || defaultTheme)
      }
    }
    window.addEventListener('storage', onStorage)
    onCleanup(() => window.removeEventListener('storage', onStorage))
  }

  const setTheme = (update: Theme | ((prev: Theme) => Theme)) => {
    // Untrack so functional updaters reading `prev` never subscribe the caller.
    const next = untrack(() => setRaw(update))
    if (!isServer) {
      try {
        if (next) localStorage.setItem(storageKey, next)
        else localStorage.removeItem(storageKey)
      } catch {}
    }
  }

  return [theme, setTheme]
}

/** Reactive `prefers-color-scheme: dark` query; always `false` on the server. */
function createPrefersDark(): Accessor<boolean> {
  const mql =
    !isServer && typeof window.matchMedia === 'function' ? window.matchMedia(MEDIA) : undefined
  const [matches, setMatches] = createSignal(mql ? mql.matches : false)
  if (mql) {
    const onChange = (e: MediaQueryListEvent) => setMatches(e.matches)
    mql.addEventListener?.('change', onChange)
    onCleanup(() => mql.removeEventListener?.('change', onChange))
  }
  return matches
}

/** Passthrough when nested — only the outermost provider owns the DOM. */
export function ThemeProvider(props: ThemeProviderProps) {
  if (useContext(ThemeContext) !== noThemeContext) return props.children as JSX.Element
  return <ThemeImplementation {...props} />
}

function ThemeImplementation(props: ThemeProviderProps) {
  const config = createMemo<ThemeConfig>(() => resolveThemeConfig(props))

  // The storage binding is fixed at creation — read once, outside tracking.
  const { storageKey, defaultTheme } = untrack(config)
  const [preference, setPreference] = createPersistedTheme(storageKey, defaultTheme)

  const prefersDark = createPrefersDark()
  const systemTheme = createMemo<'light' | 'dark'>(() => (prefersDark() ? 'dark' : 'light'))

  /** Resolve `"system"` to the concrete mode it currently means. */
  const resolve = (theme: Theme): Theme =>
    config().enableSystem && theme === 'system' ? systemTheme() : theme

  const resolvedTheme = createMemo(() => resolve(preference()))

  // DOM application is an effect — it syncs with an external system (the DOM).
  // Transitions are suppressed only on an actual change, never on the initial
  // adoption (which has nothing to cross-fade from).
  // Created on the server too (its effects never run there): Solid 2 hydration ids count every
  // computation, so a client-only effect shifts every id under the provider and breaks hydration.
  {
    let prev: Theme | undefined
    createEffect(
      () => ({
        mode: resolve(props.forcedTheme ?? preference()),
        cfg: config(),
        quiet: props.disableTransitionOnChange,
        nonce: props.nonce,
      }),
      ({ mode, cfg, quiet, nonce }) => {
        if (quiet && prev !== undefined && prev !== mode) {
          suppressTransitionsOnce(nonce)
        }
        prev = mode
        applyTheme(cfg, mode, document.documentElement)
      },
    )
  }

  // Getters, not snapshots — these track their props reactively.
  const value: ThemeContextValue = {
    get themes() {
      const { themes, enableSystem } = config()
      return enableSystem && !themes.includes('system') ? [...themes, 'system'] : themes
    },
    get forcedTheme() { return props.forcedTheme },
    theme: preference,
    resolvedTheme,
    systemTheme,
    setTheme: setPreference,
  }

  return (
    <ThemeContext value={value}>
      <Show when={props.injectScript !== false}>
        <script nonce={props.nonce} innerHTML={untrack(() => themeScript(config()))} />
      </Show>
      {props.children}
    </ThemeContext>
  )
}
