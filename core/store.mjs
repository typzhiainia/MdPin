import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import YAML from 'yaml';

export const DEFAULT_COLUMNS = [
  { id: 'todo', label: '待办 Todo', color: 'slate' },
  { id: 'doing', label: '进行中 Doing', color: 'indigo' },
  { id: 'done', label: '已完成 Done', color: 'emerald' },
];

const FRONTMATTER_RE = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/;

export function generateId() {
  return crypto.randomBytes(4).toString('hex');
}

export function slugify(text) {
  const cleaned = String(text || 'task')
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]+/gu, '')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return (cleaned || 'task').slice(0, 48);
}

export function parseCard(raw, fallback = {}) {
  let meta = {};
  let body = raw;

  const match = raw.match(FRONTMATTER_RE);
  if (match) {
    try {
      const parsed = YAML.parse(match[1]);
      if (parsed && typeof parsed === 'object') {
        meta = parsed;
      }
    } catch {
      meta = {};
    }
    body = match[2] || '';
  }

  const fileTitle = fallback.fileName
    ? fallback.fileName.replace(/\.md$/i, '').replace(/^[a-z0-9]{6,8}-/i, '').replace(/-/g, ' ')
    : '未命名任务';

  const now = new Date().toISOString();
  const priority = ['low', 'medium', 'high'].includes(meta.priority) ? meta.priority : 'medium';
  const tags = Array.isArray(meta.tags)
    ? meta.tags.map((t) => String(t).trim()).filter(Boolean)
    : [];

  return {
    id: String(meta.id || fallback.id || generateId()),
    title: String(meta.title || fileTitle),
    column: String(fallback.column || meta.status || 'todo'),
    priority,
    tags,
    due: meta.due ? String(meta.due) : '',
    order: typeof meta.order === 'number' ? meta.order : 0,
    pinned: Boolean(meta.pinned),
    createdAt: meta.createdAt ? String(meta.createdAt) : now,
    updatedAt: meta.updatedAt ? String(meta.updatedAt) : now,
    body: body.replace(/^\r?\n/, ''),
    filePath: fallback.filePath || '',
    fileName: fallback.fileName || '',
  };
}

export function serializeCard(card) {
  const meta = {
    id: card.id,
    title: card.title,
    priority: card.priority || 'medium',
    tags: Array.isArray(card.tags) ? card.tags : [],
    due: card.due || '',
    order: typeof card.order === 'number' ? card.order : 0,
    pinned: Boolean(card.pinned),
    createdAt: card.createdAt || new Date().toISOString(),
    updatedAt: card.updatedAt || new Date().toISOString(),
  };

  const frontmatter = YAML.stringify(meta).trimEnd();
  const body = (card.body || '').replace(/\r\n/g, '\n');
  return `---\n${frontmatter}\n---\n\n${body}${body.endsWith('\n') || body === '' ? '' : '\n'}`;
}

export class MarkdownBoardStore {
  constructor(workspaceDir) {
    this.workspaceDir = path.resolve(workspaceDir);
  }

  setWorkspaceDir(dir) {
    this.workspaceDir = path.resolve(dir);
  }

  get metaFile() {
    return path.join(this.workspaceDir, '.mdpin.json');
  }

  async init({ seed = true } = {}) {
    await fs.mkdir(this.workspaceDir, { recursive: true });

    let meta;
    try {
      const raw = await fs.readFile(this.metaFile, 'utf8');
      meta = JSON.parse(raw);
    } catch {
      meta = {
        name: 'MdPin 看板',
        version: 1,
        columns: DEFAULT_COLUMNS,
      };
      await fs.writeFile(this.metaFile, JSON.stringify(meta, null, 2), 'utf8');
    }

    const columns = Array.isArray(meta.columns) && meta.columns.length > 0 ? meta.columns : DEFAULT_COLUMNS;
    for (const col of columns) {
      await fs.mkdir(path.join(this.workspaceDir, col.id), { recursive: true });
    }

    if (seed) {
      const existing = await this.listBoard();
      if (existing.cards.length === 0) {
        await this.createCard({
          title: '欢迎使用 MdPin 置顶看板',
          column: 'todo',
          priority: 'high',
          tags: ['入门', 'markdown'],
          due: new Date(Date.now() + 86400000 * 2).toISOString().slice(0, 10),
          pinned: true,
          body: '每张卡片都是目录里一个真实的 `.md` 文件，**零数据库锁定**。\n\n- 点击右上角「置顶」图标可让桌面窗口悬浮在最上层\n- 拖拽卡片即可在列之间移动，磁盘上的文件会同步挪到对应文件夹\n- 兼容 VS Code / Obsidian / Git 直接编辑与版本管理',
        });
        await this.createCard({
          title: '配置 CNB 仓库自动同步',
          column: 'doing',
          priority: 'medium',
          tags: ['cnb', 'git'],
          body: '点击右上角「设置」填写：\n\n1. CNB 仓库地址（例如 `https://cnb.cool/your-org/your-tasks.git`）\n2. CNB 访问令牌（Access Token）\n\n配置完成后，点击「上传到 CNB」即可一键 `git commit & push` 所有 Markdown 文件。',
        });
        await this.createCard({
          title: '初始化本地 Markdown 数据目录',
          column: 'done',
          priority: 'low',
          tags: ['done'],
          body: '所有任务文件都按列保存在：\n\n- `todo/`\n- `doing/`\n- `done/`\n\n你可以随时用 `git diff` 查看每次任务变更。',
        });
      }
    }

    return meta;
  }

