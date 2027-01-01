# MdPin

> **纯云端 · 无本地数据 · 密钥 AES-256-GCM 加密 · 可置顶桌面 Markdown 知识库 & 看板**

MdPin 是一个极简的跨平台桌面软件（Windows / macOS / Linux），让你随时将个人知识库与待办看板**置顶悬浮在屏幕角落**。所有 `.md` 笔记与 `assets/` 图片直接拉取自你的 **CNB** 或 **GitHub** 私密仓库，**本地不保存任何知识库文件**，密钥经过 **AES-256-GCM** 加密存储。

---

## 核心特性

- **纯云端无本地数据**：启动后直接通过 **CNB OpenAPI** 或 **GitHub REST API** 拉取远程仓库到内存，编辑、移动、删除直接写回云端，本地零文件残留。
- **私密仓库密钥加密**：Access Token 使用随机 256 位密钥经 **AES-256-GCM** 加密后保存在 `~/.mdpin/config.json`（权限 `0600`），前端永不读取明文。
- **知识库 + 看板双视图**：
  - **知识库视图**：左侧云端目录树（支持新建目录）+ 卡片网格笔记列表 + 搜索 / 优先级筛选。
  - **看板视图**：列间拖拽移动，直接更新远程仓库中的文件路径。
- **桌面置顶 & 迷你便签模式**：支持原生窗口始终置顶（Always-on-Top）、窗口不透明度调节（45%–100%）、迷你悬浮便签模式，以及全局呼出/隐藏快捷键 `Ctrl/Cmd + Shift + M`。
- **图片上传与实时预览**：在编辑器支持点击 **「插入图片」**、`Ctrl+V` 粘贴截图或直接拖拽图片，自动上传至远程仓库 `assets/` 目录并在预览区直接显示。

---

## 使用说明

### 第一步：准备远程仓库与访问令牌（Token）

1. **使用 CNB（推荐国内高速访问）**
   - 在 [CNB](https://cnb.cool) 新建一个 **私密仓库**（例如 `your-org/my-knowledge`）。
   - 在 CNB 个人设置 → 访问令牌中创建一个拥有 **仓库读写权限** 的 Token。

2. **使用 GitHub**
   - 在 [GitHub](https://github.com) 新建一个 **Private** 仓库（例如 `username/my-knowledge`）。
   - 在 `Settings → Developer settings → Personal access tokens` 中生成一个拥有 `repo` 读写权限的 Token。

### 第二步：连接云端知识库

1. 打开 MdPin，点击左侧 **「未连接云端」** 或居中引导按钮 **「配置 CNB / GitHub 仓库」**。
2. 选择存储平台：**CNB (cnb.cool)** 或 **GitHub (github.com)**。
3. 填写信息：
   - **仓库路径**：例如 `your-org/my-knowledge` 或 `username/my-knowledge`（也支持粘贴完整仓库 URL，会自动解析）。
   - **分支**：默认 `main`。
   - **子目录（可选）**：留空表示仓库根目录，也可填 `notes` 等子路径。
   - **私密仓库密钥（Access Token）**：粘贴你的 Token（保存时自动使用 AES-256-GCM 加密）。
4. 点击 **「测试连接」** 确认无误后，点击 **「保存并连接」**。

### 第三步：日常使用

- **新建笔记 / 任务**：在顶部输入框输入标题并按回车，立刻在云端仓库创建对应的 `.md` 文件。
- **编辑与预览**：点击任意卡片打开右侧抽屉，支持 **编辑 / 预览 / 原始 `.md`** 三种模式；按 `Ctrl/Cmd + S` 保存并直接写回云端。
- **上传图片**：在编辑模式点击 **「插入图片」**、直接 **`Ctrl/Cmd + V` 粘贴截图** 或拖拽图片进编辑区，图片会自动上传到远程 `assets/` 目录，切换「预览」即可查看。
- **切换视图**：左侧边栏一键切换 **「知识库视图」** 和 **「看板视图」**（看板支持拖拽卡片跨列移动）。
- **置顶与迷你模式**：
  - 点击左上角图钉按钮开启/关闭 **窗口始终置顶**。
  - 点击左下角 **「迷你」** 切换为窄条悬浮便签，适合贴在屏幕边角速记。
  - 随时按 **`Ctrl/Cmd + Shift + M`** 快速显示/隐藏窗口。
- **刷新云端**：如果你在网页或其他设备上改了笔记，点击左下角 **「刷新」** 即可重新拉取最新内容。

---

## 如何更新软件

因为 **所有笔记与图片都在你的 CNB / GitHub 云端仓库中**，而 **加密后的连接配置在 `~/.mdpin/` 目录**，所以更新软件**不会丢失任何数据或配置**。

### 方式一：普通用户更新（安装新版本）

1. 前往项目 GitHub 仓库的 **Releases / Actions** 页面，下载最新版本的安装包：
   - Windows：`MdPin Setup x.x.x.exe`（安装版）或 `MdPin x.x.x.exe`（免安装绿色版）
   - macOS：`MdPin-x.x.x.dmg`
   - Linux：`MdPin-x.x.x.AppImage` 或 `.deb`
2. 直接覆盖安装（或用新绿色版/新 App 替换旧版）即可。
3. 打开后会自动沿用原有连接配置，并直接从云端拉取你的全部笔记。

### 方式二：项目作者发布新版本（自动打包三端）

当你修改完代码想发新版时：

1. 修改 `package.json` 中的 `"version"`（例如从 `0.1.0` 改为 `0.2.0`）。
2. 提交并推送代码和新版本标签：
   ```bash
   git add -A
   git commit -m "chore: release v0.2.0"
   git push origin main
   git tag v0.2.0
   git push origin v0.2.0
   ```
3. GitHub Actions（[`.github/workflows/build.yml`](.github/workflows/build.yml)）会自动在 **Windows / macOS / Linux** 三端打包出最新安装包，完成后即可下载分发。

### 方式三：从源码本地更新

```bash
git pull
npm install
npm test && npm run build

# 启动桌面版
npm run electron:dev

# 或重新打包本地安装包
npm run electron:build
```

---

## 目录结构

```text
mdpin/
├── core/
│   ├── remote-store.mjs  # 纯远程 CNB / GitHub API 存储引擎（内存缓存，零落盘）
│   ├── config.mjs        # AES-256-GCM 加密密钥与连接配置管理
│   └── store.mjs         # Markdown + YAML Frontmatter 解析与序列化工具
├── electron/
│   ├── main.cjs          # Electron 主进程（置顶、透明度、迷你模式、托盘、全局热键）
│   └── preload.cjs       # 安全 IPC 桥接
├── server/
│   └── index.mjs         # 轻量 Node HTTP + SSE 服务（用于 Web 调试/预览）
└── src/
    ├── App.tsx           # 侧边栏 + 知识库视图 + 看板视图 + 迷你便签模式
    ├── lib/api.ts        # 桌面 IPC / HTTP 统一适配器
    └── components/
        ├── CardEditorDrawer.tsx  # Markdown 编辑 / 预览 / 原始 .md + 图片上传
        └── SettingsModal.tsx     # CNB / GitHub 切换、加密密钥、置顶与透明度设置
```

## 本地运行与打包

```bash
npm install
npm run electron:dev     # 启动 Electron 桌面版（原生置顶）
npm run build && npm start  # 启动本地 Web 模式 (http://localhost:3721)
npm run electron:build   # 打包当前平台桌面安装包（输出到 release/）
```

## License

MIT
