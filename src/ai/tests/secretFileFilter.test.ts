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
    expect(isLikelySecretFile('cert.cer')).toBe(true);
    expect(isLikelySecretFile('keystore.p12')).toBe(true);
    expect(isLikelySecretFile('keystore.pfx')).toBe(true);
    expect(isLikelySecretFile('id_rsa')).toBe(true);
    expect(isLikelySecretFile('id_dsa')).toBe(true);
    expect(isLikelySecretFile('id_ecdsa')).toBe(true);
    expect(isLikelySecretFile('id_ed25519.pub')).toBe(true);
  });

  it('flags files with "credential" or "secret" in the name', () => {
    expect(isLikelySecretFile('aws-credentials.json')).toBe(true);
    expect(isLikelySecretFile('secrets.yaml')).toBe(true);
    expect(isLikelySecretFile('my-secret-config.ts')).toBe(true);
  });

  it('flags npm/netrc/pgpass auth files', () => {
    expect(isLikelySecretFile('.npmrc')).toBe(true);
    expect(isLikelySecretFile('.netrc')).toBe(true);
    expect(isLikelySecretFile('.pgpass')).toBe(true);
  });

  it('flags GCP-style service account key files regardless of separator', () => {
    expect(isLikelySecretFile('service-account.json')).toBe(true);
    expect(isLikelySecretFile('service_account.json')).toBe(true);
    expect(isLikelySecretFile('serviceaccount.json')).toBe(true);
    expect(isLikelySecretFile('my-service-account-key.json')).toBe(true);
  });

  it('does not flag ordinary source files', () => {
    expect(isLikelySecretFile('AuthService.ts')).toBe(false);
    expect(isLikelySecretFile('index.ts')).toBe(false);
    expect(isLikelySecretFile('package.json')).toBe(false);
    expect(isLikelySecretFile('README.md')).toBe(false);
  });
});
