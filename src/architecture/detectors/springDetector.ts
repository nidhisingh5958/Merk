import { hasNamedDirectory, type FrameworkDetector } from './types';

/** Spring Boot: pom.xml or build.gradle[.kts] mentioning spring-boot/
 * springframework is the load-bearing signal — a bare src/main/java layout
 * alone is standard Maven/Gradle convention for any Java project, not
 * Spring specifically, so it only ever corroborates. */
export const detectSpring: FrameworkDetector = (context) => {
  const pomXml = context.manifestContent('pom.xml');
  const buildGradle =
    context.manifestContent('build.gradle') ?? context.manifestContent('build.gradle.kts');

  const mentionsSpring =
    (pomXml && /spring-boot|springframework/i.test(pomXml)) ||
    (buildGradle && /spring-boot|springframework/i.test(buildGradle));

  if (!mentionsSpring) {
    return undefined;
  }

  const evidence = [
    {
      description: `"spring-boot"/"springframework" dependency found in ${pomXml ? 'pom.xml' : 'build.gradle'}`,
      relatedPaths: [pomXml ? 'pom.xml' : 'build.gradle'],
    },
  ];
  if (hasNamedDirectory(context, 'java')) {
    evidence.push({
      description: 'src/main/java-style directory layout present',
      relatedPaths: [],
    });
  }
  return { framework: 'spring', evidence };
};
