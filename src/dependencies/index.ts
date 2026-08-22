/** Public surface of the dependency-analysis subsystem. */
export * from './types';
export { DependencyAnalyzer, type DependencyAnalyzerOptions } from './DependencyAnalyzer';
export { IncrementalAnalyzer, type IncrementalAnalyzerOptions } from './IncrementalAnalyzer';
export { DependencyCache, type DependencyCacheEntry } from './DependencyCache';
export { ReverseDependencyIndex } from './ReverseDependencyIndex';
export { findCycles } from './cycles';
export { createVscodeFileContentReader } from './vscodeAdapter';
export {
  buildFileIndex,
  resolveDartImport,
  resolvePythonAbsoluteImport,
  resolvePythonRelativeImport,
  resolveTypeScriptImport,
  type FileIndex,
} from './resolver';
