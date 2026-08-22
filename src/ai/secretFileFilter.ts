/**
 * The safety boundary for source-code context (task section 14): even
 * though source files are only ever included when the user explicitly
 * opts in, a file that looks like it holds credentials must never be
 * eligible regardless — this is a hard filter applied before a file's
 * content is ever read, not merely an optimization.
 *
 * Matched against a file's basename only (never its full path or
 * content), and deliberately conservative — a false positive just means
 * one legitimate file doesn't get included as source context (the user
 * can still ask about it in plain metadata terms); a false negative means
 * a secret gets sent to a third-party API, which is the far worse outcome.
 */
const SECRET_FILENAME_PATTERNS: readonly RegExp[] = [
  /^\.env(\..+)?$/i,
  /\.pem$/i,
  /\.key$/i,
  /\.crt$/i,
  /\.cer$/i,
  /\.p12$/i,
  /\.pfx$/i,
  /^id_rsa/i,
  /^id_dsa/i,
  /^id_ecdsa/i,
  /^id_ed25519/i,
  /credential/i,
  /secret/i,
  /^\.npmrc$/i,
  /^\.netrc$/i,
  /^\.pgpass$/i,
  /service[-_]?account.*\.json$/i,
];

export function isLikelySecretFile(fileName: string): boolean {
  return SECRET_FILENAME_PATTERNS.some((pattern) => pattern.test(fileName));
}
