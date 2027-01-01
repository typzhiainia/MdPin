import path from 'node:path';
import { DEFAULT_COLUMNS, generateId, parseCard, serializeCard, slugify } from './store.mjs';
import { normalizeRepoSlug } from './config.mjs';

const MIME_BY_EXT = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
};

function encodeRepoPath(filePath) {
  return String(filePath || '')
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function toBase64(text) {
  return Buffer.from(text, 'utf8').toString('base64');
}

function fromBase64(b64) {
  return Buffer.from(String(b64 || '').replace(/\s+/g, ''), 'base64');
}

export class RemoteBoardStore {
  constructor(remoteConfig = {}) {
    this.remote = {
      provider: remoteConfig.provider === 'github' ? 'github' : 'cnb',
      repo: normalizeRepoSlug(remoteConfig.repo || '', remoteConfig.provider),
      branch: remoteConfig.branch || 'main',
      token: remoteConfig.token || '',
      basePath: String(remoteConfig.basePath || '').replace(/^\/+|\/+$/g, ''),
      authorName: remoteConfig.authorName || 'MdPin User',
      authorEmail: remoteConfig.authorEmail || 'mdpin@local',
    };
    this.cache = {
      cards: [],
      meta: null,
      rawByPath: new Map(),
      shaByPath: new Map(),
      assets: new Map(),
      loadedAt: 0,
    };
  }

  configure(remoteConfig = {}) {
    this.remote = {
      provider: remoteConfig.provider === 'github' ? 'github' : 'cnb',
      repo: normalizeRepoSlug(remoteConfig.repo || '', remoteConfig.provider),
      branch: remoteConfig.branch || 'main',
      token: remoteConfig.token || '',
      basePath: String(remoteConfig.basePath || '').replace(/^\/+|\/+$/g, ''),
      authorName: remoteConfig.authorName || 'MdPin User',
      authorEmail: remoteConfig.authorEmail || 'mdpin@local',
    };
    this.clearCache();
  }

  clearCache() {
    this.cache.cards = [];
    this.cache.meta = null;
    this.cache.rawByPath.clear();
    this.cache.shaByPath.clear();
    this.cache.assets.clear();
    this.cache.loadedAt = 0;
  }

  isConfigured() {
    return Boolean(this.remote.repo && this.remote.token);
  }

  joinPath(...parts) {
    return [this.remote.basePath, ...parts]
      .map((p) => String(p || '').replace(/^\/+|\/+$/g, ''))
      .filter(Boolean)
      .join('/');
  }

  stripBasePath(fullPath) {
    const clean = String(fullPath || '').replace(/^\/+/, '');
    if (!this.remote.basePath) return clean;
    const prefix = `${this.remote.basePath}/`;
    return clean.startsWith(prefix) ? clean.slice(prefix.length) : clean;
  }

  get apiBase() {
    return this.remote.provider === 'github'
      ? 'https://api.github.com'
      : 'https://api.cnb.cool';
  }

  get headers() {
    const base = {
      Authorization: `Bearer ${this.remote.token}`,
      'Content-Type': 'application/json',
    };
    if (this.remote.provider === 'github') {
      base.Accept = 'application/vnd.github+json';
      base['X-GitHub-Api-Version'] = '2022-11-28';
    } else {
      base.Accept = 'application/vnd.cnb.api+json';
    }
    return base;
  }

  contentEndpoint(filePath) {
    const encoded = encodeRepoPath(filePath);
    if (this.remote.provider === 'github') {
      return `${this.apiBase}/repos/${this.remote.repo}/contents/${encoded}`;
    }
    return `${this.apiBase}/${this.remote.repo}/-/git/contents/${encoded}`;
  }

  async apiRequest(url, options = {}) {
    const res = await fetch(url, {
      ...options,
      headers: { ...this.headers, ...(options.headers || {}) },
    });
    if (res.status === 204) return null;
    const text = await res.text();
    let data = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = text;
    }
    if (!res.ok) {
      const msg = (data && (data.message || data.errmsg || data.error)) || `HTTP ${res.status}`;
      const err = new Error(String(msg));
      err.status = res.status;
      throw err;
    }
    return data;
  }

  async testConnection(override = {}) {
    const provider = override.provider === 'github' ? 'github' : (override.provider === 'cnb' ? 'cnb' : this.remote.provider);
    const repo = normalizeRepoSlug(override.repo || this.remote.repo, provider);
    const branch = override.branch || this.remote.branch || 'main';
    const token = override.token || this.remote.token;

    if (!repo) throw new Error('请先填写仓库地址（例如 owner/repo）');
    if (!token) throw new Error('请先填写访问令牌（Access Token）');

    const temp = new RemoteBoardStore({ provider, repo, branch, token });
    const url = provider === 'github'
      ? `${temp.apiBase}/repos/${repo}`
      : `${temp.apiBase}/${repo}`;
    const info = await temp.apiRequest(url);
    return {
      ok: true,
      provider,
      repo,
      branch,
      defaultBranch: info?.default_branch || branch,
      private: Boolean(info?.private || info?.visibility_level === 'Private'),
    };
  }

  async fetchEntry(filePath) {
    const url = `${this.contentEndpoint(filePath)}?ref=${encodeURIComponent(this.remote.branch)}`;
    return this.apiRequest(url);
  }

  async putFile(filePath, contentBuffer, message, sha = undefined) {
    const url = this.contentEndpoint(filePath);
    const body = {
      message: message || `docs: update ${filePath} via MdPin`,
      content: contentBuffer.toString('base64'),
      branch: this.remote.branch,
      ...(sha ? { sha } : {}),
    };
    if (this.remote.provider === 'github' && this.remote.authorName) {
      body.committer = {
        name: this.remote.authorName,
        email: this.remote.authorEmail || 'mdpin@local',
      };
    }
    const res = await this.apiRequest(url, {
      method: 'PUT',
      body: JSON.stringify(body),
    });
    const newSha = res?.content?.sha || sha;
    if (newSha) {
      this.cache.shaByPath.set(filePath, newSha);
    }
    return res;
  }

  async deleteFile(filePath, message, sha) {
    const url = this.contentEndpoint(filePath);
    const targetSha = sha || this.cache.shaByPath.get(filePath);
    const body = {
      message: message || `docs: delete ${filePath} via MdPin`,
      branch: this.remote.branch,
      ...(targetSha ? { sha: targetSha } : {}),
    };
    await this.apiRequest(url, {
      method: 'DELETE',
      body: JSON.stringify(body),
    });
    this.cache.shaByPath.delete(filePath);
    this.cache.rawByPath.delete(filePath);
  }

  async listFilesRecursive(dirPath = '') {
    let entries;
    try {
      const data = await this.fetchEntry(dirPath);
      if (Array.isArray(data)) {
        entries = data;
      } else if (data && Array.isArray(data.entries)) {
        entries = data.entries;
      } else {
        entries = [];
      }
    } catch (err) {
      if (err.status === 404) return [];
      throw err;
    }

    const files = [];
    for (const entry of entries) {
      const entryType = entry.type || (entry.is_dir ? 'dir' : 'file');
      const entryPath = entry.path || this.joinPath(dirPath, entry.name);
      if (!entry.name || entry.name === '.git' || entry.name === 'node_modules') continue;
      if (entryType === 'dir' || entryType === 'tree') {
        const sub = await this.listFilesRecursive(entryPath);
        files.push(...sub);
      } else {
        files.push({
          name: entry.name,
          path: entryPath,
          sha: entry.sha || '',
        });
      }
    }
    return files;
  }

  async listBoard({ forceRefresh = false } = {}) {
    if (!this.isConfigured()) {
      return {
        mode: 'remote',
        configured: false,
        provider: this.remote.provider,
        repo: this.remote.repo,
        branch: this.remote.branch,
        name: 'MdPin 云端知识库',
        columns: DEFAULT_COLUMNS,
        cards: [],
      };
    }

    if (!forceRefresh && this.cache.loadedAt > 0 && Date.now() - this.cache.loadedAt < 3000) {
      return this.buildBoardPayload();
    }

    const files = await this.listFilesRecursive(this.remote.basePath);
    const metaPath = this.joinPath('.mdpin.json');
    let meta = {
      name: this.remote.repo || 'MdPin 云端知识库',
      version: 1,
      columns: [...DEFAULT_COLUMNS],
    };

    const metaEntry = files.find((f) => f.path === metaPath);
    if (metaEntry) {
      try {
        const res = await this.fetchEntry(metaPath);
        if (res?.sha) this.cache.shaByPath.set(metaPath, res.sha);
        if (res?.content) {
          const parsed = JSON.parse(fromBase64(res.content).toString('utf8'));
          if (parsed && Array.isArray(parsed.columns) && parsed.columns.length > 0) {
            meta = {
              name: parsed.name || meta.name,
              version: parsed.version || 1,
              columns: parsed.columns,
            };
          }
        }
      } catch {
        // Use default metadata
      }
    }

    const mdFiles = files.filter((f) => f.name.toLowerCase().endsWith('.md'));
    const cards = [];
    const seenCols = new Set(meta.columns.map((c) => c.id));

    for (const file of mdFiles) {
      try {
        const res = await this.fetchEntry(file.path);
        if (!res?.content) continue;
        const raw = fromBase64(res.content).toString('utf8');
        const relPath = this.stripBasePath(file.path);
        const parts = relPath.split('/');
        const column = parts.length > 1 ? parts[0] : 'notes';

        if (!seenCols.has(column)) {
          seenCols.add(column);
          meta.columns.push({ id: column, label: column, color: 'slate' });
        }

        const card = parseCard(raw, {
          id: path.basename(file.name, '.md'),
          column,
          filePath: file.path,
          fileName: file.name,
        });

        this.cache.shaByPath.set(file.path, res.sha || file.sha || '');
        this.cache.rawByPath.set(file.path, raw);
        cards.push({ ...card, relativePath: relPath });
      } catch {
        // Skip unreadable remote files
      }
    }

    cards.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.order !== b.order) return a.order - b.order;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });

    this.cache.meta = meta;
    this.cache.cards = cards;
    this.cache.loadedAt = Date.now();
    return this.buildBoardPayload();
  }

  buildBoardPayload() {
    const meta = this.cache.meta || {
      name: this.remote.repo || 'MdPin 云端知识库',
      columns: DEFAULT_COLUMNS,
    };
    return {
      mode: 'remote',
      configured: true,
      provider: this.remote.provider,
      repo: this.remote.repo,
      branch: this.remote.branch,
      workspaceDir: `${this.remote.provider}://${this.remote.repo}@${this.remote.branch}`,
      name: meta.name,
      columns: meta.columns,
      cards: this.cache.cards,
    };
  }

  async addColumn({ id, label, color = 'slate' }) {
    if (!this.isConfigured()) throw new Error('请先在设置中配置远程仓库和访问令牌');
    const board = await this.listBoard();
    const safeId = slugify(id || label);
    if (!safeId) throw new Error('列名不能为空');
    if (board.columns.some((c) => c.id === safeId)) {
      throw new Error(`目录 "${safeId}" 已存在`);
    }
    const meta = {
      name: board.name,
      version: 1,
      columns: [...board.columns, { id: safeId, label: label || safeId, color }],
    };
    const metaPath = this.joinPath('.mdpin.json');
    await this.putFile(
      metaPath,
      Buffer.from(JSON.stringify(meta, null, 2), 'utf8'),
      `docs: add column ${safeId} via MdPin`,
      this.cache.shaByPath.get(metaPath),
    );
    this.cache.meta = meta;
    this.cache.loadedAt = Date.now();
    return meta;
  }

  async createCard(input) {
    if (!this.isConfigured()) throw new Error('请先在设置中配置远程仓库和访问令牌');
    const board = await this.listBoard();
    const column = board.columns.some((c) => c.id === input.column)
      ? input.column
      : (board.columns[0]?.id || 'notes');

    const id = generateId();
    const title = String(input.title || '').trim() || '未命名笔记';
    const now = new Date().toISOString();
    const colCards = board.cards.filter((c) => c.column === column);

    const card = {
      id,
      title,
      column,
      priority: ['low', 'medium', 'high'].includes(input.priority) ? input.priority : 'medium',
      tags: Array.isArray(input.tags)
        ? input.tags.map((t) => String(t).trim()).filter(Boolean)
        : [],
      due: input.due ? String(input.due) : '',
      order: typeof input.order === 'number' ? input.order : colCards.length,
      pinned: Boolean(input.pinned),
      createdAt: now,
      updatedAt: now,
      body: String(input.body || ''),
    };

    const fileName = `${id}-${slugify(title)}.md`;
    const relativePath = path.posix.join(column, fileName);
    const fullPath = this.joinPath(relativePath);
    const raw = serializeCard(card);

    await this.putFile(fullPath, Buffer.from(raw, 'utf8'), `docs: create "${title}" via MdPin`);
    this.cache.rawByPath.set(fullPath, raw);

    const created = { ...card, fileName, filePath: fullPath, relativePath };
    this.cache.cards = [created, ...this.cache.cards];
    return created;
  }

  async updateCard(id, patch) {
    if (!this.isConfigured()) throw new Error('请先在设置中配置远程仓库和访问令牌');
    await this.listBoard();
    const existing = this.cache.cards.find((c) => c.id === id);
    if (!existing) throw new Error(`找不到笔记: ${id}`);

    const targetColumn = patch.column || existing.column;
    const updated = {
      ...existing,
      title: patch.title !== undefined ? String(patch.title).trim() || existing.title : existing.title,
      column: targetColumn,
      priority: patch.priority && ['low', 'medium', 'high'].includes(patch.priority)
        ? patch.priority
        : existing.priority,
      tags: Array.isArray(patch.tags)
        ? patch.tags.map((t) => String(t).trim()).filter(Boolean)
        : existing.tags,
      due: patch.due !== undefined ? String(patch.due) : existing.due,
      order: typeof patch.order === 'number' ? patch.order : existing.order,
      pinned: patch.pinned !== undefined ? Boolean(patch.pinned) : existing.pinned,
      body: patch.body !== undefined ? String(patch.body) : existing.body,
      updatedAt: new Date().toISOString(),
    };

    const fileName = existing.fileName || `${id}-${slugify(updated.title)}.md`;
    const relativePath = path.posix.join(targetColumn, fileName);
    const targetPath = this.joinPath(relativePath);
    const raw = serializeCard(updated);

    const moving = existing.filePath !== targetPath;
    await this.putFile(
      targetPath,
      Buffer.from(raw, 'utf8'),
      `docs: update "${updated.title}" via MdPin`,
      moving ? undefined : this.cache.shaByPath.get(existing.filePath),
    );
    if (moving) {
      await this.deleteFile(
        existing.filePath,
        `docs: move "${updated.title}" to ${targetColumn} via MdPin`,
        this.cache.shaByPath.get(existing.filePath),
      ).catch(() => {});
    }

    this.cache.rawByPath.set(targetPath, raw);
    const nextCard = { ...updated, fileName, filePath: targetPath, relativePath };
    this.cache.cards = this.cache.cards.map((c) => (c.id === id ? nextCard : c));
    return nextCard;
  }

  async moveCard(id, targetColumn) {
    await this.updateCard(id, { column: targetColumn, order: 0 });
    return this.buildBoardPayload();
  }

  async deleteCard(id) {
    if (!this.isConfigured()) throw new Error('请先在设置中配置远程仓库和访问令牌');
    await this.listBoard();
    const existing = this.cache.cards.find((c) => c.id === id);
    if (!existing) throw new Error(`找不到笔记: ${id}`);
    await this.deleteFile(
      existing.filePath,
      `docs: delete "${existing.title}" via MdPin`,
      this.cache.shaByPath.get(existing.filePath),
    );
    this.cache.cards = this.cache.cards.filter((c) => c.id !== id);
    return { deleted: true, id, relativePath: existing.relativePath };
  }

  async getRawMarkdown(id) {
    await this.listBoard();
    const existing = this.cache.cards.find((c) => c.id === id);
    if (!existing) throw new Error(`找不到笔记: ${id}`);
    let content = this.cache.rawByPath.get(existing.filePath);
    if (!content) {
      const res = await this.fetchEntry(existing.filePath);
      content = fromBase64(res?.content || '').toString('utf8');
      this.cache.rawByPath.set(existing.filePath, content);
    }
    return { id, relativePath: existing.relativePath, filePath: existing.filePath, content };
  }

  async saveAsset({ name = 'image.png', dataBase64 = '', mimeType = 'image/png' } = {}) {
    if (!this.isConfigured()) throw new Error('请先在设置中配置远程仓库和访问令牌');
    const rawExt = path.extname(String(name || '')).toLowerCase();
    const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
    const mimeToExt = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/gif': '.gif',
      'image/webp': '.webp',
      'image/svg+xml': '.svg',
    };
    const ext = allowedExts.has(rawExt) ? rawExt : (mimeToExt[mimeType] || '.png');
    const cleanBase = slugify(path.basename(String(name || 'image'), rawExt)).slice(0, 24) || 'img';
    const fileName = `${Date.now().toString(36)}-${generateId()}-${cleanBase}${ext}`;
    const fullPath = this.joinPath('assets', fileName);

    const stripped = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) throw new Error('图片内容为空');
    if (buffer.length > 10 * 1024 * 1024) throw new Error('单张图片不能超过 10MB');

    await this.putFile(fullPath, buffer, `docs: upload image ${fileName} via MdPin`);
    this.cache.assets.set(fileName, { fileName, mimeType: MIME_BY_EXT[ext] || mimeType, buffer });

    return {
      fileName,
      relativePath: `../assets/${fileName}`,
      url: `/api/assets/${encodeURIComponent(fileName)}`,
      size: buffer.length,
    };
  }

  async readAsset(fileName) {
    const safeName = path.basename(String(fileName || ''));
    if (this.cache.assets.has(safeName)) {
      return this.cache.assets.get(safeName);
    }
    if (!this.isConfigured()) throw new Error('未配置远程仓库');
    const fullPath = this.joinPath('assets', safeName);
    const res = await this.fetchEntry(fullPath);
    const buffer = fromBase64(res?.content || '');
    const ext = path.extname(safeName).toLowerCase();
    const asset = {
      fileName: safeName,
      mimeType: MIME_BY_EXT[ext] || 'application/octet-stream',
      buffer,
    };
    this.cache.assets.set(safeName, asset);
    return asset;
  }

  watch() {
    return () => {};
  }
}

export { toBase64 };
