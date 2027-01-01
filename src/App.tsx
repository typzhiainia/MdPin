import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Pin,
  PinOff,
  Search,
  Plus,
  RefreshCw,
  Settings,
  Minimize2,
  Maximize2,
  Calendar,
  FileText,
  Cloud,
  Lock,
  Loader2,
  CheckCircle2,
  AlertCircle,
  Columns3,
  BookOpen,
  LayoutGrid,
  FolderPlus,
  Folder,
  Sparkles,
  ArrowUpRight,
} from 'lucide-react';
import type { AppConfig, BoardData, CardItem, Priority } from './types';
import { api, isDesktop } from './lib/api';
import { CardEditorDrawer } from './components/CardEditorDrawer';
import { SettingsModal } from './components/SettingsModal';

const COLUMN_DOT: Record<string, string> = {
  slate: 'bg-zinc-400',
  indigo: 'bg-indigo-500',
  emerald: 'bg-emerald-500',
  amber: 'bg-amber-500',
  rose: 'bg-rose-500',
};

const PRIORITY_META: Record<Priority, { label: string; dot: string; chip: string }> = {
  high: { label: '高', dot: 'bg-rose-500', chip: 'bg-rose-50 text-rose-700 ring-rose-200/70' },
  medium: { label: '中', dot: 'bg-amber-400', chip: 'bg-amber-50 text-amber-700 ring-amber-200/70' },
  low: { label: '低', dot: 'bg-zinc-400', chip: 'bg-zinc-100 text-zinc-600 ring-zinc-200/70' },
};

