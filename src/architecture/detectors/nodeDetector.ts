import type { FrameworkDetector } from './types';

/**
 * Plain Node.js fallback: package.json exists, but nothing more specific
 * (React/Next.js) matched. Deliberately runs *after* detectReact in
 * detectFramework.ts's priority order — a React project's package.json
 * would otherwise satisfy this just as well, and "Node.js" is a strictly
 * weaker/less useful classification than "React" when both are true.
 */
export const detectNode: FrameworkDetector = (context) => {
  const packageJson = context.manifestContent('package.json');
  if (!packageJson) {
    return undefined;
  }
  return {
    framework: 'node',
    evidence: [
      { description: 'package.json present at workspace root', relatedPaths: ['package.json'] },
    ],
  };
};
