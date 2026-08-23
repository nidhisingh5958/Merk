import { describe, expect, it } from 'vitest';
import { computeArchitectureHealth } from '../architectureHealth';
import { buildCleanArchitectureAnalysis } from './fixtures';

describe('computeArchitectureHealth', () => {
  it('returns undefined when no analysis is supplied', () => {
    expect(computeArchitectureHealth(undefined)).toBeUndefined();
  });

  it('returns undefined for a mixed-unknown classification', () => {
    const analysis = buildCleanArchitectureAnalysis({
      architecture: 'mixed-unknown',
      directionConsistency: undefined,
    });
    expect(computeArchitectureHealth(analysis)).toBeUndefined();
  });

  it('counts boundary violations and layer cycles from the warnings list', () => {
    const analysis = buildCleanArchitectureAnalysis({
      warnings: [
        { type: 'boundary-violation', message: 'a', relatedPaths: [], relatedNodeIds: [] },
        { type: 'boundary-violation', message: 'b', relatedPaths: [], relatedNodeIds: [] },
        { type: 'layer-cycle', message: 'c', relatedPaths: [], relatedNodeIds: [] },
      ],
    });
    const health = computeArchitectureHealth(analysis)!;
    expect(health.boundaryViolationCount).toBe(2);
    expect(health.layerCycleCount).toBe(1);
  });

  it('computes the direction score as matching / (matching + violating) * 100', () => {
    const analysis = buildCleanArchitectureAnalysis({
      directionConsistency: { matchingEdges: 8, violatingEdges: 2 },
    });
    expect(computeArchitectureHealth(analysis)!.directionScore).toBe(80);
  });

  it('returns a perfect 100 when there are no violating edges at all', () => {
    const analysis = buildCleanArchitectureAnalysis({
      directionConsistency: { matchingEdges: 5, violatingEdges: 0 },
    });
    expect(computeArchitectureHealth(analysis)!.directionScore).toBe(100);
  });

  it('leaves the direction score undefined when there is nothing to measure', () => {
    const analysis = buildCleanArchitectureAnalysis({ directionConsistency: undefined });
    expect(computeArchitectureHealth(analysis)!.directionScore).toBeUndefined();
  });

  it('never fabricates a score for a pattern with a matching+violating total of zero', () => {
    const analysis = buildCleanArchitectureAnalysis({
      directionConsistency: { matchingEdges: 0, violatingEdges: 0 },
    });
    expect(computeArchitectureHealth(analysis)!.directionScore).toBeUndefined();
  });
});
