# next-themes-solid

Zero-flash SSR dark mode and multi-theme switching for **Solid 2** — zero runtime dependencies, ~440 B gz inline script, ~1.8 kB gz client bundle.

- **No flash on load** — pre-paint `<script>` applies the stored or OS theme before first paint (XSS-escaped)
- **Zero runtime dependencies** — no `@solid-primitives/*` or extra runtime packages
- **System-aware & synced** — tracks `prefers-color-scheme` live and syncs across browser tabs via `storage` events
- **One theme applier** — `themeScript()` and `<ThemeProvider>` share `applyTheme`, so SSR and hydration never disagree
- **Solid 2 native** — ships compiled ESM (`server.js`/`client.js`) plus `"solid"` JSX export condition; no bundler plugin hacks
- **Multi-theme ready** — `class`, `data-*`, multiple attributes, custom value maps, `forcedTheme`, and CSP `nonce`

---

## Install

```bash
npm install next-themes-solid
# or: bun add next-themes-solid | pnpm add next-themes-solid
```

Peers: `solid-js >= 2.0.0` and `@solidjs/web >= 2.0.0`.

## Quick Start

1. **Add `themeScript()` to `<head>`** (before stylesheets) and wrap your app in `<ThemeProvider injectScript={false}>` with the same options.

<details open>
<summary><strong>TanStack Start</strong> (<code>@tanstack/solid-router</code>)</summary>

```tsx
// src/routes/__root.tsx
import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/solid-router'
import { HydrationScript } from '@solidjs/web'
import { ThemeProvider } from 'next-themes-solid'
import { themeScript } from 'next-themes-solid/script'

export const Route = createRootRoute({ component: Root })

function Root() {
  return (
    <html lang="en">
      <head>
        <HydrationScript />
        {/* Before <HeadContent /> so it runs ahead of route stylesheets */}
        <script innerHTML={themeScript({ attribute: 'class', defaultTheme: 'system' })} />
        <HeadContent />
      </head>
      <body>
        <ThemeProvider attribute="class" defaultTheme="system" injectScript={false}>
          <Outlet />
        </ThemeProvider>
        <Scripts />
      </body>
    </html>
  )
}
```

</details>

<details>
<summary><strong>Solid 2 Start / SSR</strong> (<code>@solidjs/vite-plugin</code>)</summary>

```tsx
// src/Document.tsx
import { HydrationScript, type JSX } from '@solidjs/web'
import { themeScript } from 'next-themes-solid/script'

export default function Document(props: { children: JSX.Element }) {
  return (
    <html lang="en">
      <head>
        <HydrationScript />
        <script innerHTML={themeScript({ attribute: 'class', defaultTheme: 'system' })} />
      </head>
      <body>{props.children}</body>
    </html>
  )
}
```

Wrap your app root with `<ThemeProvider attribute="class" defaultTheme="system" injectScript={false}>`.

</details>

<details>
<summary><strong>Vite SPA</strong> (client-only)</summary>

```tsx
// src/main.tsx
import { render } from '@solidjs/web'
import { ThemeProvider } from 'next-themes-solid'
import App from './App'

render(
  () => (
    <ThemeProvider attribute="class" defaultTheme="system">
      <App />
    </ThemeProvider>
  ),
  document.getElementById('root')!,
)
```

</details>

