import { mkdir, rm, readFile, writeFile } from 'node:fs/promises'
import { execFile } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { promisify } from 'node:util'
import ts from 'typescript'
import { transform } from '@solidjs/compiler'

const execFileAsync = promisify(execFile)

const distDir = new URL('../dist/', import.meta.url)

await rm(distDir, { recursive: true, force: true })
await mkdir(distDir, { recursive: true })

// 1. Emit minified ESM JS for script.ts so applyTheme.toString() stays compact
//    and 100% self-contained (zero injected helpers).
const scriptBuild = await Bun.build({
  entrypoints: [fileURLToPath(new URL('../src/script.ts', import.meta.url))],
  target: 'browser',
  format: 'esm',
  minify: true,
})
if (!scriptBuild.success) {
  throw new AggregateError(scriptBuild.logs, 'Failed to build dist/script.js')
}
let scriptCode = (await scriptBuild.outputs[0]!.text()).trim()

// Preserve the `applyTheme` function name (Bun.build mangles declaration names)
// for readable stack traces and consistent inline script output.
const applyAlias = scriptCode.match(/\b([$\w]+)\s+as\s+applyTheme\b/)
if (!applyAlias) {
  throw new Error('Could not find applyTheme export alias in dist/script.js')
}
const mangledApply = applyAlias[1]!
const escapedId = mangledApply.replace(/\$/g, '\\$')
const declRe = new RegExp(`function ${escapedId}\\(`)
const toStringRe = new RegExp(`\\b${escapedId}\\.toString\\(\\)`)
if (!declRe.test(scriptCode) || !toStringRe.test(scriptCode)) {
  throw new Error(`Unexpected minified shape for applyTheme (${mangledApply}) in dist/script.js`)
}
scriptCode = scriptCode
  .replace(declRe, 'function applyTheme(')
  .replace(toStringRe, 'applyTheme.toString()')
  .replace(applyAlias[0], 'applyTheme')

await writeFile(new URL('./script.js', distDir), `${scriptCode}\n`)

// 2. Emit preserved JSX for index.tsx ("solid" export condition).
const indexSource = await readFile(new URL('../src/index.tsx', import.meta.url), 'utf8')
const indexTranspiled = ts.transpileModule(indexSource, {
  fileName: 'index.tsx',
  compilerOptions: {
    target: ts.ScriptTarget.ES2022,
    module: ts.ModuleKind.ESNext,
    jsx: ts.JsxEmit.Preserve,
    jsxImportSource: '@solidjs/web',
    verbatimModuleSyntax: false,
    removeComments: true,
  },
})
await writeFile(new URL('./index.jsx', distDir), indexTranspiled.outputText)

// 3. Emit pre-compiled SSR and DOM modules via @solidjs/compiler.
const ssrCompiled = transform(indexTranspiled.outputText, {
  filename: 'index.jsx',
  generate: 'ssr',
  hydratable: true,
})
await writeFile(new URL('./server.js', distDir), ssrCompiled.code)

const clientCompiled = transform(indexTranspiled.outputText, {
  filename: 'index.jsx',
  generate: 'dom',
  hydratable: true,
})
await writeFile(new URL('./client.js', distDir), clientCompiled.code)

// 4. Emit .d.ts files with tsc.
await execFileAsync(
  process.execPath,
  ['run', 'tsc', '-p', 'tsconfig.build.json'],
  { cwd: new URL('../', import.meta.url) },
)

console.log('Built dist/: script.js, index.jsx, server.js, client.js, and declarations')
