# Merk

Merk visualizes complex project structures as interactive graphs inside VS Code, as an
alternative to the traditional file explorer for understanding large, unfamiliar codebases.

## Features

- **Project graph** — scans the workspace and renders the file tree as an interactive graph
  (`@xyflow/react` + dagre layout), with filtering, search, focus, and navigation history.
- **Dependency graph** — parses imports (TypeScript, Python, Dart) and shows dependencies/
  dependents of the current file, cycle detection included.
- **Architecture view** — detects the project's framework (React, Node, Spring, FastAPI, Django,
  Flutter, or a generic fallback) from file-naming and dependency evidence, and renders the
  inferred layers with an explanation of the scoring behind it.
- **Health insights** — coupling, hotspots, orphaned files, and overall code-health metrics/
  scoring, surfaced per-node and project-wide.
- **Overview** — a project-level summary combining scan, health, and architecture data.
- **Ask Merk** — an AI assistant (OpenAI or local Ollama) that answers questions using graph and
  source context, with secrets filtered out before anything is sent to a provider.
- A `WorkspaceWatcher` keeps the graph in sync as files change, with debounced incremental
  re-analysis rather than a full rescan.

Commands (Command Palette): `Merk: Open Graph View`, `Focus Current File`,
`Show Dependencies/Dependents of Current File`, `Reset Graph Filters`, `Ask Merk`, and
`Set/Clear OpenAI API Key` (stored via VS Code `SecretStorage`, never in settings).

## Project structure

```
merk/
├── .vscode/              Debug (F5) and task configuration
├── src/
│   ├── extension.ts       Activation entry point — wires commands to panels
│   ├── ai/                Ask Merk: providers (OpenAI, Ollama), context building, prompts
│   ├── architecture/       Framework/layer detection and scoring
│   ├── dependencies/       Import parsing (TS/Python/Dart), resolution, cycles, caching
│   ├── graph/              Tree/dependency → graph layout, filtering, search, navigation
│   ├── health/             Coupling, hotspots, orphan detection, metrics, scoring
│   ├── overview/           Project-level summary combining scan/health/architecture
│   ├── scanner/            Workspace file-tree scanning and ignore rules
│   ├── watcher/            Debounced file-system watching and incremental updates
│   ├── panels/             Webview panel lifecycle management (extension host side)
│   ├── shared/             Message contracts shared between host and webview
│   ├── utils/              Cross-cutting helpers (logging, etc.)
│   └── webview/            React UI that renders inside the webview (DOM context)
├── dist/                  Build output (gitignored)
├── esbuild.js             Build script — bundles the extension host and webview separately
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
   **Merk: Open Graph View** to open the graph panel for the current workspace.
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
| `npm test`             | Run the Vitest suite                                 |
| `npm run test:watch`   | Run the Vitest suite in watch mode                   |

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
  guidelines — load-bearing now that scanned repository data and AI context flow into this view.
- **Secret filtering before AI context** (`src/ai/secretFileFilter.ts`): files that look like they
  hold credentials (`.env`, keys, etc.) are excluded before source context is built for Ask Merk,
  so they're never sent to an external provider.
- **API keys never touch source or settings**: the OpenAI key is written only to VS Code
  `SecretStorage` via dedicated commands, never to `package.json`/`settings.json`.
