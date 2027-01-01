import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs/promises';
import path from 'node:path';

const execFileAsync = promisify(execFile);

export function normalizeCnbRepoUrl(input) {
  const raw = String(input || '').trim();
  if (!raw) return '';

  // Allow shorthand: owner/repo or group/sub/repo
  if (/^[a-zA-Z0-9._-]+(\/[a-zA-Z0-9._-]+)+$/.test(raw)) {
    const cleaned = raw.replace(/\.git$/i, '');
    return `https://cnb.cool/${cleaned}.git`;
  }

  // Strip any embedded credentials to keep remote URL clean on disk
  try {
    const parsed = new URL(raw);
    parsed.username = '';
    parsed.password = '';
    const href = parsed.toString().replace(/\/$/, '');
    return href.endsWith('.git') ? href : `${href}.git`;
  } catch {
    return raw;
  }
}

function buildAuthArgs(repoUrl, token) {
  if (!token) return [];
  try {
    const parsed = new URL(repoUrl);
    const origin = `${parsed.protocol}//${parsed.host}/`;
    const basic = Buffer.from(`cnb:${token}`, 'utf8').toString('base64');
    return ['-c', `http.${origin}.extraHeader=Authorization: Basic ${basic}`];
  } catch {
    return [];
  }
}

function sanitizeOutput(text, token) {
  let out = String(text || '');
  if (token) {
    out = out.replaceAll(token, '***');
    const basic = Buffer.from(`cnb:${token}`, 'utf8').toString('base64');
    out = out.replaceAll(basic, '***');
  }
  return out.trim();
}

async function runGit(cwd, args, { token = '', extraArgs = [] } = {}) {
  try {
    const { stdout, stderr } = await execFileAsync('git', [...extraArgs, ...args], {
      cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
      },
      maxBuffer: 4 * 1024 * 1024,
    });
    return { stdout: sanitizeOutput(stdout, token), stderr: sanitizeOutput(stderr, token) };
  } catch (err) {
    const message = sanitizeOutput(err.stderr || err.stdout || err.message, token);
    throw new Error(message || 'Git 命令执行失败');
  }
}

export async function isGitRepo(workspaceDir) {
  try {
    const stat = await fs.stat(path.join(workspaceDir, '.git'));
    return stat.isDirectory();
  } catch {
    return false;
  }
}

export async function getGitStatus(workspaceDir) {
  const initialized = await isGitRepo(workspaceDir);
  if (!initialized) {
    return {
      initialized: false,
      remoteUrl: '',
      branch: 'main',
      dirtyCount: 0,
      changedFiles: [],
      lastCommit: null,
    };
  }

  let remoteUrl = '';
  try {
    const r = await runGit(workspaceDir, ['remote', 'get-url', 'origin']);
    remoteUrl = r.stdout;
  } catch {
    remoteUrl = '';
  }

  let branch = 'main';
  try {
    const b = await runGit(workspaceDir, ['rev-parse', '--abbrev-ref', 'HEAD']);
    if (b.stdout && b.stdout !== 'HEAD') branch = b.stdout;
  } catch {
    branch = 'main';
  }

  let changedFiles = [];
  try {
    const s = await runGit(workspaceDir, ['status', '--porcelain']);
    changedFiles = s.stdout
      ? s.stdout.split('\n').map((line) => line.trim()).filter(Boolean)
      : [];
  } catch {
    changedFiles = [];
  }

  let lastCommit = null;
  try {
    const l = await runGit(workspaceDir, ['log', '-1', '--format=%h|%s|%cI']);
    if (l.stdout) {
      const [hash, message, date] = l.stdout.split('|');
      lastCommit = { hash, message, date };
    }
  } catch {
    lastCommit = null;
  }

  return {
    initialized: true,
    remoteUrl,
    branch,
    dirtyCount: changedFiles.length,
    changedFiles,
    lastCommit,
  };
}

