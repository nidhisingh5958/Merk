import { describe, expect, it } from 'vitest';
import { findFileNamingMatches } from '../fileNamingEvidence';
import { dirNode, fileNode, projectRoot } from './fixtures';
import { flattenNodes } from '../layerRoles';

describe('findFileNamingMatches', () => {
  it('matches AuthViewModel, UserRepository, AuthController, PaymentService by suffix', () => {
    const root = projectRoot('root', [
      fileNode('1', 'AuthViewModel.dart', 'AuthViewModel.dart'),
      fileNode('2', 'UserRepository.ts', 'UserRepository.ts'),
      fileNode('3', 'AuthController.ts', 'AuthController.ts'),
      fileNode('4', 'PaymentService.ts', 'PaymentService.ts'),
    ]);
    const matches = findFileNamingMatches(flattenNodes(root));
    const rolesByFile = new Map(matches.map((m) => [m.node.name, m.role]));
    expect(rolesByFile.get('AuthViewModel.dart')).toBe('viewmodels');
    expect(rolesByFile.get('UserRepository.ts')).toBe('repositories');
    expect(rolesByFile.get('AuthController.ts')).toBe('controllers');
    expect(rolesByFile.get('PaymentService.ts')).toBe('services');
  });

  it('matches separator-delimited variants (snake_case, kebab-case)', () => {
    const root = projectRoot('root', [
      fileNode('1', 'auth_view_model.dart', 'auth_view_model.dart'),
      fileNode('2', 'auth-controller.ts', 'auth-controller.ts'),
    ]);
    const matches = findFileNamingMatches(flattenNodes(root));
    expect(matches.map((m) => m.role).sort()).toEqual(['controllers', 'viewmodels']);
  });

  it('does not match unrelated files', () => {
    const root = projectRoot('root', [fileNode('1', 'index.ts', 'index.ts')]);
    expect(findFileNamingMatches(flattenNodes(root))).toEqual([]);
  });

  it('excludes common false positives for the "port" suffix', () => {
    const root = projectRoot('root', [
      fileNode('1', 'import.ts', 'import.ts'),
      fileNode('2', 'report.ts', 'report.ts'),
      fileNode('3', 'AuthPort.ts', 'AuthPort.ts'),
    ]);
    const matches = findFileNamingMatches(flattenNodes(root));
    expect(matches.map((m) => m.node.name)).toEqual(['AuthPort.ts']);
  });

  it('ignores directories', () => {
    const root = projectRoot('root', [dirNode('1', 'services', 'services')]);
    expect(findFileNamingMatches(flattenNodes(root))).toEqual([]);
  });
});
