import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { MarkdownBoardStore, parseCard, serializeCard } from '../core/store.mjs';
import { normalizeCnbRepoUrl, getGitStatus } from '../core/cnb-sync.mjs';

test('parseCard and serializeCard round-trip frontmatter and body', () => {
  const card = {
    id: 'a1b2c3d4',
    title: '完成 CNB 同步',
    priority: 'high',
    tags: ['cnb', 'git'],
    due: '2026-12-31',
    order: 2,
    pinned: true,
    createdAt: '2026-12-30T00:00:00.000Z',
    updatedAt: '2026-12-30T00:00:00.000Z',
    body: '第一行\n\n- 列表项 1\n- 列表项 2',
  };

  const md = serializeCard(card);
  const parsed = parseCard(md, { column: 'doing', fileName: 'a1b2c3d4-test.md' });

  assert.equal(parsed.id, card.id);
  assert.equal(parsed.title, card.title);
  assert.equal(parsed.column, 'doing');
  assert.equal(parsed.priority, 'high');
  assert.deepEqual(parsed.tags, ['cnb', 'git']);
  assert.equal(parsed.due, '2026-12-31');
  assert.equal(parsed.pinned, true);
  assert.match(parsed.body, /列表项 1/);
});

test('MarkdownBoardStore supports full CRUD and moving .md files between column folders', async () => {
  const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'mdpin-test-'));
  try {
    const store = new MarkdownBoardStore(tmpDir);
    await store.init({ seed: true });

    let board = await store.listBoard();
    assert.equal(board.columns.length, 3);
    assert.equal(board.cards.length, 3);

    const created = await store.createCard({
      title: '测试卡片',
      column: 'todo',
      priority: 'high',
      tags: ['test'],
      body: 'Hello Markdown',
    });
    assert.ok(created.relativePath.startsWith('todo/'));

    const oldPath = created.filePath;
    const moved = await store.updateCard(created.id, { column: 'done', title: '已移动卡片' });
    assert.ok(moved.relativePath.startsWith('done/'));
    await assert.rejects(() => fs.stat(oldPath));
    const newStat = await fs.stat(moved.filePath);
    assert.ok(newStat.isFile());

    const raw = await store.getRawMarkdown(created.id);
    assert.match(raw.content, /已移动卡片/);

    await store.deleteCard(created.id);
    board = await store.listBoard();
    assert.equal(board.cards.length, 3);

    const gitStatus = await getGitStatus(tmpDir);
    assert.equal(gitStatus.initialized, false);
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true });
  }
});

test('normalizeCnbRepoUrl normalizes shorthands and strips embedded credentials', () => {
  assert.equal(
    normalizeCnbRepoUrl('my-org/my-tasks'),
    'https://cnb.cool/my-org/my-tasks.git',
  );
  assert.equal(
    normalizeCnbRepoUrl('https://user:secret@cnb.cool/my-org/my-tasks'),
    'https://cnb.cool/my-org/my-tasks.git',
  );
  assert.equal(normalizeCnbRepoUrl(''), '');
});

test('encryptSecret and decryptSecret round-trip tokens using AES-256-GCM', async () => {
  const { encryptSecret, decryptSecret, normalizeRepoSlug } = await import('../core/config.mjs');
  const secret = 'ghp_test_token_1234567890';
  const encrypted = await encryptSecret(secret);
  assert.ok(encrypted.startsWith('enc:v1:'));
  assert.ok(!encrypted.includes(secret));
  const decrypted = await decryptSecret(encrypted);
  assert.equal(decrypted, secret);

  assert.equal(normalizeRepoSlug('https://github.com/user/notes.git', 'github'), 'user/notes');
  assert.equal(normalizeRepoSlug('https://cnb.cool/org/team/kb.git', 'cnb'), 'org/team/kb');
});
