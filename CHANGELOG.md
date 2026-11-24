# Changelog

## [0.0.1] - Unreleased

- Project foundation: extension host + React webview scaffold, build tooling
  (esbuild, TypeScript, ESLint, Prettier), and debug configuration.
- Workspace scanning and file watching: builds the project tree, keeps it in sync via a
  debounced watcher, and infers renames from raw create/delete event pairs.
- Dependency analysis: import parsing for TypeScript/JavaScript, Python, and Dart, with
  module resolution, cycle detection, and incremental re-analysis on file change.
- Architecture detection: classifies a project's architecture pattern (Clean Architecture,
  MVC, MVVM, Layered, Hexagonal, Feature-First, Repository/Service) from folder structure
  and dependency direction, with framework detection and boundary-violation warnings.
- Health/insights analysis: coupling, hotspots, orphaned files, circular-dependency
  detection, and an overall structural health score with a breakdown.
- Project overview: a summary view combining scan, dependency, architecture, and health
  data into project-level stats, languages, entry points, and key modules.
- Ask Merk: an AI assistant (OpenAI or local Ollama) that answers questions using graph and
  optional source-code context, with secret-shaped files filtered out before anything is
  sent to a provider.
- Graph UI: interactive project/dependency graphs (`@xyflow/react` + dagre layout) with
  filtering, search, focus, and navigation history.
