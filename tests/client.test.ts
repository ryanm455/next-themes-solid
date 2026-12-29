import { describe, test } from 'bun:test'
import { execFileSync } from 'node:child_process'
import path from 'node:path'

const rootDir = path.resolve(import.meta.dir, '..')

/**
 * Run a script under Bun with `--conditions=browser` so Solid 2 resolves
 * `isServer === false` and executes `dist/client.js` against a fake DOM.
 */
function runClientScenario(body: string) {
  const harness = `
import assert from 'node:assert/strict';

const storageData = new Map();
const windowListeners = new Map();
const mqlListeners = new Set();
const classes = new Set();
const attrs = new Map();
const headChildren = [];
let removedCount = 0;
let storageGetThrows = false;
let mqlMatches = false;
let hasMatchMedia = true;

const mockElement = {
  classList: {
    add: (...xs) => xs.forEach((x) => x && classes.add(x)),
    remove: (...xs) => xs.forEach((x) => classes.delete(x)),
  },
  setAttribute: (k, v) => attrs.set(k, v),
  removeAttribute: (k) => attrs.delete(k),
  style: { colorScheme: '' },
};

const mockMql = {
  get matches() { return mqlMatches; },
  addEventListener: (type, fn) => { if (type === 'change') mqlListeners.add(fn); },
  removeEventListener: (type, fn) => { if (type === 'change') mqlListeners.delete(fn); },
};

globalThis.window = {
  addEventListener: (type, fn) => {
    if (!windowListeners.has(type)) windowListeners.set(type, new Set());
    windowListeners.get(type).add(fn);
  },
  removeEventListener: (type, fn) => {
    windowListeners.get(type)?.delete(fn);
  },
  getComputedStyle: () => ({ transition: 'none' }),
  get matchMedia() {
    return hasMatchMedia ? () => mockMql : undefined;
  },
};

globalThis.localStorage = {
  getItem: (k) => {
    if (storageGetThrows) throw new Error('SecurityError');
    return storageData.get(k) ?? null;
  },
  setItem: (k, v) => storageData.set(k, String(v)),
  removeItem: (k) => storageData.delete(k),
};

globalThis.document = {
  documentElement: mockElement,
  body: {},
  head: {
    appendChild: (el) => headChildren.push(el),
  },
  createElement: (tag) => ({
    tagName: tag.toUpperCase(),
    nonce: '',
    textContent: '',
    remove: () => { removedCount++; },
  }),
};

const emitStorage = (e) => {
  for (const fn of [...(windowListeners.get('storage') ?? [])]) fn(e);
};

const emitMedia = (matches) => {
  mqlMatches = matches;
  for (const fn of [...mqlListeners]) fn({ matches });
};

const { createRoot, flush } = await import('solid-js');
const { isServer, createComponent } = await import('@solidjs/web');
const { ThemeProvider, useTheme } = await import('./dist/client.js');

assert.equal(isServer, false);

function resolveTree(node) {
  if (typeof node === 'function') return resolveTree(node());
  if (Array.isArray(node)) return node.map(resolveTree);
  return node;
}

function mount(props) {
  let ctx;
  let dispose;
  createRoot((d) => {
    dispose = d;
    resolveTree(
      createComponent(ThemeProvider, {
        injectScript: false,
        ...props,
        get children() {
          ctx = useTheme();
          return null;
        },
      }),
    );
  });
  flush();
  return { ctx, dispose };
}

${body}
`
  execFileSync('bun', ['--conditions=browser', '-e', harness], {
    cwd: rootDir,
    stdio: 'pipe',
  })
}

