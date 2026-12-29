import { createFileRoute } from '@tanstack/solid-router'
import { createSignal, onSettled, Show } from 'solid-js'
import { useTheme } from 'next-themes-solid'

export const Route = createFileRoute('/')({
  component: Home,
})

function ThemeToggle() {
  const { resolvedTheme, setTheme } = useTheme()
  const [mounted, setMounted] = createSignal(false)

  onSettled(() => setMounted(true))

  return (
    <button
      type="button"
      onClick={() => setTheme(resolvedTheme() === 'dark' ? 'light' : 'dark')}
      style={{ padding: '0.5rem 1rem', cursor: 'pointer' }}
    >
      <Show when={mounted()} fallback="Toggle theme">
        {resolvedTheme() === 'dark' ? '☀️ Light' : '🌙 Dark'}
      </Show>
    </button>
  )
}

function Home() {
  const { theme, resolvedTheme, systemTheme } = useTheme()
  const [mounted, setMounted] = createSignal(false)

  onSettled(() => setMounted(true))

  return (
    <main style={{ padding: '2rem', 'font-family': 'sans-serif' }}>
      <h1>next-themes-solid — TanStack Start example</h1>
      <ThemeToggle />
      <pre style={{ 'margin-top': '1rem' }}>
        <Show when={mounted()} fallback="Loading theme state...">
          {JSON.stringify(
            { theme: theme(), resolvedTheme: resolvedTheme(), systemTheme: systemTheme() },
            null,
            2,
          )}
        </Show>
      </pre>
    </main>
  )
}
