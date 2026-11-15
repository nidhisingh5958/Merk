import { describe, expect, it } from 'vitest';
import { parseDart } from '../../parsers/dartParser';

function parse(content: string, path = 'lib/a.dart') {
  return parseDart({ path, content });
}

describe('parseDart', () => {
  it('extracts a relative import', () => {
    const result = parse(`import 'b.dart';`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'import', line: 1 }]);
  });

  it('extracts a relative import that goes up a directory', () => {
    const result = parse(`import '../models/user.dart';`);
    expect(result).toEqual([{ specifier: '../models/user.dart', kind: 'import', line: 1 }]);
  });

  it('extracts a package: import', () => {
    const result = parse(`import 'package:flutter/material.dart';`);
    expect(result).toEqual([
      { specifier: 'package:flutter/material.dart', kind: 'import', line: 1 },
    ]);
  });

  it('extracts an export directive', () => {
    const result = parse(`export 'b.dart';`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'export', line: 1 }]);
  });

  it('extracts a part directive', () => {
    const result = parse(`part 'b.dart';`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'part', line: 1 }]);
  });

  it('ignores show/hide/as clauses and still extracts the specifier', () => {
    const result = parse(`import 'b.dart' as b show Foo hide Bar;`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'import', line: 1 }]);
  });

  it('skips a license header block comment and still finds imports after it', () => {
    const result = parse(
      ['/*', ' * Copyright notice', ' */', "import 'a.dart';", "import 'b.dart';"].join('\n'),
    );
    expect(result.map((r) => r.specifier)).toEqual(['a.dart', 'b.dart']);
    expect(result[0].line).toBe(4);
  });

  it('skips line comments and a leading library directive', () => {
    const result = parse(['// A doc comment', 'library my_lib;', "import 'a.dart';"].join('\n'));
    expect(result).toEqual([{ specifier: 'a.dart', kind: 'import', line: 3 }]);
  });

  it('skips a leading "part of" directive without leaving the prologue', () => {
    const result = parse(["part of 'my_lib.dart';", "import 'a.dart';"].join('\n'));
    expect(result).toEqual([{ specifier: 'a.dart', kind: 'import', line: 2 }]);
  });

  it('extracts a double-quoted import identically to a single-quoted one', () => {
    const result = parse(`import "b.dart";`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'import', line: 1 }]);
  });

  it('extracts a raw-string import (r-prefixed)', () => {
    const result = parse(`import r'b.dart';`);
    expect(result).toEqual([{ specifier: 'b.dart', kind: 'import', line: 1 }]);
  });

  it('stops scanning once it leaves the directive prologue', () => {
    const result = parse(
      ["import 'a.dart';", 'void main() {}', "import 'not-a-real-directive.dart';"].join('\n'),
    );
    expect(result).toEqual([{ specifier: 'a.dart', kind: 'import', line: 1 }]);
  });

  it('returns nothing for a file with no directives', () => {
    expect(parse('void main() {}')).toEqual([]);
  });
});
