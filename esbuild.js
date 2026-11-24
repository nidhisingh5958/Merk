// Build script for Merk.
//
// Why esbuild instead of webpack/tsc: the extension host bundle and the
// webview UI bundle are two *separate* JavaScript programs that run in two
// different runtimes (Node.js vs. a browser-like webview sandbox) and must
// never share a module graph. esbuild lets us define both as independent
// entry points in one fast build step without the config overhead of
// webpack, which is what the official VS Code extension samples now
// recommend for new extensions.
const esbuild = require('esbuild');

const production = process.argv.includes('--production');
const watch = process.argv.includes('--watch');

/**
 * Emits `[watch] build started` / `[watch] build finished` markers around
 * every rebuild. This isn't cosmetic: .vscode/tasks.json's problem matcher
 * greps for exactly these lines to know when a background build is running
 * vs. done, which is what lets F5 wait for the first build before launching
 * the Extension Development Host instead of racing it.
 */
const watchLogPlugin = {
  name: 'watch-log',
  setup(build) {
    build.onStart(() => {
      console.log('[watch] build started');
    });
    build.onEnd((result) => {
      for (const { text, location } of result.errors) {
        console.error(`✘ [ERROR] ${text}`);
        if (location) {
          console.error(`    ${location.file}:${location.line}:${location.column}:`);
        }
      }
      console.log('[watch] build finished');
    });
  },
};

/**
 * Bundles the extension host code (Node.js context).
 * `vscode` is marked external because it is provided by the host at runtime,
 * not something we ship ourselves.
 */
async function buildExtension(ctx) {
  const options = {
    entryPoints: ['src/extension.ts'],
    bundle: true,
    outfile: 'dist/extension.js',
    platform: 'node',
    target: 'node20',
    format: 'cjs',
    external: ['vscode'],
    sourcemap: !production,
    minify: production,
    logLevel: watch ? 'silent' : 'info',
    plugins: watch ? [watchLogPlugin] : [],
  };
  return ctx ? esbuild.context(options) : esbuild.build(options);
}

/**
 * Bundles the React webview UI (browser/DOM context). Kept as a fully
 * separate bundle from the extension host — see the file-level comment.
 */
async function buildWebview(ctx) {
  const options = {
    entryPoints: ['src/webview/index.tsx'],
    bundle: true,
    outfile: 'dist/webview/index.js',
    platform: 'browser',
    target: 'es2022',
    format: 'iife',
    // Matches tsconfig.webview.json's "jsx": "react-jsx" — the automatic
    // runtime, where source files never `import React` themselves.
    // esbuild's own default JSX transform is the classic one
    // (React.createElement calls assuming a React import already in
    // scope), so without this it emits a dangling `React` reference that
    // ReferenceErrors at runtime in the webview.
    jsx: 'automatic',
    sourcemap: !production,
    minify: production,
    logLevel: watch ? 'silent' : 'info',
    plugins: watch ? [watchLogPlugin] : [],
  };
  return ctx ? esbuild.context(options) : esbuild.build(options);
}

async function main() {
  if (watch) {
    const [extensionCtx, webviewCtx] = await Promise.all([
      buildExtension(true),
      buildWebview(true),
    ]);
    await Promise.all([extensionCtx.watch(), webviewCtx.watch()]);
    console.log('[merk] watching for changes...');
  } else {
    await Promise.all([buildExtension(false), buildWebview(false)]);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