  async readMeta() {
    await this.init({ seed: false });
    const raw = await fs.readFile(this.metaFile, 'utf8');
    const meta = JSON.parse(raw);
    const configuredCols = Array.isArray(meta.columns) && meta.columns.length > 0 ? meta.columns : DEFAULT_COLUMNS;
    const entries = await fs.readdir(this.workspaceDir, { withFileTypes: true });
    const existingColIds = new Set(configuredCols.map((c) => c.id));
    const discoveredCols = [...configuredCols];

    for (const entry of entries) {
      if (entry.isDirectory() && !entry.name.startsWith('.') && entry.name !== 'node_modules' && !existingColIds.has(entry.name)) {
        discoveredCols.push({ id: entry.name, label: entry.name, color: 'slate' });
      }
    }

    return {
      name: meta.name || 'MdPin 看板',
      version: meta.version || 1,
      columns: discoveredCols,
    };
  }

  async addColumn({ id, label, color = 'slate' }) {
    const safeId = slugify(id || label);
    if (!safeId) throw new Error('列名不能为空');
    const meta = await this.readMeta();
    if (meta.columns.some((c) => c.id === safeId)) {
      throw new Error(`列 "${safeId}" 已存在`);
    }
    meta.columns.push({ id: safeId, label: label || safeId, color });
    await fs.mkdir(path.join(this.workspaceDir, safeId), { recursive: true });
    await fs.writeFile(this.metaFile, JSON.stringify(meta, null, 2), 'utf8');
    return meta;
  }

  async listBoard() {
    const meta = await this.readMeta();
    const cards = [];

    for (const col of meta.columns) {
      const colDir = path.join(this.workspaceDir, col.id);
      let files = [];
      try {
        files = await fs.readdir(colDir);
      } catch {
        continue;
      }

      for (const fileName of files) {
        if (!fileName.toLowerCase().endsWith('.md')) continue;
        const filePath = path.join(colDir, fileName);
        try {
          const stat = await fs.stat(filePath);
          if (!stat.isFile()) continue;
          const raw = await fs.readFile(filePath, 'utf8');
          const card = parseCard(raw, {
            id: path.basename(fileName, '.md'),
            column: col.id,
            filePath,
            fileName,
          });
          cards.push({
            ...card,
            relativePath: path.posix.join(col.id, fileName),
          });
        } catch {
          // Skip unreadable files
        }
      }
    }

    cards.sort((a, b) => {
      if (a.pinned !== b.pinned) return a.pinned ? -1 : 1;
      if (a.order !== b.order) return a.order - b.order;
      return String(b.updatedAt).localeCompare(String(a.updatedAt));
    });

    return {
      workspaceDir: this.workspaceDir,
      name: meta.name,
      columns: meta.columns,
      cards,
    };
  }

  async findCardById(id) {
    const board = await this.listBoard();
    return board.cards.find((c) => c.id === id) || null;
  }

  async createCard(input) {
    const meta = await this.readMeta();
    const column = meta.columns.some((c) => c.id === input.column)
      ? input.column
      : meta.columns[0].id;
    const colDir = path.join(this.workspaceDir, column);
    await fs.mkdir(colDir, { recursive: true });

    const id = generateId();
    const title = String(input.title || '').trim() || '未命名任务';
    const now = new Date().toISOString();
    const board = await this.listBoard();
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
    const filePath = path.join(colDir, fileName);
    await fs.writeFile(filePath, serializeCard(card), 'utf8');

    return {
      ...card,
      fileName,
      filePath,
      relativePath: path.posix.join(column, fileName),
    };
  }

  async updateCard(id, patch) {
    const existing = await this.findCardById(id);
    if (!existing) {
      throw new Error(`找不到卡片: ${id}`);
    }

    const meta = await this.readMeta();
    const targetColumn = patch.column && meta.columns.some((c) => c.id === patch.column)
      ? patch.column
      : existing.column;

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

    const colDir = path.join(this.workspaceDir, targetColumn);
    await fs.mkdir(colDir, { recursive: true });
    const fileName = existing.fileName || `${id}-${slugify(updated.title)}.md`;
    const targetPath = path.join(colDir, fileName);

    if (existing.filePath && path.resolve(existing.filePath) !== path.resolve(targetPath)) {
      await fs.unlink(existing.filePath).catch(() => {});
    }

    await fs.writeFile(targetPath, serializeCard(updated), 'utf8');
    return {
      ...updated,
      fileName,
      filePath: targetPath,
      relativePath: path.posix.join(targetColumn, fileName),
    };
  }

