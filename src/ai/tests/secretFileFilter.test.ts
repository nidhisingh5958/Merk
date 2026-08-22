import { describe, expect, it } from 'vitest';
import { isLikelySecretFile } from '../secretFileFilter';

describe('isLikelySecretFile', () => {
  it('flags .env and .env.* files', () => {
    expect(isLikelySecretFile('.env')).toBe(true);
    expect(isLikelySecretFile('.env.local')).toBe(true);
    expect(isLikelySecretFile('.env.production')).toBe(true);
  });

  it('flags private key and certificate files', () => {
    expect(isLikelySecretFile('server.pem')).toBe(true);
    expect(isLikelySecretFile('private.key')).toBe(true);
    expect(isLikelySecretFile('cert.crt')).toBe(true);
    expect(isLikelySecretFile('keystore.p12')).toBe(true);
    expect(isLikelySecretFile('id_rsa')).toBe(true);
    expect(isLikelySecretFile('id_ed25519.pub')).toBe(true);
  });

  it('flags files with "credential" or "secret" in the name', () => {
    expect(isLikelySecretFile('aws-credentials.json')).toBe(true);
    expect(isLikelySecretFile('secrets.yaml')).toBe(true);
    expect(isLikelySecretFile('my-secret-config.ts')).toBe(true);
  });

  it('flags npm/netrc auth files', () => {
    expect(isLikelySecretFile('.npmrc')).toBe(true);
    expect(isLikelySecretFile('.netrc')).toBe(true);
  });

  it('does not flag ordinary source files', () => {
    expect(isLikelySecretFile('AuthService.ts')).toBe(false);
    expect(isLikelySecretFile('index.ts')).toBe(false);
    expect(isLikelySecretFile('package.json')).toBe(false);
    expect(isLikelySecretFile('README.md')).toBe(false);
  });
});
