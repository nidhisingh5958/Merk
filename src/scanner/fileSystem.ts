/**
 * The scanner's only dependency on the outside world: a small async
 * filesystem port. WorkspaceScanner.ts depends on this interface, never on
 * `vscode` directly, so it can run against the real workspace (via
 * vscodeAdapter.ts) or against an in-memory fake in tests.
 */

export type EntryKind = 'file' | 'directory' | 'symlink' | 'unknown';

export interface ScannerDirEntry {
  name: string;
  kind: EntryKind;
}

export interface ScannerStat {
  size: number;
}

export interface ScannerFileSystem {
  /** Lists the immediate children of a directory. */
  readDirectory(dirPath: string): Promise<readonly ScannerDirEntry[]>;
  /**
   * Resolves size for a single file. The scanner only calls this for
   * entries it already knows (from readDirectory) are files — directories
   * and symlinks never need a stat round-trip, which roughly halves
   * filesystem calls on a typical repository dominated by directories and
   * dependency trees.
   */
  stat(entryPath: string): Promise<ScannerStat>;
  /** Joins a directory path and a child name using whatever path
   * convention this implementation uses internally (e.g. URI joining). */
  join(dirPath: string, childName: string): string;
}
