import { describe, expect, it } from 'vitest';
import { clampScore, CONFIDENCE_THRESHOLDS, scoreToConfidence } from '../scoring';

describe('scoreToConfidence', () => {
  it('classifies scores below LOW_MAX as low', () => {
    expect(scoreToConfidence(0)).toBe('low');
    expect(scoreToConfidence(CONFIDENCE_THRESHOLDS.LOW_MAX - 1)).toBe('low');
  });

  it('classifies scores in [LOW_MAX, MEDIUM_MAX) as medium', () => {
    expect(scoreToConfidence(CONFIDENCE_THRESHOLDS.LOW_MAX)).toBe('medium');
    expect(scoreToConfidence(CONFIDENCE_THRESHOLDS.MEDIUM_MAX - 1)).toBe('medium');
  });

  it('classifies scores >= MEDIUM_MAX as high', () => {
    expect(scoreToConfidence(CONFIDENCE_THRESHOLDS.MEDIUM_MAX)).toBe('high');
    expect(scoreToConfidence(100)).toBe('high');
  });
});

describe('clampScore', () => {
  it('clamps below 0 up to 0', () => {
    expect(clampScore(-5)).toBe(0);
  });

  it('clamps above 100 down to 100', () => {
    expect(clampScore(150)).toBe(100);
  });

  it('rounds fractional scores', () => {
    expect(clampScore(74.6)).toBe(75);
  });

  it('leaves an in-range integer score unchanged', () => {
    expect(clampScore(42)).toBe(42);
  });
});
