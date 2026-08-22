/** Public surface of the codebase-health/insights subsystem. */
export * from './types';
export { analyzeHealth } from './HealthAnalyzer';
export { computeMetrics } from './metrics';
export { computeCoupling, classifyCouplingLevel, meanAndStdDev } from './coupling';
export { findIsolatedFiles, isLikelyEntryPoint } from './orphanDetection';
export { analyzeCycles } from './cycleAnalysis';
export { computeArchitectureHealth } from './architectureHealth';
export { computeHotspots } from './hotspots';
export { clampScore, scoreToHotspotLevel, computeStructuralHealth } from './scoring';
