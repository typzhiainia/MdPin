import { useEffect, useState } from 'react';
import {
  X,
  Cloud,
  Pin,
  CheckCircle2,
  AlertCircle,
  Loader2,
  KeyRound,
  Lock,
  Save,
  Trash2,
  Download,
  RefreshCw,
} from 'lucide-react';
import type { AppConfig, ConfigPatch, RemoteProvider, UpdateStatus } from '../types';
import { api, isDesktop } from '../lib/api';

interface SettingsModalProps {
  open: boolean;
  config: AppConfig | null;
  onClose: () => void;
  onSaved: (next: AppConfig) => void;
}

export function SettingsModal({ open, config, onClose, onSaved }: SettingsModalProps) {
  const [provider, setProvider] = useState<RemoteProvider>('cnb');
  const [repo, setRepo] = useState('');
  const [branch, setBranch] = useState('main');
  const [basePath, setBasePath] = useState('');
  const [token, setToken] = useState('');
  const [clearToken, setClearToken] = useState(false);
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [opacity, setOpacity] = useState(1);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{ ok: boolean; message: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [appVersion, setAppVersion] = useState('0.1.0');
  const [updateStatus, setUpdateStatus] = useState<UpdateStatus>({ state: 'idle' });

  useEffect(() => {
    api.getAppVersion().then(setAppVersion).catch(() => {});
    return api.subscribeUpdateStatus((status) => setUpdateStatus(status));
  }, []);

  const handleCheckUpdate = async () => {
    setUpdateStatus({ state: 'checking' });
    const res = await api.checkUpdate();
    setUpdateStatus(res);
  };

  useEffect(() => {
    if (!open || !config) return;
    setProvider(config.remote.provider || 'cnb');
    setRepo(config.remote.repo || '');
    setBranch(config.remote.branch || 'main');
    setBasePath(config.remote.basePath || '');
    setToken('');
    setClearToken(false);
    setAlwaysOnTop(config.alwaysOnTop);
    setOpacity(config.opacity);
    setTestResult(null);
  }, [open, config]);

  if (!open || !config) return null;

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await api.remoteTest({
        provider,
        repo,
        branch,
        token: token.trim() || undefined,
      });
      setTestResult({
        ok: true,
        message: `连接成功！${res.provider.toUpperCase()} 仓库：${res.repo}${res.private ? '（私密仓库）' : '（公开仓库）'}`,
      });
    } catch (err) {
      setTestResult({
        ok: false,
        message: err instanceof Error ? err.message : '连接失败',
      });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    setSaving(true);
    try {
      const patch: ConfigPatch = {
        alwaysOnTop,
        opacity,
        remote: {
          provider,
          repo,
          branch,
          basePath,
          ...(clearToken ? { clearToken: true } : {}),
          ...(token.trim() ? { token: token.trim() } : {}),
        },
      };
      const next = await api.saveConfig(patch);
      await api.setAlwaysOnTop(alwaysOnTop);
      await api.setOpacity(opacity);
      onSaved(next);
      onClose();
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/30 p-4 backdrop-blur-[2px]" onClick={onClose}>
      <div
        className="flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <h2 className="text-sm font-semibold text-slate-900">云端存储设置（CNB / GitHub）</h2>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4 text-sm">
          {/* Pure remote notice */}
          <div className="flex items-start gap-2.5 rounded-xl border border-indigo-100 bg-indigo-50/70 px-3.5 py-2.5 text-xs text-indigo-800">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0 text-indigo-600" />
            <div>
              <span className="font-semibold">纯云端无本地数据模式：</span>
              所有 Markdown 笔记与图片均直接从远程仓库拉取到内存展示，保存即写回云端，本地不留存任何知识库文件。
            </div>
          </div>

          {/* Provider selector */}
          <section className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              选择存储平台
            </div>
            <div className="grid grid-cols-2 gap-2">
              {(['cnb', 'github'] as RemoteProvider[]).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => {
                    setProvider(p);
                    setTestResult(null);
                  }}
                  className={`rounded-xl border px-3 py-2.5 text-left transition ${
                    provider === p
                      ? 'border-indigo-500 bg-indigo-50/60 ring-1 ring-indigo-500'
                      : 'border-slate-200 bg-white hover:bg-slate-50'
                  }`}
                >
                  <div className="text-xs font-semibold text-slate-900">
                    {p === 'cnb' ? 'CNB (cnb.cool)' : 'GitHub (github.com)'}
                  </div>
                  <div className="text-[11px] text-slate-500">
                    {p === 'cnb' ? 'OpenAPI 私密仓库直连' : 'REST API 私密仓库直连'}
                  </div>
                </button>
              ))}
            </div>

            <div className="space-y-2.5 pt-1">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-slate-700">仓库路径</span>
                <input
                  type="text"
                  value={repo}
                  onChange={(e) => setRepo(e.target.value)}
                  placeholder={provider === 'cnb' ? 'your-org/my-knowledge' : 'username/my-knowledge'}
                  className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">分支</span>
                  <input
                    type="text"
                    value={branch}
                    onChange={(e) => setBranch(e.target.value)}
                    placeholder="main"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 focus:border-indigo-400 focus:bg-white focus:outline-none"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-slate-700">子目录（可选）</span>
                  <input
                    type="text"
                    value={basePath}
                    onChange={(e) => setBasePath(e.target.value)}
                    placeholder="留空表示仓库根目录"
                    className="w-full rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                  />
                </label>
              </div>

              <label className="block space-y-1">
                <div className="flex items-center justify-between">
                  <span className="flex items-center gap-1 text-xs font-medium text-slate-700">
                    <KeyRound className="h-3.5 w-3.5 text-slate-500" />
                    私密仓库密钥（Access Token）
                  </span>
                  <span className="inline-flex items-center gap-1 rounded bg-emerald-50 px-1.5 py-0.5 text-[10px] font-medium text-emerald-700">
                    <Lock className="h-3 w-3" /> AES-256-GCM 加密存储
                  </span>
                </div>
                <div className="flex gap-2">
                  <input
                    type="password"
                    value={token}
                    onChange={(e) => {
                      setToken(e.target.value);
                      if (clearToken) setClearToken(false);
                    }}
                    placeholder={
                      clearToken
                        ? '已标记清除，保存后生效'
                        : config.remote.hasToken
                          ? '已加密保存（留空保持不变）'
                          : provider === 'cnb'
                            ? '粘贴 CNB 读写 Token'
                            : '粘贴 GitHub PAT (repo 权限)'
                    }
                    className="flex-1 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 font-mono text-xs text-slate-800 placeholder:text-slate-400 focus:border-indigo-400 focus:bg-white focus:outline-none"
                  />
                  {config.remote.hasToken && !clearToken && (
                    <button
                      type="button"
                      onClick={() => setClearToken(true)}
                      title="清除已保存的密钥"
                      className="rounded-lg border border-slate-200 px-2.5 text-rose-500 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <p className="text-[11px] text-slate-400">
                  密钥使用随机 256 位密钥经 AES-256-GCM 加密后保存（权限 0600），前端永不读取明文。
                </p>
              </label>

              <div className="flex items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleTest}
                  disabled={testing || !repo.trim()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  {testing && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  测试连接
                </button>
              </div>

              {testResult && (
                <div
                  className={`flex items-start gap-2 rounded-lg p-2.5 text-xs ${
                    testResult.ok ? 'bg-emerald-50 text-emerald-700' : 'bg-rose-50 text-rose-700'
                  }`}
                >
                  {testResult.ok ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                  ) : (
                    <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  )}
                  <span className="break-all">{testResult.message}</span>
                </div>
              )}
            </div>
          </section>

          {/* Window / Pin */}
          <section className="space-y-2.5 border-t border-slate-100 pt-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Pin className="h-3.5 w-3.5" /> 桌面窗口与置顶
            </div>
            <label className="flex items-center justify-between rounded-xl bg-slate-50 px-3.5 py-2.5">
              <div>
                <div className="text-xs font-medium text-slate-800">窗口始终置顶</div>
                <div className="text-[11px] text-slate-500">
                  {isDesktop ? '桌面端原生生效，快捷键 Ctrl/⌘ + Shift + M 呼出/隐藏' : '打包为桌面软件后原生置顶生效'}
                </div>
              </div>
              <input
                type="checkbox"
                checked={alwaysOnTop}
                onChange={(e) => setAlwaysOnTop(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
              />
            </label>
            <div className="space-y-1">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-600">窗口不透明度</span>
                <span className="font-mono text-slate-500">{Math.round(opacity * 100)}%</span>
              </div>
              <input
                type="range"
                min={0.45}
                max={1}
                step={0.05}
                value={opacity}
                onChange={(e) => setOpacity(Number(e.target.value))}
                className="w-full accent-indigo-600"
              />
            </div>
          </section>

          {/* One-click App Updater */}
          <section className="space-y-2.5 border-t border-slate-100 pt-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
                <Download className="h-3.5 w-3.5" /> 软件版本与更新
              </div>
              <span className="rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[10px] font-medium text-slate-600">
                v{appVersion}
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-50 px-3.5 py-2.5">
              <div className="text-xs text-slate-600">
                {updateStatus.state === 'idle' && '点击检查是否有新版本（基于 GitHub Releases）'}
                {updateStatus.state === 'checking' && '正在检查更新…'}
                {updateStatus.state === 'up-to-date' && `当前已是最新版本（v${updateStatus.version || appVersion}）`}
                {updateStatus.state === 'available' && (
                  <span className="font-medium text-indigo-700">发现新版本 v{updateStatus.version}</span>
                )}
                {updateStatus.state === 'downloading' && `正在下载更新… ${updateStatus.percent ?? 0}%`}
                {updateStatus.state === 'downloaded' && (
                  <span className="font-medium text-emerald-700">v{updateStatus.version} 已下载完成，可重启安装</span>
                )}
                {(updateStatus.state === 'error' || updateStatus.state === 'dev') && (
                  <span className="text-slate-500">{updateStatus.message}</span>
                )}
              </div>

              <div className="flex items-center gap-1.5">
                {updateStatus.state === 'available' ? (
                  <button
                    type="button"
                    onClick={() => api.downloadUpdate()}
                    className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-700"
                  >
                    <Download className="h-3.5 w-3.5" />
                    立即更新
                  </button>
                ) : updateStatus.state === 'downloaded' ? (
                  <button
                    type="button"
                    onClick={() => api.installUpdate()}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-emerald-700"
                  >
                    重启并安装
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={handleCheckUpdate}
                    disabled={updateStatus.state === 'checking' || updateStatus.state === 'downloading'}
                    className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3 w-3 ${updateStatus.state === 'checking' ? 'animate-spin' : ''}`} />
                    检查更新
                  </button>
                )}
              </div>
            </div>

            {updateStatus.state === 'downloading' && (
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-indigo-600 transition-all"
                  style={{ width: `${updateStatus.percent ?? 0}%` }}
                />
              </div>
            )}
          </section>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg px-3 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-200/60"
          >
            取消
          </button>
          <button
            type="button"
            onClick={handleSave}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" />
            {saving ? '保存并拉取...' : '保存并连接'}
          </button>
        </div>
      </div>
    </div>
  );
}
