import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';

const CONFIG_DIR = path.join(os.homedir(), '.mdpin');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');
const KEY_FILE = path.join(CONFIG_DIR, '.key');

async function getOrCreateEncryptionKey() {
  await fs.mkdir(CONFIG_DIR, { recursive: true });
  try {
    const hex = (await fs.readFile(KEY_FILE, 'utf8')).trim();
    if (hex.length === 64) {
      return Buffer.from(hex, 'hex');
    }
  } catch {
    // Generate a new random 256-bit key
  }
  const key = crypto.randomBytes(32);
  await fs.writeFile(KEY_FILE, key.toString('hex'), { mode: 0o600 });
  return key;
}

export async function encryptSecret(plainText) {
  const value = String(plainText || '');
  if (!value) return '';
  const key = await getOrCreateEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export async function decryptSecret(payload) {
  const raw = String(payload || '');
  if (!raw) return '';
  if (!raw.startsWith('enc:v1:')) {
    // Backward compatibility with legacy plaintext entries
    return raw;
  }
  const parts = raw.split(':');
  if (parts.length !== 5) return '';
  const [, , ivHex, tagHex, dataHex] = parts;
  const key = await getOrCreateEncryptionKey();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function normalizeRepoSlug(input, provider = 'cnb') {
  const raw = String(input || '').trim();
  if (!raw) return '';
  const stripped = raw
    .replace(/^https?:\/\/(www\.)?(cnb\.cool|github\.com)\//i, '')
    .replace(/\.git$/i, '')
    .replace(/\/+$/, '');
  if (provider === 'github') {
    return stripped.split('/').slice(0, 2).join('/');
  }
  return stripped;
}

export async function loadAppConfig() {
  try {
    const raw = await fs.readFile(CONFIG_FILE, 'utf8');
    const parsed = JSON.parse(raw);
    const provider = parsed.remote?.provider === 'github' ? 'github' : 'cnb';
    const rawToken = parsed.remote?.tokenEncrypted || parsed.remote?.token || parsed.cnb?.token || '';
    const token = await decryptSecret(rawToken);
    const repo = normalizeRepoSlug(parsed.remote?.repo || parsed.cnb?.repoUrl || '', provider);
    const branch = parsed.remote?.branch || parsed.cnb?.branch || 'main';

    return {
      alwaysOnTop: Boolean(parsed.alwaysOnTop),
      opacity: typeof parsed.opacity === 'number' ? parsed.opacity : 1,
      remote: {
        provider,
        repo,
        branch,
        token,
        basePath: String(parsed.remote?.basePath || '').replace(/^\/+|\/+$/g, ''),
        authorName: parsed.remote?.authorName || parsed.cnb?.authorName || 'MdPin User',
        authorEmail: parsed.remote?.authorEmail || parsed.cnb?.authorEmail || 'mdpin@local',
      },
    };
  } catch {
    return {
      alwaysOnTop: false,
      opacity: 1,
      remote: {
        provider: 'cnb',
        repo: '',
        branch: 'main',
        token: '',
        basePath: '',
        authorName: 'MdPin User',
        authorEmail: 'mdpin@local',
      },
    };
  }
}

export async function saveAppConfig(partial) {
  const current = await loadAppConfig();
  const nextProvider = partial.remote?.provider === 'github'
    ? 'github'
    : partial.remote?.provider === 'cnb'
      ? 'cnb'
      : current.remote.provider;

  const nextToken = partial.remote?.clearToken
    ? ''
    : (typeof partial.remote?.token === 'string' && partial.remote.token.trim() !== '')
      ? partial.remote.token.trim()
      : current.remote.token;

  const nextRemote = {
    provider: nextProvider,
    repo: partial.remote?.repo !== undefined
      ? normalizeRepoSlug(partial.remote.repo, nextProvider)
      : current.remote.repo,
    branch: partial.remote?.branch?.trim() || current.remote.branch || 'main',
    token: nextToken,
    basePath: partial.remote?.basePath !== undefined
      ? String(partial.remote.basePath).replace(/^\/+|\/+$/g, '')
      : current.remote.basePath,
    authorName: partial.remote?.authorName?.trim() || current.remote.authorName || 'MdPin User',
    authorEmail: partial.remote?.authorEmail?.trim() || current.remote.authorEmail || 'mdpin@local',
  };

  const next = {
    alwaysOnTop: typeof partial.alwaysOnTop === 'boolean' ? partial.alwaysOnTop : current.alwaysOnTop,
    opacity: typeof partial.opacity === 'number'
      ? Math.max(0.45, Math.min(1, partial.opacity))
      : current.opacity,
    remote: nextRemote,
  };

  const diskPayload = {
    alwaysOnTop: next.alwaysOnTop,
    opacity: next.opacity,
    remote: {
      provider: next.remote.provider,
      repo: next.remote.repo,
      branch: next.remote.branch,
      basePath: next.remote.basePath,
      authorName: next.remote.authorName,
      authorEmail: next.remote.authorEmail,
      tokenEncrypted: next.remote.token ? await encryptSecret(next.remote.token) : '',
    },
  };

  await fs.mkdir(CONFIG_DIR, { recursive: true });
  await fs.writeFile(CONFIG_FILE, JSON.stringify(diskPayload, null, 2), { mode: 0o600 });
  return next;
}

export function sanitizeConfigForClient(config) {
  return {
    alwaysOnTop: config.alwaysOnTop,
    opacity: config.opacity,
    remote: {
      provider: config.remote.provider,
      repo: config.remote.repo,
      branch: config.remote.branch,
      basePath: config.remote.basePath,
      hasToken: Boolean(config.remote.token),
      encrypted: true,
      authorName: config.remote.authorName,
      authorEmail: config.remote.authorEmail,
    },
  };
}