2. **Toggle the theme** (hydration-safe with Solid 2's `onSettled`):

```tsx
import { createSignal, onSettled, Show } from 'solid-js'
import { useTheme } from 'next-themes-solid'

export function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = createSignal(false)

  onSettled(() => setMounted(true))

  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark')}
      aria-label="Toggle theme"
    >
      <Show when={mounted()} fallback="Toggle theme">
        {resolvedTheme() === 'dark' ? 'Light' : 'Dark'}
      </Show>
    </button>
  )
}
```

---

## Styling (CSS & Tailwind)

**Tailwind CSS v4** — add a `@custom-variant` matching your `attribute`:

```css
/* Default: attribute="data-theme" */
@custom-variant dark (&:where([data-theme="dark"], [data-theme="dark"] *));

/* With attribute="class" */
@custom-variant dark (&:where(.dark, .dark *));
```

**Tailwind CSS v3** — set `darkMode: 'class'` (for `attribute="class"`) or `darkMode: ['selector', '[data-theme="dark"]']` in `tailwind.config.js`.

**Plain CSS variables:**

```css
:root { --bg: #fff; --fg: #111; }
[data-theme='dark'] { --bg: #111; --fg: #f5f5f5; }
/* or .dark { ... } with attribute="class" */
```

---

## API Reference

### `<ThemeProvider>` Props

| Prop | Type | Default | Description |
|:---|:---|:---|:---|
| `attribute` | `ThemeAttribute \| ThemeAttribute[]` | `'data-theme'` | Target on `<html>`: `'class'`, any `data-*`, or an array |
| `defaultTheme` | `Theme` | `'system'` (`'light'` if `enableSystem={false}`) | Fallback when nothing is stored (read once on mount) |
| `forcedTheme` | `Theme` | `undefined` | Lock `<html>` to this theme without mutating storage |
| `enableSystem` | `boolean` | `true` | Resolve `'system'` via `prefers-color-scheme` |
| `enableColorScheme` | `boolean` | `true` | Set `color-scheme` on `<html>` for `'light'` / `'dark'` |
| `disableTransitionOnChange` | `boolean` | `false` | Suppress CSS transitions during theme switches |
| `storageKey` | `string` | `'theme'` | `localStorage` key (read once on mount) |
| `themes` | `Theme[]` | `['light', 'dark']` | Available theme names |
| `value` | `Record<string, string>` | `undefined` | Map theme names to class/attribute values (`''` removes it) |
| `nonce` | `string` | `undefined` | CSP nonce for injected `<script>` and transition `<style>` tags |
| `injectScript` | `boolean` | `true` | Render the inline script inside the provider (`false` if placed in `<head>`) |

### `useTheme()`

Throws if called outside `<ThemeProvider>`.

| Field | Type | Description |
|:---|:---|:---|
| `theme` | `Accessor<Theme>` | Stored preference (`'light'`, `'dark'`, `'system'`, …) |
| `resolvedTheme` | `Accessor<Theme>` | Concrete active theme (never `'system'`) |
| `systemTheme` | `Accessor<'light' \| 'dark'>` | Live OS preference |
| `setTheme` | `(theme: Theme \| ((prev: Theme) => Theme)) => void` | Updates state and `localStorage` (empty string removes key) |
| `themes` | `Theme[]` | Available themes (includes `'system'` when `enableSystem` is `true`) |
| `forcedTheme` | `Theme \| undefined` | Active `forcedTheme`, if set |

### `next-themes-solid/script`

| Export | Signature | Description |
|:---|:---|:---|
| `themeScript` | `(options?: ThemeScriptOptions) => string` | Returns the minified, XSS-escaped pre-paint `<script>` body |
| `resolveThemeConfig` | `(options?: ThemeScriptOptions) => ThemeConfig` | Fills defaults and normalizes `attribute` to an array |
| `applyTheme` | `(config: ThemeConfig, mode: string, element: HTMLElement) => void` | Applies a resolved mode (attribute/class + `color-scheme`) |
| `MEDIA` | `'(prefers-color-scheme: dark)'` | Media query used for OS preference detection |

*(Also re-exports `themeScript` from the package root.)*

### Good to Know

- **Hydration safety:** CSS styling needs no guard (it runs pre-paint), but guard UI text/icons reading `theme()`, `resolvedTheme()`, or `systemTheme()` with `onSettled` + `<Show>` to avoid SSR mismatches.
- **`forcedTheme`:** Locks the DOM without touching `localStorage`, `theme()`, or `resolvedTheme()`; read `forcedTheme` from `useTheme()` to disable toggles on locked pages.
- **CSP `nonce` & `disableTransitionOnChange`:** Theme switches briefly inject a `<style>` tag (never on initial hydration); pass `nonce` if your CSP blocks inline styles or scripts.
- **`enableSystem: false`:** Defaults `defaultTheme` to `'light'` in both `themeScript()` and `<ThemeProvider>`, and excludes `'system'` from `themes`.
- **Mount-only & nested providers:** `storageKey` and `defaultTheme` are read once at mount; nested `<ThemeProvider>` instances pass `children` straight through.

### Exported Types

`next-themes-solid`: `Theme`, `ThemeAttribute`, `ThemeConfig`, `ThemeScriptOptions`, `ThemeProviderProps`, `ThemeContextValue`  
`next-themes-solid/script`: `ThemeAttribute`, `ThemeConfig`, `ThemeScriptOptions`

## License

MIT © 2026 ryanm455
