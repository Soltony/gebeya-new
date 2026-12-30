import { X509Certificate } from 'node:crypto';
import tls from 'node:tls';
import { describe, expect, it } from 'vitest';
import { trustSystemCertificates } from './system-certificates.js';

const fingerprints = (certificates: string[]) =>
  certificates.map((pem) => new X509Certificate(pem).fingerprint256);

describe('trustSystemCertificates', () => {
  it("adds this machine's certificates and keeps Node's own", () => {
    const wanted = [...tls.getCACertificates('bundled'), ...tls.getCACertificates('system')];

    trustSystemCertificates();

    const trusted = new Set(fingerprints(tls.getCACertificates('default')));
    expect(fingerprints(wanted).filter((one) => !trusted.has(one))).toEqual([]);
  });
});
