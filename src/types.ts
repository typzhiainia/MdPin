export type Priority = 'low' | 'medium' | 'high';
export type RemoteProvider = 'cnb' | 'github';

export interface ColumnDef {
  id: string;
  label: string;
  color: string;
}

export interface CardItem {
  id: string;
  title: string;
  column: string;
  priority: Priority;
  tags: string[];
  due: string;
  order: number;
  pinned: boolean;
  createdAt: string;
  updatedAt: string;
  body: string;
  fileName: string;
  filePath: string;
  relativePath: string;
}

export interface BoardData {
  mode: 'remote';
  configured: boolean;
  provider: RemoteProvider;
  repo: string;
  branch: string;
  workspaceDir?: string;
  name: string;
  columns: ColumnDef[];
  cards: CardItem[];
}

export interface RemoteConfig {
  provider: RemoteProvider;
  repo: string;
  branch: string;
  basePath: string;
  hasToken: boolean;
  encrypted: boolean;
  authorName: string;
  authorEmail: string;
}

export interface AppConfig {
  alwaysOnTop: boolean;
  opacity: number;
  remote: RemoteConfig;
}

export interface ConfigPatch {
  alwaysOnTop?: boolean;
  opacity?: number;
  remote?: {
    provider?: RemoteProvider;
    repo?: string;
    branch?: string;
    basePath?: string;
    token?: string;
    clearToken?: boolean;
    authorName?: string;
    authorEmail?: string;
  };
}

export interface DesktopBridge {
  isDesktop: boolean;
  getWindowState: () => Promise<{ alwaysOnTop: boolean; compact: boolean; opacity: number }>;
  setAlwaysOnTop: (value: boolean) => Promise<boolean>;
  setOpacity: (value: number) => Promise<number>;
  setCompact: (value: boolean) => Promise<boolean>;
  getBoard: (opts?: { forceRefresh?: boolean }) => Promise<BoardData>;
  createCard: (input: Partial<CardItem>) => Promise<CardItem>;
  updateCard: (id: string, patch: Partial<CardItem>) => Promise<CardItem>;
  moveCard: (id: string, column: string) => Promise<BoardData>;
  deleteCard: (id: string) => Promise<{ deleted: boolean; id: string }>;
  addColumn: (input: { id?: string; label: string; color?: string }) => Promise<unknown>;
  getRawMarkdown: (id: string) => Promise<{ id: string; relativePath: string; content: string }>;
  saveAsset: (payload: { name: string; dataBase64: string; mimeType?: string }) => Promise<{
    fileName: string;
    relativePath: string;
    url: string;
    size: number;
  }>;
  readAsset: (fileName: string) => Promise<{ fileName: string; mimeType: string; dataUrl: string }>;
  getConfig: () => Promise<AppConfig>;
  saveConfig: (body: ConfigPatch) => Promise<AppConfig>;
  remoteTest: (payload?: { provider?: RemoteProvider; repo?: string; branch?: string; token?: string }) => Promise<{
    ok: boolean;
    provider: RemoteProvider;
    repo: string;
    branch: string;
    defaultBranch: string;
    private: boolean;
  }>;
  getAppVersion: () => Promise<string>;
  checkUpdate: () => Promise<UpdateStatus>;
  downloadUpdate: () => Promise<unknown>;
  installUpdate: () => Promise<unknown>;
  onUpdateStatus: (cb: (status: UpdateStatus) => void) => () => void;
  onPinChanged: (cb: (value: boolean) => void) => () => void;
  onCompactChanged: (cb: (value: boolean) => void) => () => void;
}

export interface UpdateStatus {
  state: 'idle' | 'checking' | 'available' | 'up-to-date' | 'downloading' | 'downloaded' | 'error' | 'dev';
  version?: string;
  percent?: number;
  message?: string;
  releaseNotes?: string;
}

declare global {
  interface Window {
    mdpinDesktop?: DesktopBridge;
  }
}
