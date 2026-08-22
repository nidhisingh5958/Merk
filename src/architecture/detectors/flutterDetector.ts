import {
  hasFileWithExtension,
  hasNamedDirectory,
  hasRootFile,
  type FrameworkDetector,
} from './types';

/** Flutter: pubspec.yaml is close to unambiguous on its own (no other
 * ecosystem in this list uses that filename) — lib/ and .dart files are
 * corroborating rather than load-bearing. */
export const detectFlutter: FrameworkDetector = (context) => {
  const hasPubspec = hasRootFile(context, 'pubspec.yaml');
  if (!hasPubspec) {
    return undefined;
  }
  const evidence = [
    { description: 'pubspec.yaml found at workspace root', relatedPaths: ['pubspec.yaml'] },
  ];
  if (hasNamedDirectory(context, 'lib')) {
    evidence.push({ description: 'lib/ directory present', relatedPaths: ['lib'] });
  }
  if (hasFileWithExtension(context, 'dart')) {
    evidence.push({ description: 'Dart source files present', relatedPaths: [] });
  }
  return { framework: 'flutter', evidence };
};
