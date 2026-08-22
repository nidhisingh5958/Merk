import { describe, expect, it } from 'vitest';
import { detectFramework } from '../detectFramework';
import type { FrameworkDetectionContext } from '../detectors/types';
import { dirNode, fileNode, projectRoot } from './fixtures';
import { flattenNodes } from '../layerRoles';

function context(
  root: ReturnType<typeof projectRoot>,
  manifests: Record<string, string> = {},
): FrameworkDetectionContext {
  return {
    root,
    flatNodes: flattenNodes(root),
    manifestContent: (path) => manifests[path],
  };
}

describe('detectFramework', () => {
  it('detects Flutter from pubspec.yaml', () => {
    const root = projectRoot('root', [
      fileNode('1', 'pubspec.yaml', 'pubspec.yaml'),
      dirNode('2', 'lib', 'lib', [fileNode('3', 'main.dart', 'lib/main.dart')]),
    ]);
    expect(detectFramework(context(root)).framework).toBe('flutter');
  });

  it('detects React from a package.json "react" dependency', () => {
    const root = projectRoot('root', [fileNode('1', 'package.json', 'package.json')]);
    const result = detectFramework(
      context(root, { 'package.json': '{"dependencies":{"react":"^18.0.0"}}' }),
    );
    expect(result.framework).toBe('react');
  });

  it('detects Next.js from a "next" dependency, distinct from plain React', () => {
    const root = projectRoot('root', [fileNode('1', 'package.json', 'package.json')]);
    const result = detectFramework(
      context(root, { 'package.json': '{"dependencies":{"react":"^18.0.0","next":"^14.0.0"}}' }),
    );
    expect(result.framework).toBe('nextjs');
  });

  it('detects Next.js from next.config.js even without the dependency listed', () => {
    const root = projectRoot('root', [
      fileNode('1', 'package.json', 'package.json'),
      fileNode('2', 'next.config.js', 'next.config.js'),
    ]);
    const result = detectFramework(context(root, { 'package.json': '{"dependencies":{}}' }));
    expect(result.framework).toBe('nextjs');
  });

  it('falls back to plain Node when package.json has no react/next signal', () => {
    const root = projectRoot('root', [fileNode('1', 'package.json', 'package.json')]);
    const result = detectFramework(
      context(root, { 'package.json': '{"dependencies":{"express":"^4.0.0"}}' }),
    );
    expect(result.framework).toBe('node');
  });

  it('detects FastAPI from a requirements.txt mention', () => {
    const root = projectRoot('root', [fileNode('1', 'requirements.txt', 'requirements.txt')]);
    const result = detectFramework(
      context(root, { 'requirements.txt': 'fastapi==0.100.0\nuvicorn\n' }),
    );
    expect(result.framework).toBe('fastapi');
  });

  it('detects Django from manage.py alone', () => {
    const root = projectRoot('root', [fileNode('1', 'manage.py', 'manage.py')]);
    expect(detectFramework(context(root)).framework).toBe('django');
  });

  it('detects Django from a requirements.txt mention even without manage.py', () => {
    const root = projectRoot('root', [fileNode('1', 'requirements.txt', 'requirements.txt')]);
    const result = detectFramework(context(root, { 'requirements.txt': 'Django==4.2\n' }));
    expect(result.framework).toBe('django');
  });

  it('detects Spring from a pom.xml spring-boot mention', () => {
    const root = projectRoot('root', [fileNode('1', 'pom.xml', 'pom.xml')]);
    const result = detectFramework(
      context(root, { 'pom.xml': '<artifactId>spring-boot-starter-web</artifactId>' }),
    );
    expect(result.framework).toBe('spring');
  });

  it('detects Spring from build.gradle', () => {
    const root = projectRoot('root', [fileNode('1', 'build.gradle', 'build.gradle')]);
    const result = detectFramework(
      context(root, {
        'build.gradle': "implementation 'org.springframework.boot:spring-boot-starter'",
      }),
    );
    expect(result.framework).toBe('spring');
  });

  it('falls back to unknown with no evidence when nothing matches', () => {
    const root = projectRoot('root', [fileNode('1', 'README.md', 'README.md')]);
    const result = detectFramework(context(root));
    expect(result.framework).toBe('unknown');
    expect(result.evidence).toEqual([]);
  });

  it('prioritizes Flutter over an incidental package.json in the same root', () => {
    const root = projectRoot('root', [
      fileNode('1', 'pubspec.yaml', 'pubspec.yaml'),
      fileNode('2', 'package.json', 'package.json'),
    ]);
    const result = detectFramework(
      context(root, { 'package.json': '{"dependencies":{"react":"^18.0.0"}}' }),
    );
    expect(result.framework).toBe('flutter');
  });
});
