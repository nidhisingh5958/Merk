# Merk

Merk visualizes complex project structures as interactive graphs inside VS Code, as an
alternative to the traditional file explorer for understanding large, unfamiliar codebases.

> **Status:** project foundation only. No graph rendering, dependency analysis, or AI features
> exist yet — this scaffold sets up the extension host, the webview pipeline, and tooling that
> future work will build on.

## Project structure

```
merk/
├── .vscode/            Debug (F5) and task configuration
├── src/
│   ├── extension.ts     Activation entry point — wires commands to panels
│   ├── panels/          Webview panel lifecycle management (extension host side)
│   ├── shared/          Message contracts shared between host and webview
│   ├── utils/           Cross-cutting helpers (logging, etc.)
│   └── webview/         React UI that renders inside the webview (DOM context)
├── dist/                 Build output (gitignored)
├── esbuild.js            Build script — bundles the extension host and webview separately
├── tsconfig.json          Type-checking config for the extension host (Node)
└── tsconfig.webview.json  Type-checking config for the webview UI (DOM)
```

### Why two bundles and two tsconfigs?

The extension host runs in Node.js; the webview UI runs in an isolated, browser-like sandbox.
They are different programs with different globals (`process` vs. `document`) and must never
share a module graph or a single type-checking context — see the comments in `esbuild.js`,
`tsconfig.json`, and `tsconfig.webview.json` for the reasoning at each seam.

## Getting started

```bash
npm install
```

## Running the extension (F5)

1. Open this folder in VS Code.
2. Press **F5** (or Run → Start Debugging).
   - This runs the `watch` task (`npm run watch`), which builds the extension host and webview
     bundles with esbuild and rebuilds on save.
   - VS Code waits for the first build to finish, then launches an **Extension Development Host**
     window with Merk loaded.
3. In the new window, open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`) and run
   **Merk: Open Graph View** to open the placeholder webview panel.
4. Edit code in `src/`, save, and reload the Extension Development Host window
   (`Cmd+R` / `Ctrl+R`) to see changes — the watch task rebuilds automatically in the background.

## Scripts

| Command                | Purpose                                              |
| ---------------------- | ---------------------------------------------------- |
| `npm run compile`      | One-off development build (extension host + webview) |
| `npm run watch`        | Incremental rebuild on file change (used by F5)      |
| `npm run package`      | Production (minified, no sourcemaps) build           |
| `npm run typecheck`    | Type-check both tsconfigs without emitting output    |
| `npm run lint`         | Lint `src/` with ESLint                              |
| `npm run lint:fix`     | Lint and auto-fix                                    |
| `npm run format`       | Format source files with Prettier                    |
| `npm run format:check` | Check formatting without writing changes             |

## Design decisions worth knowing

- **esbuild over webpack**: two independent entry points (host, webview), bundled fast, with no
  need for webpack's plugin ecosystem at this project's current scope.
- **Singleton webview panel** (`GraphViewPanel`): a project graph is workspace-scoped, so we keep
  one panel instance rather than letting duplicates fragment future graph state. See the comment
  in `src/panels/GraphViewPanel.ts` if that assumption ever needs to change.
- **Typed message contracts** (`src/shared/messages.ts`): the extension host and webview
  communicate only via `postMessage`, which is otherwise untyped by default. Shared discriminated
  unions keep both sides honest about the message shapes they send and expect.
- **CSP + nonce + restricted `localResourceRoots`**: the webview can only execute the one script
  we ship and load resources from `dist/webview`, following VS Code's webview security
  guidelines — important groundwork before large, potentially untrusted repository data flows
  into this view.
# Merk
