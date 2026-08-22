import * as vscode from 'vscode';
import type { FileContentReader } from './types';

/**
 * The dependency subsystem's only boundary with `vscode` — everything else
 * in src/dependencies/ is plain TypeScript. Mirrors scanner/vscodeAdapter.ts's
 * pattern exactly, for the same reason: keep the pure logic testable
 * without a real workspace.
 *
 * `rootUrisById` maps each workspace root's scanner-stable id to its real
 * URI. The caller builds this from `getWorkspaceScanRoots()` (scanner's
 * own adapter) — cheap, no filesystem access, just reads
 * `vscode.workspace.workspaceFolders` — so this never needs WorkspaceScanner
 * to expose anything it doesn't already.
 */
export function createVscodeFileContentReader(
  rootUrisById: ReadonlyMap<string, string>,
): FileContentReader {
  return {
    async readText(rootId, relativePath) {
      const rootUri = rootUrisById.get(rootId);
      if (!rootUri) {
        throw new Error(`Unknown workspace root: ${rootId}`);
      }
      const fileUri = vscode.Uri.joinPath(vscode.Uri.parse(rootUri), relativePath);
      const bytes = await vscode.workspace.fs.readFile(fileUri);
      return new TextDecoder('utf-8').decode(bytes);
    },
  };
}