function stripMdSnippet(body: string) {
  return body
    .replace(/^#+\s+/gm, '')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, '[图片]')
    .replace(/[*_`~>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 110);
}

interface Toast {
  type: 'ok' | 'err';
  text: string;
}

export default function App() {
  const [board, setBoard] = useState<BoardData | null>(null);
  const [config, setConfig] = useState<AppConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [view, setView] = useState<'docs' | 'kanban'>('docs');
  const [selectedFolder, setSelectedFolder] = useState<string>('all');
  const [alwaysOnTop, setAlwaysOnTop] = useState(false);
  const [compact, setCompact] = useState(false);
  const [search, setSearch] = useState('');
  const [priorityFilter, setPriorityFilter] = useState<'all' | Priority>('all');
  const [selectedCard, setSelectedCard] = useState<CardItem | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [quickAddCol, setQuickAddCol] = useState<string | null>(null);
  const [quickAddTitle, setQuickAddTitle] = useState('');
  const [addingColumn, setAddingColumn] = useState(false);
  const [newColumnName, setNewColumnName] = useState('');
  const [dragCardId, setDragCardId] = useState<string | null>(null);
  const [dragOverCol, setDragOverCol] = useState<string | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const showToast = useCallback((type: 'ok' | 'err', text: string) => {
    setToast({ type, text });
    window.setTimeout(() => {
      setToast((curr) => (curr?.text === text ? null : curr));
    }, 3600);
  }, []);

  const refresh = useCallback(async (force = false) => {
    if (force) setRefreshing(true);
    try {
      const [b, c] = await Promise.all([api.getBoard({ forceRefresh: force }), api.getConfig()]);
      setBoard(b);
      setConfig(c);
      setAlwaysOnTop(c.alwaysOnTop);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '拉取云端数据失败');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [showToast]);

  useEffect(() => {
    refresh(false);
    const unsubBoard = api.subscribeBoardChanges(() => {
      refresh(false);
    });
    const unsubDesktop = api.subscribeDesktopState({
      onPin: (v) => setAlwaysOnTop(v),
      onCompact: (v) => setCompact(v),
    });
    return () => {
      unsubBoard();
      unsubDesktop();
    };
  }, [refresh]);

  const filteredCards = useMemo(() => {
    if (!board) return [];
    const q = search.trim().toLowerCase();
    return board.cards.filter((card) => {
      if (view === 'docs' && selectedFolder !== 'all' && card.column !== selectedFolder) return false;
      if (priorityFilter !== 'all' && card.priority !== priorityFilter) return false;
      if (!q) return true;
      return (
        card.title.toLowerCase().includes(q) ||
        card.body.toLowerCase().includes(q) ||
        card.tags.some((t) => t.toLowerCase().includes(q)) ||
        card.fileName.toLowerCase().includes(q)
      );
    });
  }, [board, search, priorityFilter, view, selectedFolder]);

  const handleTogglePin = async () => {
    const next = await api.setAlwaysOnTop(!alwaysOnTop);
    setAlwaysOnTop(next);
    showToast('ok', next ? (isDesktop ? '窗口已置顶悬浮' : '已开启置顶偏好（桌面端原生生效）') : '已取消置顶');
  };

  const handleToggleCompact = async () => {
    const next = await api.setCompact(!compact);
    setCompact(next);
  };

  const handleCreateCard = async (column: string) => {
    const title = quickAddTitle.trim();
    if (!title) return;
    try {
      const created = await api.createCard({ column, title });
      setQuickAddTitle('');
      setQuickAddCol(null);
      await refresh(false);
      setSelectedCard(created);
      showToast('ok', `已保存到云端 ${created.relativePath}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '创建失败');
    }
  };

  const handleSaveCard = async (id: string, patch: Partial<CardItem>) => {
    try {
      const updated = await api.updateCard(id, patch);
      setSelectedCard(updated);
      await refresh(false);
      showToast('ok', `已提交到云端 ${updated.relativePath}`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleDeleteCard = async (id: string) => {
    try {
      await api.deleteCard(id);
      setSelectedCard(null);
      await refresh(false);
      showToast('ok', '已从远程仓库删除');
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleDropOnColumn = async (targetColumn: string) => {
    setDragOverCol(null);
    if (!dragCardId || !board) return;
    const card = board.cards.find((c) => c.id === dragCardId);
    setDragCardId(null);
    if (!card || card.column === targetColumn) return;
    try {
      const next = await api.moveCard(card.id, targetColumn);
      setBoard(next);
      showToast('ok', `已移动到云端 ${targetColumn}/`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '移动失败');
    }
  };

  const handleAddColumn = async () => {
    const label = newColumnName.trim();
    if (!label) return;
    try {
      await api.addColumn({ label, color: 'indigo' });
      setNewColumnName('');
      setAddingColumn(false);
      await refresh(true);
      showToast('ok', `已在云端新建目录 "${label}"`);
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '添加目录失败');
    }
  };

  const providerLabel = config?.remote.provider === 'github' ? 'GitHub' : 'CNB';
  const configured = Boolean(board?.configured);
  const currentFolderLabel = selectedFolder === 'all'
    ? '全部笔记'
    : (board?.columns.find((c) => c.id === selectedFolder)?.label || selectedFolder);

  /* ---------------- Compact Floating Sticky-Note Mode ---------------- */
  if (compact) {
    return (
      <div className="flex h-full flex-col bg-[#F6F6F7] text-zinc-900">
        <header className="flex items-center justify-between border-b border-zinc-200/80 bg-white/90 px-3.5 py-2.5 backdrop-blur">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex h-6 w-6 items-center justify-center rounded-lg bg-zinc-900 text-white">
              <Pin className="h-3.5 w-3.5 -rotate-45" />
            </div>
            <span className="text-xs font-semibold tracking-tight text-zinc-900">MdPin</span>
            <span className="rounded bg-zinc-100 px-1.5 py-0.5 text-[10px] font-medium text-zinc-500">
              {providerLabel}
            </span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleTogglePin}
              className={`rounded-lg p-1.5 transition ${
                alwaysOnTop ? 'bg-indigo-600 text-white' : 'text-zinc-500 hover:bg-zinc-100'
              }`}
              title={alwaysOnTop ? '取消置顶' : '窗口置顶'}
            >
              {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={handleToggleCompact}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 transition"
              title="展开完整视图"
            >
              <Maximize2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 transition"
              title="设置"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-3 space-y-2.5">
          {!configured ? (
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="w-full rounded-xl border border-dashed border-zinc-300 bg-white py-8 text-center text-xs text-zinc-500 hover:border-indigo-400 hover:text-indigo-600 transition"
            >
              点击连接 CNB / GitHub 仓库
            </button>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleCreateCard(board?.columns[0]?.id || 'todo');
                }}
                className="flex gap-1.5"
              >
                <input
                  type="text"
                  value={quickAddTitle}
                  onChange={(e) => setQuickAddTitle(e.target.value)}
                  placeholder="速记一条，回车直传云端..."
                  className="flex-1 rounded-xl border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 shadow-sm focus:border-indigo-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="inline-flex items-center justify-center rounded-xl bg-zinc-900 px-2.5 text-white hover:bg-indigo-600 transition"
                >
                  <Plus className="h-4 w-4" />
                </button>
              </form>

              <div className="space-y-1.5">
                {filteredCards.map((card) => (
                  <button
                    key={card.id}
                    type="button"
                    onClick={() => setSelectedCard(card)}
                    className="flex w-full items-start justify-between gap-2 rounded-xl border border-zinc-200/80 bg-white px-3 py-2.5 text-left transition hover:border-indigo-300 hover:shadow-sm"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        {card.pinned && <Pin className="h-3 w-3 shrink-0 text-indigo-500" />}
                        <span className="truncate text-xs font-medium text-zinc-900">{card.title}</span>
                      </div>
                      <span className="mt-0.5 block font-mono text-[10px] text-zinc-400">{card.column}/</span>
                    </div>
                    <span className={`mt-1 h-2 w-2 shrink-0 rounded-full ${PRIORITY_META[card.priority].dot}`} />
                  </button>
                ))}
              </div>
            </>
          )}
        </main>

        <CardEditorDrawer
          card={selectedCard}
          columns={board?.columns || []}
          onClose={() => setSelectedCard(null)}
          onSave={handleSaveCard}
          onDelete={handleDeleteCard}
        />
        <SettingsModal
          open={settingsOpen}
          config={config}
          onClose={() => setSettingsOpen(false)}
          onSaved={(next) => {
            setConfig(next);
            setAlwaysOnTop(next.alwaysOnTop);
            refresh(true);
            showToast('ok', `已连接 ${next.remote.provider.toUpperCase()} 云端仓库`);
          }}
        />
      </div>
    );
  }

  /* ---------------- Full Desktop Knowledge Base & Kanban Mode ---------------- */
  return (
    <div className="flex h-full bg-[#F6F6F7] text-zinc-900">
      {/* Left Navigation Sidebar */}
      <aside className="hidden md:flex w-60 shrink-0 flex-col border-r border-zinc-200/80 bg-[#FBFBFB]">
        {/* Brand */}
        <div className="flex items-center justify-between px-4 pt-4 pb-3">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-white shadow-sm">
              <Pin className="h-3.5 w-3.5 -rotate-45" />
            </div>
            <div>
              <h1 className="text-sm font-bold leading-none tracking-tight text-zinc-900">MdPin</h1>
              <span className="mt-1 block text-[10px] font-medium text-zinc-400">
                云端置顶知识库
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={handleTogglePin}
            title={alwaysOnTop ? '取消窗口置顶' : '窗口始终置顶'}
            className={`inline-flex h-7 w-7 items-center justify-center rounded-lg transition ${
              alwaysOnTop
                ? 'bg-indigo-600 text-white shadow-sm'
                : 'text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700'
            }`}
          >
            {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Cloud Connection Status Card */}
        <div className="px-3 pb-3">
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="group flex w-full items-center justify-between rounded-xl border border-zinc-200/80 bg-white px-3 py-2 text-left shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-zinc-300"
          >
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className={`h-1.5 w-1.5 rounded-full ${configured ? 'bg-emerald-500' : 'bg-amber-400'}`} />
                <span className="text-[11px] font-semibold text-zinc-800">
                  {configured ? `${providerLabel} 已连接` : '未连接云端'}
                </span>
                {config?.remote.hasToken && (
                  <Lock className="h-2.5 w-2.5 text-emerald-600" />
                )}
              </div>
              <p className="mt-0.5 truncate font-mono text-[10px] text-zinc-400">
                {config?.remote.repo || '点击配置 CNB / GitHub'}
              </p>
            </div>
            <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-zinc-300 transition group-hover:text-zinc-600" />
          </button>
        </div>

        {/* Search */}
        {configured && (
          <div className="px-3 pb-3">
            <div className="relative">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="搜索笔记或标签…"
                className="w-full rounded-lg border border-zinc-200/80 bg-white py-1.5 pl-8 pr-2.5 text-xs text-zinc-800 placeholder:text-zinc-400 focus:border-indigo-400 focus:outline-none"
              />
            </div>
          </div>
        )}

        {/* Views */}
        <div className="px-3 space-y-0.5">
          <button
            type="button"
            onClick={() => setView('docs')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              view === 'docs'
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5" />
            知识库视图
          </button>
          <button
            type="button"
            onClick={() => setView('kanban')}
            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
              view === 'kanban'
                ? 'bg-zinc-900 text-white shadow-sm'
                : 'text-zinc-600 hover:bg-zinc-200/50 hover:text-zinc-900'
            }`}
          >
            <LayoutGrid className="h-3.5 w-3.5" />
            看板视图
          </button>
        </div>

        {/* Folder Tree */}
        {configured && board && (
          <div className="mt-5 flex flex-1 flex-col overflow-hidden px-3">
            <div className="mb-1.5 flex items-center justify-between px-2">
              <span className="text-[10px] font-semibold uppercase tracking-wider text-zinc-400">
                云端目录
              </span>
              <button
                type="button"
                onClick={() => setAddingColumn((v) => !v)}
                className="rounded p-0.5 text-zinc-400 hover:bg-zinc-200/60 hover:text-zinc-700"
                title="新建目录"
              >
                <FolderPlus className="h-3.5 w-3.5" />
              </button>
            </div>

            {addingColumn && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleAddColumn();
                }}
                className="mb-2 flex gap-1 px-1"
              >
                <input
                  autoFocus
                  type="text"
                  value={newColumnName}
                  onChange={(e) => setNewColumnName(e.target.value)}
                  placeholder="目录名..."
                  className="w-full rounded-md border border-zinc-200 bg-white px-2 py-1 text-xs focus:border-indigo-400 focus:outline-none"
                />
                <button type="submit" className="rounded-md bg-zinc-900 px-2 text-xs text-white">
                  加
                </button>
              </form>
            )}

            <div className="flex-1 space-y-0.5 overflow-y-auto pb-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedFolder('all');
                  setView('docs');
                }}
                className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                  view === 'docs' && selectedFolder === 'all'
                    ? 'bg-zinc-200/70 text-zinc-900'
                    : 'text-zinc-600 hover:bg-zinc-200/40'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Folder className="h-3.5 w-3.5 text-zinc-400" />
                  全部笔记
                </span>
                <span className="font-mono text-[10px] text-zinc-400">{board.cards.length}</span>
              </button>

              {board.columns.map((col) => {
                const count = board.cards.filter((c) => c.column === col.id).length;
                const active = view === 'docs' && selectedFolder === col.id;
                return (
                  <button
                    key={col.id}
                    type="button"
                    onClick={() => {
                      setSelectedFolder(col.id);
                      setView('docs');
                    }}
                    className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs font-medium transition ${
                      active ? 'bg-zinc-200/70 text-zinc-900' : 'text-zinc-600 hover:bg-zinc-200/40'
                    }`}
                  >
                    <span className="flex items-center gap-2 truncate">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${COLUMN_DOT[col.color] || COLUMN_DOT.slate}`} />
                      <span className="truncate">{col.label}</span>
                    </span>
                    <span className="font-mono text-[10px] text-zinc-400">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Bottom Actions */}
        <div className="mt-auto border-t border-zinc-200/70 p-2.5 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={handleToggleCompact}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/50 hover:text-zinc-800 transition"
            title="切换迷你便签模式"
          >
            <Minimize2 className="h-3.5 w-3.5" />
            迷你
          </button>
          <button
            type="button"
            onClick={() => refresh(true)}
            disabled={refreshing || !configured}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/50 hover:text-zinc-800 disabled:opacity-40 transition"
            title="重新拉取云端最新数据"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
            刷新
          </button>
          <button
            type="button"
            onClick={() => setSettingsOpen(true)}
            className="flex flex-1 items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-medium text-zinc-500 hover:bg-zinc-200/50 hover:text-zinc-800 transition"
            title="设置与加密密钥"
          >
            <Settings className="h-3.5 w-3.5" />
            设置
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex flex-1 flex-col min-w-0">
        {/* Top Context Header */}
        <header className="flex items-center justify-between gap-3 border-b border-zinc-200/80 bg-white/80 px-6 py-3.5 backdrop-blur">
          <div className="flex items-center gap-3 min-w-0">
            <h2 className="text-base font-semibold tracking-tight text-zinc-900 truncate">
              {!configured ? '开始使用' : view === 'docs' ? currentFolderLabel : '看板工作台'}
            </h2>
            {configured && (
              <span className="rounded-full bg-zinc-100 px-2.5 py-0.5 font-mono text-[11px] font-medium text-zinc-500">
                {filteredCards.length} 篇
              </span>
            )}
          </div>

          <div className="flex items-center gap-2">
            {configured && (
              <div className="hidden sm:flex items-center gap-1 rounded-lg bg-zinc-100/80 p-0.5">
                {(['all', 'high', 'medium', 'low'] as const).map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPriorityFilter(p)}
                    className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                      priorityFilter === p
                        ? 'bg-white text-zinc-900 shadow-sm'
                        : 'text-zinc-500 hover:text-zinc-800'
                    }`}
                  >
                    {p === 'all' ? '全部' : `${PRIORITY_META[p].label}优`}
                  </button>
                ))}
              </div>
            )}

            {/* Mobile quick actions */}
            <button
              type="button"
              onClick={handleTogglePin}
              className={`md:hidden inline-flex h-8 w-8 items-center justify-center rounded-lg border ${
                alwaysOnTop ? 'border-indigo-600 bg-indigo-600 text-white' : 'border-zinc-200 bg-white text-zinc-600'
              }`}
            >
              {alwaysOnTop ? <Pin className="h-3.5 w-3.5" /> : <PinOff className="h-3.5 w-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="md:hidden inline-flex h-8 items-center gap-1 rounded-lg bg-zinc-900 px-2.5 text-xs font-medium text-white"
            >
              <Settings className="h-3.5 w-3.5" />
            </button>
          </div>
        </header>

        {/* Workspace Canvas */}
        <main className="flex-1 overflow-auto p-6">
          {loading ? (
            <div className="flex h-full items-center justify-center text-sm text-zinc-400">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> 正在从云端拉取知识库…
            </div>
          ) : !configured ? (
            <div className="flex h-full items-center justify-center animate-fade-up">
              <div className="w-full max-w-md rounded-3xl border border-zinc-200/80 bg-white p-8 text-center shadow-[0_8px_30px_rgba(0,0,0,0.04)]">
                <div className="mx-auto mb-5 flex h-12 w-12 items-center justify-center rounded-2xl bg-zinc-900 text-white shadow-sm">
                  <Sparkles className="h-5 w-5" />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-zinc-900">
                  欢迎使用 MdPin
                </h2>
                <p className="mt-2.5 text-xs leading-relaxed text-zinc-500">
                  纯云端、无本地残留的个人 Markdown 知识库与看板。
                  连接你的 <strong className="text-zinc-800">CNB</strong> 或{' '}
                  <strong className="text-zinc-800">GitHub</strong> 私密仓库即可开始，密钥经{' '}
                  <strong className="text-zinc-800">AES-256-GCM</strong> 加密存储。
                </p>

                <div className="mt-6 grid grid-cols-3 gap-2 text-[11px] text-zinc-500">
                  <div className="rounded-xl bg-zinc-50 px-2.5 py-2">
                    <Cloud className="mx-auto mb-1 h-4 w-4 text-indigo-500" />
                    纯云端存储
                  </div>
                  <div className="rounded-xl bg-zinc-50 px-2.5 py-2">
                    <Lock className="mx-auto mb-1 h-4 w-4 text-emerald-500" />
                    密钥加密
                  </div>
                  <div className="rounded-xl bg-zinc-50 px-2.5 py-2">
                    <Pin className="mx-auto mb-1 h-4 w-4 text-amber-500" />
                    窗口置顶
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setSettingsOpen(true)}
                  className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-zinc-900 px-4 py-2.5 text-xs font-semibold text-white shadow-sm transition hover:bg-indigo-600"
                >
                  <Settings className="h-4 w-4" />
                  配置 CNB / GitHub 仓库
                </button>
              </div>
            </div>
          ) : !board ? (
            <div className="flex h-full items-center justify-center text-sm text-rose-500">
              无法加载云端数据
            </div>
          ) : view === 'docs' ? (
            <div className="mx-auto max-w-5xl space-y-5 animate-fade-up">
              {/* Quick Create Bar */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const col = selectedFolder === 'all' ? (board.columns[0]?.id || 'todo') : selectedFolder;
                  handleCreateCard(col);
                }}
                className="flex items-center gap-2.5 rounded-2xl border border-zinc-200/80 bg-white px-4 py-2.5 shadow-[0_1px_3px_rgba(0,0,0,0.03)] focus-within:border-indigo-400 focus-within:ring-2 focus-within:ring-indigo-100 transition"
              >
                <Plus className="h-4 w-4 shrink-0 text-zinc-400" />
                <input
                  type="text"
                  value={quickAddTitle}
                  onChange={(e) => setQuickAddTitle(e.target.value)}
                  placeholder="新建笔记标题，按回车立即写入云端仓库…"
                  className="flex-1 bg-transparent text-sm text-zinc-900 placeholder:text-zinc-400 focus:outline-none"
                />
                <button
                  type="submit"
                  className="rounded-xl bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white transition hover:bg-indigo-600"
                >
                  创建笔记
                </button>
              </form>

              {/* Notes Grid */}
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                {filteredCards.map((card) => {
                  const snippet = stripMdSnippet(card.body);
                  return (
                    <article
                      key={card.id}
                      onClick={() => setSelectedCard(card)}
                      className="group flex cursor-pointer flex-col rounded-2xl border border-zinc-200/80 bg-white p-4 shadow-[0_1px_2px_rgba(0,0,0,0.02)] transition hover:-translate-y-0.5 hover:border-zinc-300 hover:shadow-md"
                    >
                      <div className="mb-2.5 flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-zinc-100 px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-500">
                          {card.column}/
                        </span>
                        <div className="flex items-center gap-1.5">
                          {card.pinned && <Pin className="h-3 w-3 text-indigo-500" />}
                          <span className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ${PRIORITY_META[card.priority].chip}`}>
                            {PRIORITY_META[card.priority].label}
                          </span>
                        </div>
                      </div>

                      <h3 className="text-sm font-semibold tracking-tight text-zinc-900 group-hover:text-indigo-700 transition line-clamp-1">
                        {card.title}
                      </h3>

                      <p className="mt-1.5 flex-1 line-clamp-2 text-xs leading-relaxed text-zinc-500">
                        {snippet || '点击编辑 Markdown 内容，支持粘贴图片预览…'}
                      </p>

                      {(card.tags.length > 0 || card.due) && (
                        <div className="mt-3.5 flex flex-wrap items-center justify-between gap-1.5 pt-2.5 border-t border-zinc-100 text-[10px] text-zinc-400">
                          <div className="flex flex-wrap gap-1">
                            {card.tags.slice(0, 3).map((tag) => (
                              <span key={tag} className="rounded bg-indigo-50/80 px-1.5 py-0.5 font-medium text-indigo-600">
                                #{tag}
                              </span>
                            ))}
                          </div>
                          {card.due && (
                            <span className="inline-flex items-center gap-1">
                              <Calendar className="h-3 w-3" /> {card.due}
                            </span>
                          )}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {filteredCards.length === 0 && (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-zinc-300 bg-white/60 py-16 text-xs text-zinc-400">
                  <FileText className="mb-2 h-6 w-6 opacity-50" />
                  当前目录暂无笔记，在上方输入标题即可创建
                </div>
              )}
            </div>
          ) : (
            /* Kanban Board View */
            <div className="flex h-full items-start gap-4 overflow-x-auto pb-4 animate-fade-up">
              {board.columns.map((col) => {
                const colCards = filteredCards.filter((c) => c.column === col.id);
                const isOver = dragOverCol === col.id;
                return (
                  <section
                    key={col.id}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDragOverCol(col.id);
                    }}
                    onDragLeave={() => setDragOverCol((curr) => (curr === col.id ? null : curr))}
                    onDrop={() => handleDropOnColumn(col.id)}
                    className={`flex max-h-full w-[290px] xl:w-[308px] shrink-0 flex-col rounded-2xl border transition ${
                      isOver
                        ? 'border-indigo-400 bg-indigo-50/40 ring-2 ring-indigo-200/60'
                        : 'border-zinc-200/80 bg-[#EFEFF1]/80'
                    }`}
                  >
                    <div className="flex items-center justify-between px-3.5 py-3">
                      <div className="flex items-center gap-2">
                        <span className={`h-2 w-2 rounded-full ${COLUMN_DOT[col.color] || COLUMN_DOT.slate}`} />
                        <h3 className="text-xs font-semibold text-zinc-800">{col.label}</h3>
                        <span className="rounded-full bg-white px-2 py-0.5 font-mono text-[10px] font-medium text-zinc-500 ring-1 ring-zinc-200/70">
                          {colCards.length}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setQuickAddCol(col.id);
                          setQuickAddTitle('');
                        }}
                        className="rounded-lg p-1 text-zinc-400 hover:bg-white hover:text-zinc-800 transition"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {quickAddCol === col.id && (
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          handleCreateCard(col.id);
                        }}
                        className="mx-2.5 mb-2.5 space-y-2 rounded-xl border border-indigo-200 bg-white p-2.5 shadow-sm"
                      >
                        <input
                          autoFocus
                          type="text"
                          value={quickAddTitle}
                          onChange={(e) => setQuickAddTitle(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') setQuickAddCol(null);
                          }}
                          placeholder="输入标题，回车保存到云端…"
                          className="w-full text-xs text-zinc-800 placeholder:text-zinc-400 focus:outline-none"
                        />
                        <div className="flex justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => setQuickAddCol(null)}
                            className="rounded-md px-2 py-1 text-[11px] text-zinc-500 hover:bg-zinc-100"
                          >
                            取消
                          </button>
                          <button
                            type="submit"
                            className="rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-indigo-600"
                          >
                            创建
                          </button>
                        </div>
                      </form>
                    )}

                    <div className="flex-1 space-y-2 overflow-y-auto px-2.5 pb-3">
                      {colCards.map((card) => {
                        const snippet = stripMdSnippet(card.body);
                        return (
                          <article
                            key={card.id}
                            draggable
                            onDragStart={() => setDragCardId(card.id)}
                            onDragEnd={() => {
                              setDragCardId(null);
                              setDragOverCol(null);
                            }}
                            onClick={() => setSelectedCard(card)}
                            className={`cursor-pointer rounded-xl border border-zinc-200/80 bg-white p-3.5 shadow-[0_1px_2px_rgba(0,0,0,0.03)] transition hover:border-zinc-300 hover:shadow-md ${
                              dragCardId === card.id ? 'opacity-40' : ''
                            }`}
                          >
                            <div className="mb-1.5 flex items-center justify-between gap-2">
                              <span
                                className={`inline-flex items-center rounded-md px-1.5 py-0.5 text-[10px] font-medium ring-1 ${PRIORITY_META[card.priority].chip}`}
                              >
                                {PRIORITY_META[card.priority].label}优先级
                              </span>
                              {card.pinned && <Pin className="h-3 w-3 text-indigo-500" />}
                            </div>
                            <h4 className="text-sm font-medium leading-snug text-zinc-900">{card.title}</h4>
                            {snippet && (
                              <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-zinc-500">{snippet}</p>
                            )}
                          </article>
                        );
                      })}
                    </div>
                  </section>
                );
              })}

              <div className="w-48 shrink-0">
                {addingColumn ? (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      handleAddColumn();
                    }}
                    className="space-y-2 rounded-2xl border border-zinc-200 bg-white p-3 shadow-sm"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={newColumnName}
                      onChange={(e) => setNewColumnName(e.target.value)}
                      placeholder="新目录名..."
                      className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1.5 text-xs focus:border-indigo-400 focus:bg-white focus:outline-none"
                    />
                    <div className="flex justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAddingColumn(false)}
                        className="rounded-md px-2 py-1 text-xs text-zinc-500 hover:bg-zinc-100"
                      >
                        取消
                      </button>
                      <button
                        type="submit"
                        className="rounded-md bg-zinc-900 px-2.5 py-1 text-xs font-medium text-white hover:bg-indigo-600"
                      >
                        添加
                      </button>
                    </div>
                  </form>
                ) : (
                  <button
                    type="button"
                    onClick={() => setAddingColumn(true)}
                    className="flex w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-zinc-300 py-3 text-xs font-medium text-zinc-500 hover:border-indigo-300 hover:bg-white hover:text-indigo-600 transition"
                  >
                    <Columns3 className="h-3.5 w-3.5" />
                    新增目录
                  </button>
                )}
              </div>
            </div>
          )}
        </main>
      </div>

      <CardEditorDrawer
        card={selectedCard}
        columns={board?.columns || []}
        onClose={() => setSelectedCard(null)}
        onSave={handleSaveCard}
        onDelete={handleDeleteCard}
      />

      <SettingsModal
        open={settingsOpen}
        config={config}
        onClose={() => setSettingsOpen(false)}
        onSaved={(next) => {
          setConfig(next);
          setAlwaysOnTop(next.alwaysOnTop);
          refresh(true);
          showToast('ok', `已连接 ${next.remote.provider.toUpperCase()} 云端仓库`);
        }}
      />

      {toast && (
        <div
          className={`animate-fade-up fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-xl px-3.5 py-2.5 text-xs font-medium shadow-lg ring-1 ${
            toast.type === 'ok' ? 'bg-zinc-900 text-white ring-zinc-800' : 'bg-rose-600 text-white ring-rose-500'
          }`}
        >
          {toast.type === 'ok' ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-400" />
          ) : (
            <AlertCircle className="h-4 w-4 text-rose-200" />
          )}
          <span>{toast.text}</span>
        </div>
      )}
    </div>
  );
}
