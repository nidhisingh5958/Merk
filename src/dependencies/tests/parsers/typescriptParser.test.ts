import { describe, expect, it } from 'vitest';
import { parseTypeScript } from '../../parsers/typescriptParser';

function parse(content: string, path = 'src/a.ts') {
  return parseTypeScript({ path, content });
}

describe('parseTypeScript', () => {
  it('extracts a default relative import', () => {
    const result = parse(`import x from "./x";`);
    expect(result).toEqual([{ specifier: './x', kind: 'import', line: 1 }]);
  });

  it('extracts a named import', () => {
    const result = parse(`import { x } from "./x";`);
    expect(result).toEqual([{ specifier: './x', kind: 'import', line: 1 }]);
  });

  it('extracts a namespace import', () => {
    const result = parse(`import * as x from "./x";`);
    expect(result).toEqual([{ specifier: './x', kind: 'import', line: 1 }]);
  });

  it('extracts a side-effect-only import', () => {
    const result = parse(`import "./x";`);
    expect(result).toEqual([{ specifier: './x', kind: 'import', line: 1 }]);
  });

  it('extracts a re-export', () => {
    const result = parse(`export { x } from "./x";`);
    expect(result).toEqual([{ specifier: './x', kind: 'export', line: 1 }]);

    const wildcard = parse(`export * from "./y";`);
    expect(wildcard).toEqual([{ specifier: './y', kind: 'export', line: 1 }]);
  });

  it('extracts a require() call', () => {
    const result = parse(`const x = require("./x");`, 'src/a.js');
    expect(result).toEqual([{ specifier: './x', kind: 'require', line: 1 }]);
  });

  it('does not record a require() call whose argument is not a string literal', () => {
    const result = parse(`const name = "./x";\nconst x = require(name);`, 'src/a.js');
    expect(result).toEqual([]);
  });

  it('extracts import x = require(...)', () => {
    const result = parse(`import x = require("./x");`);
    expect(result).toEqual([{ specifier: './x', kind: 'require', line: 1 }]);
  });

  it('extracts a dynamic import()', () => {
    const result = parse(`const load = () => import("./x");`);
    expect(result).toEqual([{ specifier: './x', kind: 'import', line: 1 }]);
  });

  it('leaves an external (bare) package specifier untouched, as a normal parsed import', () => {
    const result = parse(`import { useState } from "react";`);
    expect(result).toEqual([{ specifier: 'react', kind: 'import', line: 1 }]);
  });

  it('reports correct line numbers across multiple statements', () => {
    const result = parse(
      ['import a from "./a";', 'import b from "./b";', '', 'import c from "./c";'].join('\n'),
    );
    expect(result.map((r) => r.line)).toEqual([1, 2, 4]);
  });

  it('does not pick up specifiers from comments or string values', () => {
    const result = parse(
      [
        '// import fake from "./not-real";',
        '/* import alsoFake from "./also-not-real"; */',
        'const s = "import literal from \'./still-not-real\'";',
        'import real from "./real";',
      ].join('\n'),
    );
    expect(result).toEqual([{ specifier: './real', kind: 'import', line: 4 }]);
  });

  it('parses .tsx and .jsx without throwing', () => {
    expect(() =>
      parse(`import x from "./x";\nconst el = <div>{x}</div>;`, 'src/a.tsx'),
    ).not.toThrow();
    expect(() =>
      parse(`import x from "./x";\nconst el = <div>{x}</div>;`, 'src/a.jsx'),
    ).not.toThrow();
  });
});