  async moveCard(id, targetColumn, targetIndex = 0) {
    const existing = await this.findCardById(id);
    if (!existing) throw new Error(`找不到卡片: ${id}`);

    const board = await this.listBoard();
    if (!board.columns.some((c) => c.id === targetColumn)) {
      throw new Error(`不存在的列: ${targetColumn}`);
    }

    const colCards = board.cards
      .filter((c) => c.column === targetColumn && c.id !== id)
      .sort((a, b) => a.order - b.order);

    const clampedIndex = Math.max(0, Math.min(targetIndex, colCards.length));
    colCards.splice(clampedIndex, 0, { ...existing, column: targetColumn });

    for (let i = 0; i < colCards.length; i++) {
      const card = colCards[i];
      if (card.id === id) {
        await this.updateCard(id, { column: targetColumn, order: i });
      } else if (card.order !== i) {
        await this.updateCard(card.id, { order: i });
      }
    }

    return this.listBoard();
  }

  async deleteCard(id) {
    const existing = await this.findCardById(id);
    if (!existing) throw new Error(`找不到卡片: ${id}`);
    await fs.unlink(existing.filePath);
    return { deleted: true, id, relativePath: existing.relativePath };
  }

  async getRawMarkdown(id) {
    const existing = await this.findCardById(id);
    if (!existing) throw new Error(`找不到卡片: ${id}`);
    const content = await fs.readFile(existing.filePath, 'utf8');
    return {
      id,
      relativePath: existing.relativePath,
      filePath: existing.filePath,
      content,
    };
  }

  get assetsDir() {
    return path.join(this.workspaceDir, 'assets');
  }

  async saveAsset({ name = 'image.png', dataBase64 = '', mimeType = 'image/png' } = {}) {
    await fs.mkdir(this.assetsDir, { recursive: true });
    const rawExt = path.extname(String(name || '')).toLowerCase();
    const mimeMap = {
      'image/png': '.png',
      'image/jpeg': '.jpg',
      'image/jpg': '.jpg',
      'image/gif': '.gif',
      'image/webp': '.webp',
      'image/svg+xml': '.svg',
    };
    const allowedExts = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg']);
    const ext = allowedExts.has(rawExt) ? rawExt : (mimeMap[mimeType] || '.png');
    const cleanBase = slugify(path.basename(String(name || 'image'), rawExt)).slice(0, 24) || 'img';
    const fileName = `${Date.now().toString(36)}-${generateId()}-${cleanBase}${ext}`;
    const filePath = path.join(this.assetsDir, fileName);

    const stripped = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(stripped, 'base64');
    if (buffer.length === 0) {
      throw new Error('图片内容为空');
    }
    if (buffer.length > 10 * 1024 * 1024) {
      throw new Error('单张图片不能超过 10MB');
    }
    await fs.writeFile(filePath, buffer);
    return {
      fileName,
      relativePath: `../assets/${fileName}`,
      url: `/api/assets/${encodeURIComponent(fileName)}`,
      size: buffer.length,
    };
  }

  async readAsset(fileName) {
    const safeName = path.basename(String(fileName || ''));
    if (!safeName || safeName === '.' || safeName === '..') {
      throw new Error('非法文件名');
    }
    const filePath = path.resolve(this.assetsDir, safeName);
    if (!filePath.startsWith(this.assetsDir)) {
      throw new Error('非法路径');
    }
    const buffer = await fs.readFile(filePath);
    const ext = path.extname(safeName).toLowerCase();
    const mimeByExt = {
      '.png': 'image/png',
      '.jpg': 'image/jpeg',
      '.jpeg': 'image/jpeg',
      '.gif': 'image/gif',
      '.webp': 'image/webp',
      '.svg': 'image/svg+xml',
    };
    return {
      fileName: safeName,
      mimeType: mimeByExt[ext] || 'application/octet-stream',
      buffer,
    };
  }

  watch(onChange) {
    let timer = null;
    const trigger = (filename) => {
      if (!filename) return;
      if (filename.startsWith('.git') || filename.includes(`${path.sep}.git`)) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => onChange(filename), 180);
    };

    try {
      const watcher = fsSync.watch(this.workspaceDir, { recursive: true }, (_event, filename) => {
        if (filename) trigger(String(filename));
      });
      return () => {
        if (timer) clearTimeout(timer);
        watcher.close();
      };
    } catch {
      return () => {};
    }
  }
}
