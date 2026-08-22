import { describe, expect, it } from 'vitest';
import { resolveWorkspacePath, splitNodeId, type WorkspaceRootLookup } from './workspacePath';

const roots: WorkspaceRootLookup[] = [
  { id: 'root-a', uri: 'file:///Users/dev/project-a' },
  { id: 'root-b', uri: 'file:///Users/dev/project-b' },
];

describe('resolveWorkspacePath — workspace path validation', () => {
  it('resolves a simple relative path under the correct root', () => {
    expect(resolveWorkspacePath('root-a', 'src/index.ts', roots)).toEqual({
      ok: true,
      uri: 'file:///Users/dev/project-a/src/index.ts',
    });
  });

  it('resolves a deeply nested path', () => {
    expect(resolveWorkspacePath('root-a', 'a/b/c/d.ts', roots)).toEqual({
      ok: true,
      uri: 'file:///Users/dev/project-a/a/b/c/d.ts',
    });
  });

  it('resolves the root itself for an empty relative path', () => {
    expect(resolveWorkspacePath('root-a', '', roots)).toEqual({
      ok: true,
      uri: 'file:///Users/dev/project-a',
    });
  });

  it('resolves a legitimate in-bounds ".." (e.g. "a/../b" -> "b") without falsely rejecting it', () => {
    expect(resolveWorkspacePath('root-a', 'a/../b.ts', roots)).toEqual({
      ok: true,
      uri: 'file:///Users/dev/project-a/b.ts',
    });
  });

  it('normalizes "./" segments harmlessly', () => {
    expect(resolveWorkspacePath('root-a', './src/./index.ts', roots)).toEqual({
      ok: true,
      uri: 'file:///Users/dev/project-a/src/index.ts',
    });
  });
});

describe('resolveWorkspacePath — path traversal rejection', () => {
  it('rejects a direct ".." escape', () => {
    expect(resolveWorkspacePath('root-a', '../outside.ts', roots)).toEqual({
      ok: false,
      reason: 'path-traversal',
    });
  });

  it('rejects a deeply nested traversal attempt (a/b/../../../etc/passwd)', () => {
    expect(resolveWorkspacePath('root-a', 'a/b/../../../etc/passwd', roots)).toEqual({
      ok: false,
      reason: 'path-traversal',
    });
  });

  it('rejects a traversal attempt disguised after legitimate-looking segments', () => {
    expect(resolveWorkspacePath('root-a', 'src/../../secret.env', roots)).toEqual({
      ok: false,
      reason: 'path-traversal',
    });
  });

  it('rejects an absolute path', () => {
    expect(resolveWorkspacePath('root-a', '/etc/passwd', roots)).toEqual({
      ok: false,
      reason: 'invalid-path',
    });
  });

  it('rejects a Windows-style backslash path', () => {
    expect(resolveWorkspacePath('root-a', 'a\\..\\..\\secret', roots)).toEqual({
      ok: false,
      reason: 'invalid-path',
    });
  });

  it('rejects a path containing a NUL byte', () => {
    expect(resolveWorkspacePath('root-a', 'a.ts\0.png', roots)).toEqual({
      ok: false,
      reason: 'invalid-path',
    });
  });
});

describe('resolveWorkspacePath — outside-workspace rejection', () => {
  it('rejects an unknown root id', () => {
    expect(resolveWorkspacePath('root-nonexistent', 'a.ts', roots)).toEqual({
      ok: false,
      reason: 'unknown-root',
    });
  });

  it('rejects when there are no known roots at all (e.g. no workspace open)', () => {
    expect(resolveWorkspacePath('root-a', 'a.ts', [])).toEqual({
      ok: false,
      reason: 'unknown-root',
    });
  });

  it('keeps roots isolated — a request against root-a never resolves into root-b', () => {
    const result = resolveWorkspacePath('root-a', 'a.ts', roots);
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.uri.startsWith('file:///Users/dev/project-a')).toBe(true);
      expect(result.uri.startsWith('file:///Users/dev/project-b')).toBe(false);
    }
  });
});

describe('splitNodeId', () => {
  it('splits a stable node id back into (rootId, relativePath)', () => {
    expect(splitNodeId('root-a:src/index.ts', roots)).toEqual({
      rootId: 'root-a',
      relativePath: 'src/index.ts',
    });
  });

  it('does not get confused by colons inside the root id itself (a real URI)', () => {
    const uriRoots: WorkspaceRootLookup[] = [
      { id: 'file:///Users/dev/project', uri: 'file:///Users/dev/project' },
    ];
    expect(splitNodeId('file:///Users/dev/project:src/a.ts', uriRoots)).toEqual({
      rootId: 'file:///Users/dev/project',
      relativePath: 'src/a.ts',
    });
  });

  it('does not false-positive when one root id is a textual prefix of another (no trailing colon match)', () => {
    const prefixRoots: WorkspaceRootLookup[] = [
      { id: 'file:///Users/dev/proj', uri: 'file:///Users/dev/proj' },
      { id: 'file:///Users/dev/proj-2', uri: 'file:///Users/dev/proj-2' },
    ];
    expect(splitNodeId('file:///Users/dev/proj-2:a.ts', prefixRoots)).toEqual({
      rootId: 'file:///Users/dev/proj-2',
      relativePath: 'a.ts',
    });
  });

  it('returns undefined for a node id matching no known root', () => {
    expect(splitNodeId('root-nonexistent:a.ts', roots)).toBeUndefined();
  });

  it('returns undefined for an empty list of known roots', () => {
    expect(splitNodeId('root-a:a.ts', [])).toBeUndefined();
  });
});
