/** Public surface of the workspace scanning subsystem. */
export * from './types';
export * from './fileSystem';
export * from './ignoreRules';
export {
  WorkspaceScanner,
  type WorkspaceScannerOptions,
  compareNodes,
  getExtension,
} from './WorkspaceScanner';
export { createVscodeScannerFileSystem, getWorkspaceScanRoots } from './vscodeAdapter';
export * from './treeUpdater';
