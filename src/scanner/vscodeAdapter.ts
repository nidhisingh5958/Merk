import * as vscode from 'vscode';
import type { EntryKind, ScannerFileSystem } from './fileSystem';
import type { ScanRoot } from './types';

/**
 * The scanner subsystem's only boundary with `vscode`. Everything else in
 * src/scanner/ is plain TypeScript so it can be unit tested without a real
 * workspace — this file adapts real workspace folders and
 * `vscode.workspace.fs` into the plain shapes WorkspaceScanner depends on.
 */

function toEntryKind(fileType: vscode.FileType): EntryKind {
  // vscode.FileType is a bitmask: a symlink to a directory is reported as
  // SymbolicLink | Directory. We only care that it's a symlink — the
  // scanner never follows it, so which type it points to is irrelevant —
  // so the SymbolicLink check comes first.
  if (fileType & vscode.FileType.SymbolicLink) {
    return 'symlink';
  }
  if (fileType & vscode.FileType.Directory) {
    return 'directory';
  }
  if (fileType & vscode.FileType.File) {
    return 'file';
  }
  return 'unknown';
}

/**
 * Wraps `vscode.workspace.fs` as a ScannerFileSystem. Paths are full URI
 * strings (not `fsPath`s) so this works uniformly for local disk, remote
 * (SSH/WSL/Codespaces), and virtual filesystem workspace folders alike —
 * anything VS Code's own FileSystemProvider API can already reach.
 */
export function createVscodeScannerFileSystem(): ScannerFileSystem {
  return {
    async readDirectory(dirPath) {
      const entries = await vscode.workspace.fs.readDirectory(vscode.Uri.parse(dirPath));
      return entries.map(([name, type]) => ({ name, kind: toEntryKind(type) }));
    },
    async stat(entryPath) {
      const info = await vscode.workspace.fs.stat(vscode.Uri.parse(entryPath));
      return { size: info.size };
    },
    join(dirPath, childName) {
      return vscode.Uri.joinPath(vscode.Uri.parse(dirPath), childName).toString();
    },
  };
}

/** Maps the currently open workspace folders (zero, one, or many) to the
 * scanner's root descriptors. Returns an empty array — never throws — when
 * no folder is open, so callers can hand it straight to
 * `WorkspaceScanner.scan()` regardless of workspace state. */
export function getWorkspaceScanRoots(): ScanRoot[] {
  const folders = vscode.workspace.workspaceFolders ?? [];
  return folders.map((folder) => ({
    id: folder.uri.toString(),
    name: folder.name,
    path: folder.uri.toString(),
    index: folder.index,
  }));
}
