import { describe, expect, it } from 'vitest';
import {
  MAX_CHARS_PER_FILE,
  MAX_SOURCE_FILES,
  MAX_TOTAL_SOURCE_CHARS,
  resolveSourceFileTargets,
  truncateSourceFiles,
} from '../sourceContext';
import type { AiNodeNeighborhood } from '../types';

const neighborhood: AiNodeNeighborhood = {
  nodeId: 'auth',
  path: 'src/domain/AuthService.ts',
  incoming: [{ nodeId: 'login', path: 'src/presentation/LoginScreen.tsx' }],
  outgoing: [
    { nodeId: 'api', path: 'src/data/ApiClient.ts' },
    { nodeId: 'env', path: '.env' },
  ],
};

describe('resolveSourceFileTargets', () => {
  it('returns the selected file plus its neighbors', () => {
    const targets = resolveSourceFileTargets(neighborhood);
    const ids = targets.map((t) => t.nodeId);
    expect(ids).toContain('auth');
    expect(ids).toContain('login');
    expect(ids).toContain('api');
  });

  it('excludes secret-shaped files even from an automatically-selected neighborhood', () => {
    const targets = resolveSourceFileTargets(neighborhood);
    expect(targets.map((t) => t.nodeId)).not.toContain('env');
  });

  it('returns nothing when there is no neighborhood', () => {
    expect(resolveSourceFileTargets(undefined)).toEqual([]);
  });

  it('caps the number of files at MAX_SOURCE_FILES', () => {
    const big: AiNodeNeighborhood = {
      nodeId: 'x',
      path: 'x.ts',
      incoming: Array.from({ length: 10 }, (_, i) => ({ nodeId: `in${i}`, path: `in${i}.ts` })),
      outgoing: [],
    };
    expect(resolveSourceFileTargets(big).length).toBeLessThanOrEqual(MAX_SOURCE_FILES);
  });
});

describe('truncateSourceFiles', () => {
  it('leaves small files untouched', () => {
    const result = truncateSourceFiles([{ path: 'a.ts', content: 'short content' }]);
    expect(result[0]).toEqual({ path: 'a.ts', content: 'short content', truncated: false });
  });

  it('truncates a single file larger than MAX_CHARS_PER_FILE', () => {
    const content = 'x'.repeat(MAX_CHARS_PER_FILE + 500);
    const [result] = truncateSourceFiles([{ path: 'big.ts', content }]);
    expect(result.truncated).toBe(true);
    expect(result.content.length).toBe(MAX_CHARS_PER_FILE);
  });

  it('stops including files once the total budget is exhausted', () => {
    const files = Array.from({ length: 10 }, (_, i) => ({
      path: `f${i}.ts`,
      content: 'x'.repeat(MAX_CHARS_PER_FILE),
    }));
    const result = truncateSourceFiles(files);
    const totalChars = result.reduce((sum, f) => sum + f.content.length, 0);
    expect(totalChars).toBeLessThanOrEqual(MAX_TOTAL_SOURCE_CHARS);
    expect(result.length).toBeLessThan(files.length);
  });

  it('applies the secret-filename filter as defense in depth', () => {
    const result = truncateSourceFiles([{ path: '.env', content: 'SECRET=1' }]);
    expect(result).toEqual([]);
  });
});
