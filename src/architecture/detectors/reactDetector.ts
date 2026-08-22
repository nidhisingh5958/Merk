import {
  hasFileWithExtension,
  hasNamedDirectory,
  hasRootFile,
  manifestMentionsPackage,
  type FrameworkDetector,
} from './types';

/**
 * Covers both React and Next.js (task section 3 groups them as the same
 * "ecosystem," and Next.js *is* React underneath) — this one detector
 * distinguishes between them rather than needing a separate
 * nextjsDetector.ts, since a Next.js project would otherwise also match
 * every React signal below and the two would have to negotiate which one
 * wins.
 */
export const detectReact: FrameworkDetector = (context) => {
  const packageJson = context.manifestContent('package.json');
  if (!packageJson) {
    return undefined;
  }

  const isNext =
    manifestMentionsPackage(packageJson, 'next') ||
    hasRootFile(context, 'next.config.js') ||
    hasRootFile(context, 'next.config.ts') ||
    hasRootFile(context, 'next.config.mjs');
  const isReact = manifestMentionsPackage(packageJson, 'react');

  if (!isNext && !isReact) {
    return undefined;
  }

  const evidence = [{ description: 'package.json present', relatedPaths: ['package.json'] }];
  if (isNext) {
    evidence.push({ description: '"next" dependency or config file found', relatedPaths: [] });
  } else {
    evidence.push({ description: '"react" dependency found in package.json', relatedPaths: [] });
  }
  if (hasFileWithExtension(context, 'tsx') || hasFileWithExtension(context, 'jsx')) {
    evidence.push({ description: 'JSX/TSX source files present', relatedPaths: [] });
  }
  if (hasNamedDirectory(context, 'src')) {
    evidence.push({ description: 'src/ directory present', relatedPaths: ['src'] });
  }

  return { framework: isNext ? 'nextjs' : 'react', evidence };
};
