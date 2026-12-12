# Contributing to Merk

Thank you for your interest in contributing to Merk! Contributions of all kinds are welcome, including bug reports, feature requests, documentation improvements, tests, and pull requests.

## License

By contributing to Merk, you agree that your contributions will be licensed under the project's [MIT License](LICENSE).

## Ways to contribute

- **Report bugs:** Open an issue on [GitHub Issues](https://github.com/nidhisingh5958/Merk/issues) with reproduction steps, expected vs. actual behavior, and your VS Code / Node.js versions.
- **Suggest features or improvements:** Open a feature request describing the use case and proposed behavior. For larger architectural changes, please open an issue to discuss the approach before starting implementation.
- **Improve documentation:** Fix typos, clarify setup steps, or keep architecture notes and diagrams in `README.md` up to date.
- **Submit code or tests:** Pick up an open issue or propose a focused fix or enhancement via a pull request.

## Development setup

### Prerequisites

- **Node.js** `>= 20.0.0` (matches `engines.node` in `package.json`)
- **VS Code** `^1.104.0` (for running the Extension Development Host)

### Getting started

1. Fork the repository on GitHub and clone your fork locally:

   ```bash
   git clone https://github.com/<your-username>/Merk.git
   cd Merk
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Open the folder in VS Code and press **F5** (Run → Start Debugging) to start the `watch` task and launch an Extension Development Host window with Merk loaded.

See the [Project structure](README.md#project-structure) and [Running the extension (F5)](README.md#running-the-extension-f5) sections in `README.md` for more details on the codebase layout and debugging workflow.

## Architecture boundaries to keep in mind

- **Extension host vs. webview isolation:** `src/webview/` runs in a browser-like DOM sandbox (`tsconfig.webview.json`), while the rest of `src/` runs in the VS Code Node.js extension host (`tsconfig.json`). Keep the two module graphs separate and communicate only through the typed contracts in `src/shared/messages.ts`.
- **Webview security & secret filtering:** Preserve the webview CSP/nonce restrictions and keep credential-filtering rules in `src/ai/secretFileFilter.ts` intact when touching AI context gathering.
- **Tests:** Unit tests live alongside modules as `*.test.ts` and run with Vitest. Add or update tests when changing logic or fixing bugs.

## Submitting a pull request

1. Create a new branch from `main` for your change:

   ```bash
   git checkout -b feat/short-description
   ```

2. Keep changes focused and scoped to a single fix or feature.
3. Run the verification suite before pushing:

   ```bash
   npm run typecheck
   npm run lint
   npm run format:check
   npm test
   npm run compile
   ```

4. Push your branch and open a pull request against `main`, clearly explaining what changed and why.