describe('client runtime (dist/client.js)', () => {
  test('reads initial theme with identity codec, persists updates & functional updaters, removes on empty string', () => {
    runClientScenario(`
      storageData.set('my-theme', 'dark');
      const { ctx, dispose } = mount({ storageKey: 'my-theme' });

      assert.equal(ctx.theme(), 'dark');
      assert.equal(ctx.resolvedTheme(), 'dark');
      assert.equal(attrs.get('data-theme'), 'dark');
      assert.equal(mockElement.style.colorScheme, 'dark');

      ctx.setTheme('sepia');
      flush();
      assert.equal(storageData.get('my-theme'), 'sepia');
      assert.equal(attrs.get('data-theme'), 'sepia');
      assert.equal(mockElement.style.colorScheme, '');

      ctx.setTheme((prev) => prev === 'sepia' ? 'light' : 'dark');
      flush();
      assert.equal(ctx.theme(), 'light');
      assert.equal(storageData.get('my-theme'), 'light');
      assert.equal(attrs.get('data-theme'), 'light');

      ctx.setTheme('');
      flush();
      assert.equal(storageData.has('my-theme'), false);

      dispose();
    `)
  })

  test('syncs across tabs via storage events and cleans up listeners on dispose', () => {
    runClientScenario(`
      const { ctx, dispose } = mount({ storageKey: 'theme', defaultTheme: 'light' });

      assert.equal(ctx.theme(), 'light');
      assert.equal(windowListeners.get('storage')?.size, 1);

      // Ignore unrelated keys.
      emitStorage({ key: 'other', newValue: 'dark' });
      flush();
      assert.equal(ctx.theme(), 'light');

      // Adopt matching key update.
      emitStorage({ key: 'theme', newValue: 'dark' });
      flush();
      assert.equal(ctx.theme(), 'dark');
      assert.equal(attrs.get('data-theme'), 'dark');

      // Removed key (newValue: null) falls back to defaultTheme.
      emitStorage({ key: 'theme', newValue: null });
      flush();
      assert.equal(ctx.theme(), 'light');

      // localStorage.clear() (key: null) falls back to defaultTheme.
      emitStorage({ key: 'theme', newValue: 'sepia' });
      flush();
      assert.equal(ctx.theme(), 'sepia');
      emitStorage({ key: null, newValue: null });
      flush();
      assert.equal(ctx.theme(), 'light');

      dispose();
      assert.equal(windowListeners.get('storage')?.size ?? 0, 0);
    `)
  })

  test('tracks prefers-color-scheme synchronously on mount, reacts to changes, and removes listener on dispose', () => {
    runClientScenario(`
      mqlMatches = true;
      const { ctx, dispose } = mount({
        disableTransitionOnChange: true,
        nonce: 'csp-nonce',
      });

      // Starts dark synchronously with no transition-suppression style on initial mount.
      assert.equal(ctx.systemTheme(), 'dark');
      assert.equal(ctx.resolvedTheme(), 'dark');
      assert.equal(attrs.get('data-theme'), 'dark');
      assert.equal(headChildren.length, 0);
      assert.equal(mqlListeners.size, 1);

      // OS switch updates system followers and triggers transition suppression with nonce.
      emitMedia(false);
      flush();
      assert.equal(ctx.systemTheme(), 'light');
      assert.equal(ctx.resolvedTheme(), 'light');
      assert.equal(attrs.get('data-theme'), 'light');
      assert.equal(headChildren.length, 1);
      assert.equal(headChildren[0].nonce, 'csp-nonce');

      dispose();
      assert.equal(mqlListeners.size, 0);
    `)
  })

  test('handles throwing localStorage and missing matchMedia gracefully', () => {
    runClientScenario(`
      storageGetThrows = true;
      hasMatchMedia = false;
      const { ctx, dispose } = mount({});

      assert.equal(ctx.systemTheme(), 'light');
      assert.equal(ctx.resolvedTheme(), 'light');
      assert.equal(attrs.get('data-theme'), 'light');
      dispose();
    `)
  })

  test('suppressTransitionsOnce guards against null document.body', () => {
    runClientScenario(`
      document.body = null;
      const { ctx, dispose } = mount({
        disableTransitionOnChange: true,
        defaultTheme: 'light',
        nonce: 'null-body-nonce',
      });

      ctx.setTheme('dark');
      flush();
      assert.equal(attrs.get('data-theme'), 'dark');
      assert.equal(headChildren.length, 1);
      assert.equal(headChildren[0].nonce, 'null-body-nonce');
      dispose();
    `)
  })
})
