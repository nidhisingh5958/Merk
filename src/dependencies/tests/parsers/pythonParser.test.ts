import { describe, expect, it } from 'vitest';
import { parsePython } from '../../parsers/pythonParser';

function parse(content: string, path = 'pkg/a.py') {
  return parsePython({ path, content });
}

describe('parsePython', () => {
  it('extracts a plain absolute import', () => {
    const result = parse('import module');
    expect(result).toEqual([{ specifier: 'module', kind: 'import', line: 1, relativeLevel: 0 }]);
  });

  it('extracts a dotted absolute import', () => {
    const result = parse('import pkg.sub.module');
    expect(result).toEqual([
      { specifier: 'pkg.sub.module', kind: 'import', line: 1, relativeLevel: 0 },
    ]);
  });

  it('splits a comma-separated bare import list into separate entries', () => {
    const result = parse('import os, sys, json');
    expect(result.map((r) => r.specifier)).toEqual(['os', 'sys', 'json']);
  });

  it('strips an "as" alias from a bare import', () => {
    const result = parse('import numpy as np');
    expect(result).toEqual([{ specifier: 'numpy', kind: 'import', line: 1, relativeLevel: 0 }]);
  });

  it('strips "as" aliases from every entry in a comma-separated import list', () => {
    const result = parse('import numpy as np, pandas as pd');
    expect(result.map((r) => r.specifier)).toEqual(['numpy', 'pandas']);
  });

  it('extracts a from-import with an absolute module', () => {
    const result = parse('from module import something');
    expect(result).toEqual([{ specifier: 'module', kind: 'import', line: 1, relativeLevel: 0 }]);
  });

  it('extracts a single-dot relative from-import', () => {
    const result = parse('from .module import something');
    expect(result).toEqual([{ specifier: '.module', kind: 'import', line: 1, relativeLevel: 1 }]);
  });

  it('extracts a double-dot (parent) relative from-import', () => {
    const result = parse('from ..module import something');
    expect(result).toEqual([{ specifier: '..module', kind: 'import', line: 1, relativeLevel: 2 }]);
  });

  it('extracts a bare-dot relative from-import with no module name', () => {
    const result = parse('from . import something');
    expect(result).toEqual([{ specifier: '.', kind: 'import', line: 1, relativeLevel: 1 }]);
  });

  it('does not choke on a multi-line parenthesized import list', () => {
    const result = parse(['from module import (', '    a,', '    b,', '    c,', ')'].join('\n'));
    expect(result).toEqual([{ specifier: 'module', kind: 'import', line: 1, relativeLevel: 0 }]);
  });

  it('ignores a trailing comment', () => {
    const result = parse('import module  # noqa: F401');
    expect(result).toEqual([{ specifier: 'module', kind: 'import', line: 1, relativeLevel: 0 }]);
  });

  it('does not match "import" or "from" as part of another identifier', () => {
    expect(parse('important = 5')).toEqual([]);
    expect(parse('fromage = "cheese"')).toEqual([]);
  });

  it('ignores a fully commented-out import line', () => {
    expect(parse('# import module')).toEqual([]);
  });

  it('records external/unresolvable-looking specifiers exactly like any other absolute import', () => {
    const result = parse('import numpy');
    expect(result).toEqual([{ specifier: 'numpy', kind: 'import', line: 1, relativeLevel: 0 }]);
  });
});
