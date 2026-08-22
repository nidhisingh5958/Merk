import { describe, expect, it } from 'vitest';
import { findIsolatedFiles, isLikelyEntryPoint } from '../orphanDetection';
import type { CouplingInfo } from '../types';

function coupling(overrides: Partial<CouplingInfo>): CouplingInfo {
  return {
    nodeId: 'n',
    path: 'n.ts',
    incomingDegree: 0,
    outgoingDegree: 0,
    totalDegree: 0,
    level: 'low',
    ...overrides,
  };
}

describe('isLikelyEntryPoint', () => {
  it('recognizes main/index/App/bootstrap/server variants and manage.py', () => {
    expect(isLikelyEntryPoint('main.ts')).toBe(true);
    expect(isLikelyEntryPoint('index.tsx')).toBe(true);
    expect(isLikelyEntryPoint('App.tsx')).toBe(true);
    expect(isLikelyEntryPoint('bootstrap.py')).toBe(true);
    expect(isLikelyEntryPoint('server.js')).toBe(true);
    expect(isLikelyEntryPoint('manage.py')).toBe(true);
  });

  it('does not match ordinary filenames', () => {
    expect(isLikelyEntryPoint('AuthService.ts')).toBe(false);
    expect(isLikelyEntryPoint('mainWindow.ts')).toBe(false); // not exactly "main.*"
  });
});

describe('findIsolatedFiles', () => {
  it('reports a file with zero incoming and zero outgoing edges as isolated', () => {
    const isolated = findIsolatedFiles([
      coupling({ nodeId: 'a', path: 'src/Orphan.ts', incomingDegree: 0, outgoingDegree: 0 }),
    ]);
    expect(isolated).toEqual([{ nodeId: 'a', path: 'src/Orphan.ts' }]);
  });

  it('exempts recognized entry-point files even with zero degree', () => {
    const isolated = findIsolatedFiles([
      coupling({ nodeId: 'a', path: 'src/index.ts', incomingDegree: 0, outgoingDegree: 0 }),
      coupling({ nodeId: 'b', path: 'manage.py', incomingDegree: 0, outgoingDegree: 0 }),
    ]);
    expect(isolated).toEqual([]);
  });

  it('does not report a file with any incoming or outgoing edge', () => {
    const isolated = findIsolatedFiles([
      coupling({ nodeId: 'a', path: 'src/Connected.ts', incomingDegree: 1, outgoingDegree: 0 }),
      coupling({ nodeId: 'b', path: 'src/Other.ts', incomingDegree: 0, outgoingDegree: 2 }),
    ]);
    expect(isolated).toEqual([]);
  });
});
