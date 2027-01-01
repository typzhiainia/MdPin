import { useEffect, useMemo, useRef, useState } from 'react';
import { marked } from 'marked';
import {
  X,
  Pin,
  Trash2,
  FileCode2,
  Eye,
  PenLine,
  Save,
  Calendar,
  Tag,
  Plus,
  ImagePlus,
  Loader2,
} from 'lucide-react';
import type { CardItem, ColumnDef, Priority } from '../types';
import { api, isDesktop } from '../lib/api';

interface CardEditorDrawerProps {
  card: CardItem | null;
  columns: ColumnDef[];
  onClose: () => void;
  onSave: (id: string, patch: Partial<CardItem>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const PRIORITY_OPTIONS: Array<{ value: Priority; label: string; dot: string }> = [
  { value: 'low', label: '低', dot: 'bg-slate-400' },
  { value: 'medium', label: '中', dot: 'bg-amber-400' },
  { value: 'high', label: '高', dot: 'bg-rose-500' },
];

export function CardEditorDrawer({ card, columns, onClose, onSave, onDelete }: CardEditorDrawerProps) {
  const [title, setTitle] = useState('');
  const [column, setColumn] = useState('todo');
  const [priority, setPriority] = useState<Priority>('medium');
  const [due, setDue] = useState('');
  const [pinned, setPinned] = useState(false);
  const [tags, setTags] = useState<string[]>([]);
  const [tagInput, setTagInput] = useState('');
  const [body, setBody] = useState('');
  const [tab, setTab] = useState<'write' | 'preview' | 'raw'>('write');
  const [rawContent, setRawContent] = useState('');
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [assetUrls, setAssetUrls] = useState<Record<string, string>>({});
  const fileInputRef = useRef<HTMLInputElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!card) return;
    setTitle(card.title);
    setColumn(card.column);
    setPriority(card.priority);
    setDue(card.due || '');
    setPinned(card.pinned);
    setTags(card.tags || []);
    setTagInput('');
    setBody(card.body || '');
    setTab('write');
    setUploadError('');
    setConfirmDelete(false);
  }, [card]);

  useEffect(() => {
    if (card && tab === 'raw') {
      api.getRawMarkdown(card.id)
        .then((res) => setRawContent(res.content))
        .catch(() => setRawContent('无法读取原始 Markdown 文件'));
    }
  }, [card, tab]);

  // Resolve local ../assets/<file> images to data URLs in Electron desktop mode
  useEffect(() => {
    if (!isDesktop || tab !== 'preview') return;
    const matches = Array.from(body.matchAll(/(?:\.\.\/)?assets\/([^\s)"'>]+)/g));
    const names = Array.from(new Set(matches.map((m) => decodeURIComponent(m[1]))));
    const missing = names.filter((n) => !assetUrls[n]);
    if (missing.length === 0) return;

    let cancelled = false;
    Promise.all(
      missing.map(async (name) => {
        try {
          const url = await api.readAssetDataUrl(name);
          return [name, url] as const;
        } catch {
          return [name, ''] as const;
        }
      }),
    ).then((pairs) => {
      if (cancelled) return;
      setAssetUrls((prev) => {
        const next = { ...prev };
        for (const [k, v] of pairs) {
          if (v) next[k] = v;
        }
        return next;
      });
    });

    return () => {
      cancelled = true;
    };
  }, [body, tab, assetUrls]);

  const previewHtml = useMemo(() => {
    const rewritten = (body || '*暂无正文内容*').replace(
      /!\[([^\]]*)\]\((?:\.\.\/)?assets\/([^)\s]+)\)/g,
      (_match, alt, rawName) => {
        const decoded = decodeURIComponent(rawName);
        if (isDesktop && assetUrls[decoded]) {
          return `![${alt}](${assetUrls[decoded]})`;
        }
        return `![${alt}](/api/assets/${encodeURIComponent(decoded)})`;
      },
    );
    return marked.parse(rewritten, { async: false }) as string;
  }, [body, assetUrls]);

  const insertAtCursor = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      setBody((prev) => `${prev}${prev && !prev.endsWith('\n') ? '\n' : ''}${snippet}\n`);
      return;
    }
    const start = el.selectionStart ?? body.length;
    const end = el.selectionEnd ?? body.length;
    const next = `${body.slice(0, start)}${snippet}${body.slice(end)}`;
    setBody(next);
    window.requestAnimationFrame(() => {
      el.focus();
      const pos = start + snippet.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const uploadImageFiles = async (files: FileList | File[]) => {
    const images = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (images.length === 0) return;
    setUploading(true);
    setUploadError('');
    try {
      for (const file of images) {
        const dataBase64 = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ''));
          reader.onerror = () => reject(new Error('读取图片失败'));
          reader.readAsDataURL(file);
        });
        const saved = await api.saveAsset({
          name: file.name || 'screenshot.png',
          dataBase64,
          mimeType: file.type || 'image/png',
        });
        if (isDesktop) {
          const dataUrl = await api.readAssetDataUrl(saved.fileName).catch(() => '');
          if (dataUrl) {
            setAssetUrls((prev) => ({ ...prev, [saved.fileName]: dataUrl }));
          }
        }
        const alt = (file.name || 'image').replace(/\.[^.]+$/, '');
        insertAtCursor(`\n![${alt}](${saved.relativePath})\n`);
      }
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : '图片上传失败');
    } finally {
      setUploading(false);
    }
  };

  if (!card) return null;

  const handleSave = async () => {
    setSaving(true);
    try {
      await onSave(card.id, { title: title.trim() || card.title, column, priority, due, pinned, tags, body });
    } finally {
      setSaving(false);
    }
  };

  const addTag = () => {
    const clean = tagInput.trim().replace(/^#/, '');
    if (clean && !tags.includes(clean)) {
      setTags([...tags, clean]);
    }
    setTagInput('');
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      handleSave();
    } else if (e.key === 'Escape') {
      onClose();
    }
  };

  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-slate-900/20 backdrop-blur-[1px]" onClick={onClose}>
      <div
        className="flex h-full w-full max-w-xl flex-col bg-white shadow-2xl border-l border-slate-200"
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
          <div className="flex items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] text-slate-600 truncate max-w-[260px]">
              <FileCode2 className="h-3.5 w-3.5 shrink-0 text-slate-400" />
              {card.relativePath}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPinned((v) => !v)}
              title={pinned ? '取消卡片置顶' : '置顶此卡片'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-lg transition ${
                pinned
                  ? 'bg-indigo-50 text-indigo-600 ring-1 ring-indigo-200'
                  : 'text-slate-400 hover:bg-slate-100 hover:text-slate-700'
              }`}
            >
              <Pin className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onClose}
              className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Title & Metadata */}
        <div className="space-y-3 border-b border-slate-100 px-5 py-4">
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="任务标题..."
            className="w-full bg-transparent text-lg font-semibold text-slate-900 placeholder:text-slate-400 focus:outline-none"
          />

          <div className="grid grid-cols-3 gap-2.5">
            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500">所在列</span>
              <select
                value={column}
                onChange={(e) => setColumn(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
              >
                {columns.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="text-[11px] font-medium text-slate-500">优先级</span>
              <select
                value={priority}
                onChange={(e) => setPriority(e.target.value as Priority)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
              >
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}优先级
                  </option>
                ))}
              </select>
            </label>

            <label className="space-y-1">
              <span className="flex items-center gap-1 text-[11px] font-medium text-slate-500">
                <Calendar className="h-3 w-3" /> 截止日期
              </span>
              <input
                type="date"
                value={due}
                onChange={(e) => setDue(e.target.value)}
                className="w-full rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 text-xs text-slate-700 focus:border-indigo-400 focus:bg-white focus:outline-none"
              />
            </label>
          </div>

          {/* Tags */}
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <Tag className="h-3.5 w-3.5 text-slate-400 mr-0.5" />
            {tags.map((tag) => (
              <span
                key={tag}
                className="inline-flex items-center gap-1 rounded-md bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700"
              >
                #{tag}
                <button
                  type="button"
                  onClick={() => setTags(tags.filter((t) => t !== tag))}
                  className="text-indigo-400 hover:text-indigo-700"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ))}
            <div className="inline-flex items-center gap-1">
              <input
                type="text"
                value={tagInput}
                onChange={(e) => setTagInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ',') {
                    e.preventDefault();
                    addTag();
                  }
                }}
                placeholder="添加标签..."
                className="w-24 rounded-md border border-dashed border-slate-300 bg-transparent px-2 py-0.5 text-xs text-slate-700 placeholder:text-slate-400 focus:border-indigo-400 focus:outline-none"
              />
              {tagInput.trim() && (
                <button
                  type="button"
                  onClick={addTag}
                  className="rounded p-0.5 text-indigo-600 hover:bg-indigo-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Editor Tabs */}
        <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-slate-50/70 px-5 py-1.5">
          <div className="flex items-center gap-1">
            {[
              { id: 'write', label: '编辑', icon: PenLine },
              { id: 'preview', label: '预览', icon: Eye },
              { id: 'raw', label: '原始 .md', icon: FileCode2 },
            ].map(({ id, label, icon: Icon }) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id as 'write' | 'preview' | 'raw')}
                className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition ${
                  tab === id
                    ? 'bg-white text-slate-900 shadow-sm ring-1 ring-slate-200/80'
                    : 'text-slate-500 hover:text-slate-800'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>

          {tab === 'write' && (
            <div className="flex items-center gap-2">
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files) uploadImageFiles(e.target.files);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={uploading}
                onClick={() => fileInputRef.current?.click()}
                title="上传图片到 assets/（也支持直接 Ctrl+V 粘贴或拖拽）"
                className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-indigo-600 disabled:opacity-50 transition"
              >
                {uploading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ImagePlus className="h-3.5 w-3.5" />}
                <span>{uploading ? '上传中...' : '插入图片'}</span>
              </button>
            </div>
          )}
        </div>

        {/* Content Area */}
        <div
          className="flex-1 overflow-y-auto px-5 py-4"
          onDragOver={(e) => {
            if (tab === 'write' && e.dataTransfer.types.includes('Files')) {
              e.preventDefault();
            }
          }}
          onDrop={(e) => {
            if (tab === 'write' && e.dataTransfer.files?.length) {
              const hasImage = Array.from(e.dataTransfer.files).some((f) => f.type.startsWith('image/'));
              if (hasImage) {
                e.preventDefault();
                uploadImageFiles(e.dataTransfer.files);
              }
            }
          }}
        >
          {uploadError && (
            <div className="mb-3 rounded-lg bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {uploadError}
            </div>
          )}
          {tab === 'write' && (
            <textarea
              ref={textareaRef}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onPaste={(e) => {
                const items = Array.from(e.clipboardData?.items || []);
                const imageFiles = items
                  .filter((it) => it.kind === 'file' && it.type.startsWith('image/'))
                  .map((it) => it.getAsFile())
                  .filter((f): f is File => Boolean(f));
                if (imageFiles.length > 0) {
                  e.preventDefault();
                  uploadImageFiles(imageFiles);
                }
              }}
              placeholder="使用 Markdown 记录任务详情、待办清单、代码块…（支持直接粘贴截图或拖拽图片）"
              className="h-full min-h-[260px] w-full resize-none bg-transparent font-mono text-sm leading-relaxed text-slate-800 placeholder:text-slate-400 focus:outline-none"
            />
          )}
          {tab === 'preview' && (
            <div
              className="md-preview"
              dangerouslySetInnerHTML={{ __html: previewHtml }}
            />
          )}
          {tab === 'raw' && (
            <pre className="whitespace-pre-wrap rounded-xl bg-slate-900 p-4 font-mono text-xs leading-relaxed text-slate-100">
              {rawContent || '加载中...'}
            </pre>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-5 py-3">
          <div>
            {confirmDelete ? (
              <div className="flex items-center gap-2">
                <span className="text-xs text-rose-600">确定删除此 .md 文件？</span>
                <button
                  type="button"
                  onClick={() => onDelete(card.id)}
                  className="rounded-lg bg-rose-600 px-2.5 py-1 text-xs font-medium text-white hover:bg-rose-700"
                >
                  确认删除
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="rounded-lg px-2 py-1 text-xs text-slate-500 hover:bg-slate-200/70"
                >
                  取消
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium text-rose-600 hover:bg-rose-50 transition"
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <span className="hidden sm:inline text-[11px] text-slate-400">Ctrl/⌘ + S 保存</span>
            <button
              type="button"
              onClick={handleSave}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-3.5 py-1.5 text-xs font-medium text-white shadow-sm hover:bg-indigo-700 disabled:opacity-50 transition"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? '保存中...' : '保存并写入文件'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
