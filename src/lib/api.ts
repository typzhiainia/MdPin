import type { AppConfig, BoardData, CardItem, ConfigPatch, RemoteProvider } from '../types';

const desktop = typeof window !== 'undefined' ? window.mdpinDesktop : undefined;
const tauriInternals = typeof window !== 'undefined'
  ? (window as unknown as { __TAURI_INTERNALS__?: { invoke: <T>(cmd: string, args?: Record<string, unknown>) => Promise<T> } }).__TAURI_INTERNALS__
  : undefined;

export const isTauri = Boolean(tauriInternals?.invoke);
export const isDesktop = Boolean(desktop?.isDesktop || isTauri);

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  if (!tauriInternals?.invoke) {
    throw new Error('Tauri runtime not available');
  }
  return tauriInternals.invoke<T>(cmd, args);
}

async function httpJson<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json', ...(init?.headers || {}) },
    ...init,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `请求失败 (${res.status})`);
  }
  return data as T;
}

export const api = {
  async getBoard(opts?: { forceRefresh?: boolean }): Promise<BoardData> {
    if (desktop) return desktop.getBoard(opts);
    const qs = opts?.forceRefresh ? '?refresh=1' : '';
    return httpJson<BoardData>(`/api/board${qs}`);
  },
  async createCard(input: Partial<CardItem>): Promise<CardItem> {
    if (desktop) return desktop.createCard(input);
    return httpJson<CardItem>('/api/cards', {
      method: 'POST',
      body: JSON.stringify(input),
    });
  },
  async updateCard(id: string, patch: Partial<CardItem>): Promise<CardItem> {
    if (desktop) return desktop.updateCard(id, patch);
    return httpJson<CardItem>(`/api/cards/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  },
  async moveCard(id: string, column: string): Promise<BoardData> {
    if (desktop) return desktop.moveCard(id, column);
    return httpJson<BoardData>(`/api/cards/${encodeURIComponent(id)}/move`, {
      method: 'POST',
      body: JSON.stringify({ column }),
    });
  },
  async deleteCard(id: string): Promise<{ deleted: boolean; id: string }> {
    if (desktop) return desktop.deleteCard(id);
    return httpJson(`/api/cards/${encodeURIComponent(id)}`, { method: 'DELETE' });
  },
  async addColumn(input: { label: string; id?: string; color?: string }) {
    if (desktop) return desktop.addColumn(input);
    return httpJson('/api/columns', { method: 'POST', body: JSON.stringify(input) });
  },
  async getRawMarkdown(id: string): Promise<{ id: string; relativePath: string; content: string }> {
    if (desktop) return desktop.getRawMarkdown(id);
    return httpJson(`/api/cards/${encodeURIComponent(id)}/raw`);
  },
  async saveAsset(payload: { name: string; dataBase64: string; mimeType?: string }) {
    if (desktop) return desktop.saveAsset(payload);
    return httpJson<{ fileName: string; relativePath: string; url: string; size: number }>('/api/assets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async readAssetDataUrl(fileName: string): Promise<string> {
    if (desktop) {
      const res = await desktop.readAsset(fileName);
      return res.dataUrl;
    }
    return `/api/assets/${encodeURIComponent(fileName)}`;
  },
  async getConfig(): Promise<AppConfig> {
    if (desktop) return desktop.getConfig();
    if (isTauri) return tauriInvoke<AppConfig>('get_config');
    return httpJson<AppConfig>('/api/config');
  },
  async saveConfig(patch: ConfigPatch): Promise<AppConfig> {
    if (desktop) return desktop.saveConfig(patch);
    if (isTauri) return tauriInvoke<AppConfig>('save_config', { patch });
    return httpJson<AppConfig>('/api/config', { method: 'PUT', body: JSON.stringify(patch) });
  },
  async remoteTest(payload?: { provider?: RemoteProvider; repo?: string; branch?: string; token?: string }) {
    if (desktop) return desktop.remoteTest(payload);
    return httpJson<{
      ok: boolean;
      provider: RemoteProvider;
      repo: string;
      branch: string;
      defaultBranch: string;
      private: boolean;
    }>('/api/remote/test', {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  },
  async setAlwaysOnTop(value: boolean): Promise<boolean> {
    if (desktop) return desktop.setAlwaysOnTop(value);
    if (isTauri) return tauriInvoke<boolean>('set_always_on_top', { value });
    const cfg = await httpJson<AppConfig>('/api/config', {
      method: 'PUT',
      body: JSON.stringify({ alwaysOnTop: value }),
    });
    return cfg.alwaysOnTop;
  },
  async setOpacity(value: number): Promise<number> {
    if (desktop) return desktop.setOpacity(value);
    if (isTauri) return value;
    const cfg = await httpJson<AppConfig>('/api/config', {
      method: 'PUT',
      body: JSON.stringify({ opacity: value }),
    });
    return cfg.opacity;
  },
  async setCompact(value: boolean): Promise<boolean> {
    if (desktop) return desktop.setCompact(value);
    if (isTauri) return tauriInvoke<boolean>('set_compact', { value });
    return value;
  },
  subscribeBoardChanges(onChange: () => void): () => void {
    if (desktop || isTauri) return () => {};
    const source = new EventSource('/api/events');
    const handler = () => onChange();
    source.addEventListener('board-changed', handler);
    return () => {
      source.removeEventListener('board-changed', handler);
      source.close();
    };
  },
  subscribeDesktopState(handlers: { onPin?: (v: boolean) => void; onCompact?: (v: boolean) => void }): () => void {
    if (!desktop) return () => {};
    const unsubs: Array<() => void> = [];
    if (handlers.onPin) unsubs.push(desktop.onPinChanged(handlers.onPin));
    if (handlers.onCompact) unsubs.push(desktop.onCompactChanged(handlers.onCompact));
    return () => unsubs.forEach((fn) => fn());
  },
  async getAppVersion(): Promise<string> {
    if (desktop) return desktop.getAppVersion();
    if (isTauri) return tauriInvoke<string>('get_app_version');
    return '0.1.0';
  },
  async checkUpdate() {
    if (desktop) return desktop.checkUpdate();
    return { state: 'dev' as const, version: '0.1.0', message: '浏览器预览模式不支持自动更新，打包为桌面版后生效' };
  },
  async downloadUpdate() {
    if (desktop) return desktop.downloadUpdate();
  },
  async installUpdate() {
    if (desktop) return desktop.installUpdate();
  },
  subscribeUpdateStatus(cb: (status: import('../types').UpdateStatus) => void): () => void {
    if (!desktop) return () => {};
    return desktop.onUpdateStatus(cb);
  },
};
