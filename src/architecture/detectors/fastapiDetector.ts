import type { FrameworkEvidence } from '../types';
import { hasRootFile, manifestMentionsPackage, type FrameworkDetector } from './types';

/** FastAPI: requirements.txt or pyproject.toml mentioning "fastapi" is the
 * load-bearing signal; main.py and a routers/ directory (a very common
 * FastAPI convention) corroborate but aren't required on their own — a
 * bare main.py is too weak a signal by itself (plenty of non-FastAPI
 * Python projects have one). */
export const detectFastapi: FrameworkDetector = (context) => {
  const requirements = context.manifestContent('requirements.txt');
  const pyproject = context.manifestContent('pyproject.toml');
  const mentionsFastapi =
    (requirements &&
      (/^\s*fastapi\b/im.test(requirements) || manifestMentionsPackage(requirements, 'fastapi'))) ||
    (pyproject && manifestMentionsPackage(pyproject, 'fastapi'));

  if (!mentionsFastapi) {
    return undefined;
  }

  const evidence: FrameworkEvidence[] = [
    { description: '"fastapi" dependency found', relatedPaths: [] },
  ];
  if (hasRootFile(context, 'main.py')) {
    evidence.push({ description: 'main.py present at workspace root', relatedPaths: ['main.py'] });
  }
  if (context.flatNodes.some((n) => n.type === 'directory' && n.name === 'routers')) {
    evidence.push({ description: 'routers/ directory present', relatedPaths: [] });
  }
  return { framework: 'fastapi', evidence };
};
