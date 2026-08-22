import type { FrameworkEvidence } from '../types';
import { hasRootFile, manifestMentionsPackage, type FrameworkDetector } from './types';

/** Django: manage.py at the workspace root is close to unambiguous by
 * itself; settings.py/urls.py (anywhere — Django apps nest them inside a
 * project-name subpackage) and a requirements/pyproject mention of django
 * corroborate. Runs before detectFastapi in detectFramework.ts's priority
 * order since a Django project's requirements.txt could plausibly also
 * mention other web libraries. */
export const detectDjango: FrameworkDetector = (context) => {
  const hasManagePy = hasRootFile(context, 'manage.py');
  const mentionsDjango =
    manifestMentionsDjango(context.manifestContent('requirements.txt')) ||
    manifestMentionsDjango(context.manifestContent('pyproject.toml'));

  if (!hasManagePy && !mentionsDjango) {
    return undefined;
  }

  const evidence: FrameworkEvidence[] = [];
  if (hasManagePy) {
    evidence.push({
      description: 'manage.py found at workspace root',
      relatedPaths: ['manage.py'],
    });
  }
  if (context.flatNodes.some((n) => n.type === 'file' && n.name === 'settings.py')) {
    evidence.push({ description: 'settings.py present', relatedPaths: [] });
  }
  if (context.flatNodes.some((n) => n.type === 'file' && n.name === 'urls.py')) {
    evidence.push({ description: 'urls.py present', relatedPaths: [] });
  }
  if (mentionsDjango) {
    evidence.push({ description: '"django" dependency found', relatedPaths: [] });
  }
  return { framework: 'django', evidence };
};

function manifestMentionsDjango(content: string | undefined): boolean {
  if (!content) {
    return false;
  }
  return /^\s*django\b/im.test(content) || manifestMentionsPackage(content, 'django');
}
