import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';

export interface GeneratedSshKeypair {
  algorithm: 'ed25519' | 'rsa';
  comment: string;
  publicKeyOpenSsh: string;
  privateKeyPem: string;
  fingerprintSha256: string;
}

/**
 * Encodes a length-prefixed binary string as defined by RFC 4251 (SSH wire format).
 */
function encodeSshBuffer(buf: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(buf.length, 0);
  return Buffer.concat([len, buf]);
}

function encodeSshString(str: string): Buffer {
  return encodeSshBuffer(Buffer.from(str, 'utf8'));
}

/**
 * Encodes an unsigned big-endian integer as an SSH mpint (prepending 0x00 if MSB is set).
 */
function encodeSshMpint(buf: Buffer): Buffer {
  let start = 0;
  while (start < buf.length - 1 && buf[start] === 0) start++;
  const trimmed = buf.subarray(start);
  if (trimmed.length === 0) return encodeSshBuffer(Buffer.alloc(0));
  if ((trimmed[0] & 0x80) !== 0) {
    return encodeSshBuffer(Buffer.concat([Buffer.from([0x00]), trimmed]));
  }
  return encodeSshBuffer(trimmed);
}

/**
 * Generates a real cryptographic Ed25519 or RSA-4096 SSH keypair in memory.
 * Private keys are NEVER persisted on the server; the user downloads or saves them locally.
 */
export function generateSshKeypair(
  algorithm: 'ed25519' | 'rsa',
  rawComment: string
): GeneratedSshKeypair {
  const safeComment =
    rawComment
      .replace(/[\r\n\t]/g, ' ')
      .replace(/[^\x20-\x7E]/g, '')
      .trim()
      .slice(0, 120) || 'gitdrasil@local';

  if (algorithm === 'ed25519') {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    // SPKI DER for Ed25519 ends with the raw 32-byte public key
    const spkiDer = publicKey.export({ type: 'spki', format: 'der' }) as Buffer;
    const rawPubKey = spkiDer.subarray(spkiDer.length - 32);

    const wireBlob = Buffer.concat([
      encodeSshString('ssh-ed25519'),
      encodeSshBuffer(rawPubKey),
    ]);
    const fingerprintSha256 = `SHA256:${crypto
      .createHash('sha256')
      .update(wireBlob)
      .digest('base64')
      .replace(/=+$/, '')}`;

    const publicKeyOpenSsh = `ssh-ed25519 ${wireBlob.toString('base64')} ${safeComment}`;
    const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

    return {
      algorithm: 'ed25519',
      comment: safeComment,
      publicKeyOpenSsh,
      privateKeyPem,
      fingerprintSha256,
    };
  }

  // RSA 4096
  const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
    modulusLength: 4096,
  });
  const jwk = publicKey.export({ format: 'jwk' }) as { n?: string; e?: string };
  if (!jwk.n || !jwk.e) {
    throw new Error('Failed to export RSA public key parameters.');
  }
  const eBuf = Buffer.from(jwk.e, 'base64url');
  const nBuf = Buffer.from(jwk.n, 'base64url');

  const wireBlob = Buffer.concat([
    encodeSshString('ssh-rsa'),
    encodeSshMpint(eBuf),
    encodeSshMpint(nBuf),
  ]);
  const fingerprintSha256 = `SHA256:${crypto
    .createHash('sha256')
    .update(wireBlob)
    .digest('base64')
    .replace(/=+$/, '')}`;

  const publicKeyOpenSsh = `ssh-rsa ${wireBlob.toString('base64')} ${safeComment}`;
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();

  return {
    algorithm: 'rsa',
    comment: safeComment,
    publicKeyOpenSsh,
    privateKeyPem,
    fingerprintSha256,
  };
}

/**
 * Validates that an OpenSSH public key string has a supported key type and valid base64 payload.
 */
export function validateOpenSshPublicKey(rawKey: string): string | null {
  const trimmed = rawKey.trim();
  if (!trimmed || trimmed.length > 4096 || /[\r\n]/.test(trimmed)) return null;
  const parts = trimmed.split(/\s+/);
  if (parts.length < 2) return null;
  const [keyType, keyData] = parts;
  const allowedTypes = new Set([
    'ssh-ed25519',
    'ssh-rsa',
    'ecdsa-sha2-nistp256',
    'ecdsa-sha2-nistp384',
    'ecdsa-sha2-nistp521',
    'sk-ssh-ed25519@openssh.com',
  ]);
  if (!allowedTypes.has(keyType)) return null;
  if (!/^[A-Za-z0-9+/=]{32,}$/.test(keyData)) return null;
  return trimmed;
}

/**
 * Checks whether an IPv4 or IPv6 address belongs to a loopback, private, link-local,
 * or non-routable range (prevents SSRF against cloud metadata and internal networks).
 */
export function isPrivateOrReservedIp(ip: string): boolean {
  const clean = ip.replace(/^::ffff:/i, '');
  const version = net.isIP(clean);
  if (version === 4) {
    const octets = clean.split('.').map((n) => Number.parseInt(n, 10));
    if (octets.length !== 4 || octets.some((o) => Number.isNaN(o))) return true;
    const [a, b] = octets;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / cloud metadata 169.254.169.254
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    if (a >= 224) return true; // multicast / reserved
    return false;
  }
  if (version === 6) {
    const lower = clean.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true; // ULA
    if (lower.startsWith('fe80') || lower.startsWith('fe9') || lower.startsWith('fea') || lower.startsWith('feb')) {
      return true; // link-local
    }
    return false;
  }
  return true;
}

/**
 * Validates that a user- or env-supplied URL is a public HTTPS endpoint (blocks SSRF).
 */
export async function assertSafePublicHttpsUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error('Invalid URL format.');
  }

  if (parsed.protocol !== 'https:') {
    throw new Error('Only HTTPS URLs are permitted for remote Git/OAuth connections.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('Embedded credentials in URLs are not allowed. Use OAuth or SSH instead.');
  }

  const host = parsed.hostname.toLowerCase();
  if (
    !host ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host === 'metadata.google.internal'
  ) {
    throw new Error('Localhost and internal hostnames are blocked for security.');
  }

  if (net.isIP(host)) {
    if (isPrivateOrReservedIp(host)) {
      throw new Error('Private and link-local IP addresses are not permitted.');
    }
    return parsed;
  }

  // Resolve DNS to block hostnames pointing to private/metadata IPs
  try {
    const records = await dns.lookup(host, { all: true });
    if (records.length === 0) {
      throw new Error(`Could not resolve hostname "${host}".`);
    }
    for (const rec of records) {
      if (isPrivateOrReservedIp(rec.address)) {
        throw new Error(`Hostname "${host}" resolves to a private or reserved network address.`);
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('private or reserved')) throw err;
    throw new Error(`Unable to verify remote host "${host}".`);
  }

  return parsed;
}
