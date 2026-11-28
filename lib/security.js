import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';

export const isUuid = value => typeof value === 'string' && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
export const opaque = () => randomBytes(32).toString('base64url');
export const digest = text => createHash('sha256').update(text).digest('hex');
export function equalSecret(candidate, secret) {
  return typeof candidate === 'string' && typeof secret === 'string' && secret.length >= 43 &&
    timingSafeEqual(Buffer.from(digest(candidate)), Buffer.from(digest(secret)));
}

export function protect(key) {
  if (!/^[0-9a-f]{64}$/i.test(key ?? '')) throw new Error('Missing encryption key');
  const material = Buffer.from(key, 'hex');
  return {
    seal(value, binding) {
      const iv = randomBytes(12);
      const cipher = createCipheriv('aes-256-gcm', material, iv);
      cipher.setAAD(Buffer.from(binding));
      const ciphertext = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
      return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString('base64url');
    },
    open(value, binding) {
      const bytes = Buffer.from(value, 'base64url');
      const decipher = createDecipheriv('aes-256-gcm', material, bytes.subarray(0, 12));
      decipher.setAAD(Buffer.from(binding));
      decipher.setAuthTag(bytes.subarray(12, 28));
      return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString('utf8');
    },
  };
}

export class AppError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

export function redact(text, max = 1500) {
  return String(text ?? '').slice(0,max)
    .replace(/\bsk-(?:proj-)?[a-zA-Z0-9_-]{15,}\b/g, '[credential removed]')
    .replace(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi, '[email removed]')
    .replace(/(?:\+?\d[\d ().-]{7,}\d)/g, value => value.replace(/\D/g,'').length >= 10 ? '[number removed]' : value);
}
