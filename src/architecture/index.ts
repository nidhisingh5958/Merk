/** Public surface of the architecture-detection subsystem. */
export * from './types';
export { ArchitectureAnalyzer, type ArchitectureAnalyzerOptions } from './ArchitectureAnalyzer';
export { detectArchitecture } from './ArchitectureDetector';
export { detectFramework } from './detectFramework';
export { ARCHITECTURE_PATTERNS, FRAMEWORK_COMPATIBILITY } from './architecturePatterns';
export { LAYER_ROLE_ALIASES, ROLE_LABELS, findLayerDirectories } from './layerRoles';
export { CONFIDENCE_THRESHOLDS, MINIMUM_CLASSIFIABLE_SCORE, scoreToConfidence } from './scoring';
