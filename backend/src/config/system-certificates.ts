import tls from 'node:tls';

/**
 * Makes outgoing TLS accept the certificates this machine trusts, besides
 * Node's own list. Needed where security software or a company proxy opens HTTPS
 * traffic and signs it again: calls then fail with SELF_SIGNED_CERT_IN_CHAIN.
 * Certificates are still checked.
 *
 * This is Node's own NODE_USE_SYSTEM_CA=1, which Node only reads when the process
 * starts: too early to see it in the .env file.
 */
export function trustSystemCertificates(): void {
  tls.setDefaultCACertificates([
    ...tls.getCACertificates('default'),
    ...tls.getCACertificates('system'),
  ]);
}
