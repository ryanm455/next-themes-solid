import { createRootRoute, HeadContent, Outlet, Scripts } from '@tanstack/solid-router'
import { HydrationScript } from '@solidjs/web'
import { ThemeProvider } from 'next-themes-solid'
import { themeScript } from 'next-themes-solid/script'

export const Route = createRootRoute({
  component: Root,
})

function Root() {
  return (
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <HydrationScript />
        {/*
          Place themeScript() in <head> before <HeadContent /> (and any route
          stylesheets) so it runs before first paint. Pass injectScript={false}
          to the provider so it does not inject a second copy in <body>.
        */}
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
