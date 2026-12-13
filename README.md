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

Commands (Command Palette): `Merk: Open Graph View`, `Merk: Focus Current File`,
`Merk: Show Dependencies of Current File`, `Merk: Show Dependents of Current File`,
`Merk: Reset Graph Filters`, `Merk: Ask Merk`, `Merk: Set OpenAI API Key`, and
`Merk: Clear OpenAI API Key` (keys are stored via VS Code `SecretStorage`, never in settings).

## Configuring Ask Merk

Ask Merk supports **OpenAI** (default) and **local Ollama**:

- **OpenAI:** There is no API key field in VS Code Settings. Open the Command Palette (`Cmd+Shift+P` / `Ctrl+Shift+P`), run **`Merk: Set OpenAI API Key`**, and paste your key into the masked prompt (it is stored in VS Code `SecretStorage`). To remove it later, run **`Merk: Clear OpenAI API Key`**. You can optionally change the model via `merk.ai.model` (defaults to `gpt-4o-mini`).
- **Ollama (local):** Set `merk.ai.provider` to `"ollama"` in VS Code Settings. Optionally configure `merk.ai.model` (defaults to `llama3`) and `merk.ai.ollamaEndpoint` (defaults to `http://localhost:11434`).

## User flow

```mermaid
flowchart TD
    Start(["Open Merk Graph View"]):::terminal
    AlreadyOpen{"Panel already open?"}
    Reveal["Reveal existing panel"]:::step
    Boot["Webview loads"]:::step
    Scan["Scan workspace"]:::step
    HasRoots{"Workspace folder open?"}
    NoWorkspace["Show: no workspace open"]:::step
    Overview["Overview"]:::hub

    Start --> AlreadyOpen
    AlreadyOpen -- Yes --> Reveal --> Overview
    AlreadyOpen -- No --> Boot --> Scan --> HasRoots
    HasRoots -- No --> NoWorkspace
    HasRoots -- Yes --> Overview

    Overview --> Structure["Structure"]:::hub
    Overview --> Dependencies["Dependencies"]:::hub
    Overview --> Architecture["Architecture"]:::hub
    Overview --> Insights["Insights"]:::hub
    Overview --> AskMerk["Ask Merk"]:::hub

    Structure --> SExplore["Explore collapsible tree graph<br/>(Tree or Radial layout)"]:::step
    SExplore --> SSelect["Select a node"]:::step
    SSelect --> SDetails["Node details panel"]:::step
    SDetails --> SActions["Open file / reveal in explorer /<br/>focus / ask Merk about it"]:::step

    Dependencies --> DCached{"Already analyzed?"}
    DCached -- No --> DAnalyze["Parse imports, resolve,<br/>detect cycles"]:::step --> DView
    DCached -- Yes --> DView["Dependency graph view"]:::step
    DView --> DExplore["Search / filter / focus depth /<br/>find path"]:::step
    DExplore --> SDetails

    Architecture --> ACached{"Already analyzed?"}
    ACached -- No --> AAnalyze["Detect framework,<br/>classify pattern"]:::step --> AView
    ACached -- Yes --> AView["Layers, warnings, alternatives"]:::step

    Insights --> IHealth["Coupling, hotspots, cycles,<br/>orphans, health score"]:::step
    IHealth --> IRecs["Recommendations"]:::step
    IRecs -.-> Structure
    IRecs -.-> Dependencies

    AskMerk --> AQuestion["Ask a question"]:::step
    AQuestion --> ASource{"Include source context?"}
    ASource -- Yes --> ARead["Read selected file + neighbors<br/>(secret-filtered)"]:::step --> ASend
    ASource -- No --> ASend["Send question + graph data<br/>to AI provider"]:::step
    ASend --> AOk{"Response OK?"}
    AOk -- Yes --> AAnswer["Show answer + references"]:::step
    AOk -- No --> AError["Show error message"]:::step

    EditFile(["Edit a file in VS Code"]):::terminal
    EditFile --> Watch["Watcher debounces change batch"]:::step
    Watch --> UpdateAll["Update tree / dependency graph /<br/>architecture / health (if active)"]:::step
    UpdateAll -.-> Overview

    ClosePanel(["Close panel"]):::terminal
    Overview -.-> ClosePanel

    classDef terminal fill:#000000,color:#ffffff,stroke:#000000,stroke-width:1px;
    classDef hub fill:#000000,color:#ffffff,stroke:#000000,stroke-width:1px;
    classDef step fill:#e6e6e6,color:#000000,stroke:#999999,stroke-width:1px;
```

Renders natively on GitHub and in VS Code's Markdown preview — no image asset to keep in sync. Update this
diagram alongside `GraphViewPanel.ts`/`MerkWorkspace.tsx` if the lazy-analysis flow or tab set ever changes.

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

## Contributing

Contributions are welcome! Whether you want to report a bug, suggest a feature, improve documentation, or submit a pull request, please see [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, architectural guidelines, and pull request instructions.

- Report bugs or propose features via [GitHub Issues](https://github.com/nidhisingh5958/Merk/issues).
- Before opening a pull request, verify your changes with `npm run typecheck`, `npm run lint`, `npm run format:check`, `npm test`, and `npm run compile`.

## License

This project is licensed under the [MIT License](LICENSE).
