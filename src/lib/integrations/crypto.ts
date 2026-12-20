import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * AES-256-GCM encryption for integration credentials.
 * The key comes from JARVIS_ENCRYPTION_KEY or a local key file that is
 * gitignored - tokens are never stored in plaintext.
 */

const KEY_FILE = path.join(process.cwd(), '.jarvis', 'integration.key');

function loadKey(): Buffer {
  const fromEnv = process.env.JARVIS_ENCRYPTION_KEY;
  if (fromEnv && fromEnv.length >= 32) {
    return crypto.createHash('sha256').update(fromEnv).digest();
  }
  try {
    const existing = fs.readFileSync(KEY_FILE, 'utf8').trim();
    if (existing.length >= 32) return crypto.createHash('sha256').update(existing).digest();
  } catch {
    /* create below */
  }
  const generated = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(KEY_FILE), { recursive: true });
  fs.writeFileSync(KEY_FILE, generated, { mode: 0o600 });
  return crypto.createHash('sha256').update(generated).digest();
}

let cachedKey: Buffer | null = null;
function key(): Buffer {
  if (!cachedKey) cachedKey = loadKey();
  return cachedKey;
}

export function encryptSecret(plaintext: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key(), iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `v1:${iv.toString('base64')}:${tag.toString('base64')}:${encrypted.toString('base64')}`;
}

export function decryptSecret(payload: string): string {
  const parts = String(payload || '').split(':');
  if (parts.length !== 4 || parts[0] !== 'v1') throw new Error('Malformed encrypted value.');
  const [, ivB64, tagB64, dataB64] = parts;
  const decipher = crypto.createDecipheriv('aes-256-gcm', key(), Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
}

/** Redact anything that looks like a credential before logging. */
export function redactForLog(value: string): string {
  return String(value || '')
    .replace(/([A-Za-z0-9_-]{4})[A-Za-z0-9_-]{12,}/g, '$1…redacted')
    .slice(0, 300);
}
