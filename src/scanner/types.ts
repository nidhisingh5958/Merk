/**
 * Types for the workspace scanning subsystem.
 *
 * Nothing in this file (or in fileSystem.ts / ignoreRules.ts / WorkspaceScanner.ts)
 * imports `vscode`. That's deliberate: it lets the scanner's tree-building
 * logic be unit tested with a plain in-memory fake filesystem instead of a
 * real VS Code workspace, and keeps it reusable by future subsystems (file
 * watching, dependency analysis, search, ...) that need a project tree but
 * have nothing to do with webview UI. The one place `vscode` is imported is
 * vscodeAdapter.ts, which translates real workspace folders and
 * `vscode.workspace.fs` into the plain shapes defined here.
 */

/**
 * A symlink is reported as its own type rather than resolved to "file" or
 * "directory": the scanner intentionally never follows symlinks (see
 * WorkspaceScanner.ts), so it cannot know which one applies, and collapsing
 * it into either would misrepresent the entry.
 */
export type ProjectNodeType = 'file' | 'directory' | 'symlink';

export interface ProjectNode {
  /** Stable within a single ScanResult — safe to use as a React key or a
   * future graph node id. Derived from the root id and relative path, so it
   * stays stable across rescans as long as the file doesn't move. */
  id: string;
  name: string;
  /** Path relative to this node's workspace root, always using `/`
   * separators regardless of OS, so ids and paths are stable across
   * platforms and across local/remote/virtual filesystems. */
  path: string;
  type: ProjectNodeType;
  /** Lowercased extension without the leading dot (e.g. "ts"). Omitted for
   * directories, symlinks, and extensionless/dotfile names. */
  extension?: string;
  /** Size in bytes. Only ever present for files, and only when the
   * filesystem could produce it. */
  size?: number;
  /** Present (possibly empty) for directories; omitted for files/symlinks. */
  children?: ProjectNode[];
}

/** The scan output for a single workspace folder. */
export interface ProjectRoot extends ProjectNode {
  type: 'directory';
  /** Matches vscode.WorkspaceFolder.index, so multi-root order can be
   * preserved by consumers without depending on `vscode` here. */
  rootIndex: number;
}

/** One filesystem error encountered during a scan; scanning continues past it. */
export interface ScanError {
  /** Workspace-relative path of the entry that failed, or "." for a root. */
  path: string;
  message: string;
}

export interface ScanStats {
  fileCount: number;
  directoryCount: number;
  symlinkCount: number;
  errorCount: number;
  durationMs: number;
}

export interface ScanResult {
  roots: ProjectRoot[];
  stats: ScanStats;
  errors: ScanError[];
  /** ISO-8601 timestamp of when the scan completed. */
  scannedAt: string;
}

/**
 * Describes one root to scan. Deliberately not `vscode.WorkspaceFolder` —
 * see the file header. `path` is opaque to the scanner: it's whatever
 * string convention the paired ScannerFileSystem implementation uses
 * (vscodeAdapter.ts uses URI strings; tests can use anything).
 */
export interface ScanRoot {
  id: string;
  name: string;
  path: string;
  index: number;
}

/** Minimal logging contract the scanner depends on, matched structurally by
 * the extension's existing `logger` singleton (src/utils/logger.ts) — no
 * adapter needed, and tests can pass a no-op or capturing fake instead. */
export interface ScannerLogger {
  info(message: string): void;
  warn(message: string): void;
  error(message: string, error?: unknown): void;
}
