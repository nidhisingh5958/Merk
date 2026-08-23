import { describe, expect, it } from 'vitest';
import { clampScore, computeStructuralHealth, scoreToHotspotLevel } from '../scoring';

describe('scoreToHotspotLevel', () => {
  it('classifies below 40 as low, [40,70) as medium, 70+ as high', () => {
    expect(scoreToHotspotLevel(0)).toBe('low');
    expect(scoreToHotspotLevel(39)).toBe('low');
    expect(scoreToHotspotLevel(40)).toBe('medium');
    expect(scoreToHotspotLevel(69)).toBe('medium');
    expect(scoreToHotspotLevel(70)).toBe('high');
    expect(scoreToHotspotLevel(100)).toBe('high');
  });
});

describe('clampScore', () => {
  it('clamps to [0, 100] and rounds', () => {
    expect(clampScore(-10)).toBe(0);
    expect(clampScore(150)).toBe(100);
    expect(clampScore(50.6)).toBe(51);
  });
});

describe('computeStructuralHealth', () => {
  it('scores a perfectly clean project at 100', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 0,
      highCouplingFileCount: 0,
      architectureWarningCount: 0,
      isolatedFileCount: 0,
    });
    expect(result.score).toBe(100);
  });

  it('always includes the heuristic disclaimer', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 0,
      highCouplingFileCount: 0,
      architectureWarningCount: 0,
      isolatedFileCount: 0,
    });
    expect(result.disclaimer).toContain('heuristic');
    // Explicitly disclaims being a quality judgment — the word "quality"
    // appearing as part of that negation is correct and expected (task
    // section 9: never imply a high score means objectively good code).
    expect(result.disclaimer).toMatch(/does not measure code quality/i);
  });

  it('deterministically applies the documented per-signal weights', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 2, // -10
      highCouplingFileCount: 3, // -6
      architectureWarningCount: 1, // -3
      isolatedFileCount: 4, // -4
    });
    expect(result.score).toBe(100 - 10 - 6 - 3 - 4);
  });

  it('caps the circular-dependency penalty at -30', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 100,
      highCouplingFileCount: 0,
      architectureWarningCount: 0,
      isolatedFileCount: 0,
    });
    expect(result.score).toBe(70);
  });

  it('floors at 20 when every penalty is maxed out — the caps (30+20+20+10) never sum past 80', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 1000,
      highCouplingFileCount: 1000,
      architectureWarningCount: 1000,
      isolatedFileCount: 1000,
    });
    expect(result.score).toBe(20);
  });

  it('clampScore itself still floors at 0 for an out-of-range input', () => {
    expect(clampScore(-500)).toBe(0);
  });

  it('exposes a breakdown item per signal, summing to the final score', () => {
    const result = computeStructuralHealth({
      circularDependencyCount: 1,
      highCouplingFileCount: 1,
      architectureWarningCount: 1,
      isolatedFileCount: 1,
    });
    const total = result.breakdown.reduce((sum, item) => sum + item.points, 0);
    expect(total).toBe(result.score);
    expect(result.breakdown.length).toBe(5); // base + 4 penalties
  });
});
