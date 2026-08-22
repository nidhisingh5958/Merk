/**
 * Types for the file-watching subsystem. Like scanner/types.ts and
 * dependencies/types.ts, kept free of `vscode` so the debouncing/batch-
 * interpretation logic (ChangeDebouncer.ts, interpretBatch.ts) can be unit
 * tested without a real workspace — only WorkspaceWatcher.ts itself needs
 * the real `vscode.FileSystemWatcher` API.
 */

export type FileChangeType = 'created' | 'changed' | 'deleted';

export interface FileChangeEvent {
  type: FileChangeType;
  /** Root-relative path, posix, same convention as ProjectNode.path. */
  path: string;
  /** The workspace root this change belongs to (ScanRoot.id / ProjectRoot.id). */
  rootId: string;
}

// Logging reuses scanner/types.ts's ScannerLogger (info/warn/error) rather
// than redefining an identical interface under a new name — see
// WorkspaceWatcher.ts and ChangeDebouncer.ts.