export async function testCnbConnection({ repoUrl, token }) {
  const normalized = normalizeCnbRepoUrl(repoUrl);
  if (!normalized) {
    throw new Error('请先填写 CNB 仓库地址');
  }
  const authArgs = buildAuthArgs(normalized, token);
  const { stdout } = await runGit(process.cwd(), ['ls-remote', '--heads', normalized], {
    token,
    extraArgs: authArgs,
  });
  const branches = stdout
    ? stdout.split('\n').map((line) => line.split('\t')[1]?.replace('refs/heads/', '')).filter(Boolean)
    : [];
  return {
    ok: true,
    repoUrl: normalized,
    branches,
  };
}

export async function syncToCnb(workspaceDir, options = {}) {
  const {
    repoUrl = '',
    branch = 'main',
    token = '',
    commitMessage = '',
    authorName = 'MdPin User',
    authorEmail = 'mdpin@local',
  } = options;

  const normalized = normalizeCnbRepoUrl(repoUrl);
  if (!normalized) {
    throw new Error('请先在设置中填写 CNB 仓库地址（例如 https://cnb.cool/org/repo.git）');
  }

  await fs.mkdir(workspaceDir, { recursive: true });
  const initialized = await isGitRepo(workspaceDir);
  if (!initialized) {
    await runGit(workspaceDir, ['init', '-b', branch]);
  }

  // Ensure local git identity exists so commits never fail
  await runGit(workspaceDir, ['config', 'user.name', authorName]);
  await runGit(workspaceDir, ['config', 'user.email', authorEmail]);

  // Ensure clean remote URL without embedded secrets
  try {
    await runGit(workspaceDir, ['remote', 'get-url', 'origin']);
    await runGit(workspaceDir, ['remote', 'set-url', 'origin', normalized]);
  } catch {
    await runGit(workspaceDir, ['remote', 'add', 'origin', normalized]);
  }

  // Stage all workspace Markdown files & board config
  await runGit(workspaceDir, ['add', '-A']);
  const statusBefore = await runGit(workspaceDir, ['status', '--porcelain']);
  let committed = false;
  let commitHash = '';

  if (statusBefore.stdout) {
    const timestamp = new Date().toISOString().replace('T', ' ').slice(0, 19);
    const msg = commitMessage.trim() || `docs: sync tasks via MdPin (${timestamp})`;
    await runGit(workspaceDir, ['commit', '-m', msg]);
    committed = true;
    try {
      const h = await runGit(workspaceDir, ['rev-parse', '--short', 'HEAD']);
      commitHash = h.stdout;
    } catch {
      commitHash = '';
    }
  }

  const authArgs = buildAuthArgs(normalized, token);
  await runGit(workspaceDir, ['push', '-u', 'origin', branch], {
    token,
    extraArgs: authArgs,
  });

  const status = await getGitStatus(workspaceDir);
  return {
    ok: true,
    committed,
    commitHash: commitHash || status.lastCommit?.hash || '',
    repoUrl: normalized,
    branch,
    status,
  };
}

export async function pullFromCnb(workspaceDir, options = {}) {
  const { repoUrl = '', branch = 'main', token = '' } = options;
  const normalized = normalizeCnbRepoUrl(repoUrl);
  if (!normalized) {
    throw new Error('请先在设置中填写 CNB 仓库地址');
  }
  const initialized = await isGitRepo(workspaceDir);
  if (!initialized) {
    throw new Error('当前目录尚未初始化 Git，请先执行一次「上传到 CNB」');
  }
  const authArgs = buildAuthArgs(normalized, token);
  const res = await runGit(workspaceDir, ['pull', '--rebase', 'origin', branch], {
    token,
    extraArgs: authArgs,
  });
  const status = await getGitStatus(workspaceDir);
  return {
    ok: true,
    output: res.stdout || res.stderr || '已与 CNB 保持最新',
    status,
  };
}
