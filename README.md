# 鼠标特效工具（NW.js）

基于 NW.js 的透明无边框鼠标特效工具：全屏透明置顶窗口 + Canvas 绘制跟随光标的视觉特效，并支持 Windows 鼠标穿透（点击可落到下层应用）。

## 环境要求

- Windows（已在 NW.js `v0.50.3` win-x64 下验证）
- 将本项目放在 NW.js 根目录旁，例如：

```text
nwjs-v0.50.3-win-x64/
├── nw.exe
└── mouse-effect-tool/     ← 本项目
```

## 快速启动

双击 `start.bat`，或在 NW.js 根目录执行：

```bat
nw.exe mouse-effect-tool
```

`start.bat` 会：

1. 确保使用透明版 `package.json`（避免被其他脚本覆盖成不透明配置）
2. 用 `start` 独立拉起 `nw.exe`，不残留 CMD 黑窗

### 若鼠标光标消失

穿透模式下会临时隐藏系统光标。若程序异常退出导致光标不显示，双击：

```text
restore-cursor.bat
```

## 打包成 exe

本项目基于 NW.js，打包后得到的是「独立运行目录」：主程序名为 `MouseEffectTool.exe`（由 `nw.exe` 重命名），并附带运行时 DLL 与应用文件。这是 NW.js 的标准发行方式，**不是**单文件绿色压缩包，但可双击 exe 直接运行。

### 操作步骤

1. 确认目录结构类似：

```text
nwjs-v0.50.3-win-x64/
├── nw.exe
└── mouse-effect-tool/
    └── build.bat
```

2. 双击运行项目内的 **`build.bat`**
3. 打包结果在：

```text
mouse-effect-tool/dist/MouseEffectTool/
├── MouseEffectTool.exe     ← 主程序
├── start.bat
├── install-autostart.bat   ← 安装开机自启
├── uninstall-autostart.bat ← 取消开机自启
├── restore-cursor.bat      ← 恢复系统鼠标
├── package.json / js / css / tools / …
└── （NW.js 运行时 dll、pak 等）
```

4. **建议**把整个 `MouseEffectTool` 文件夹复制到固定位置，例如：

```text
D:\Apps\MouseEffectTool\
```

不要长期放在临时目录或 U 盘拔插路径，否则开机自启会失效。

5. 双击 `MouseEffectTool.exe` 先手动测试功能是否正常。

> 说明：因程序依赖 `tools\MouseBridge.exe` 实现穿透，采用「目录打包」而不是 `package.nw` 单包，保证原生辅助进程可被操作系统直接执行。

## 开机自启

### 方式一：打包目录内脚本（推荐）

在已复制到固定路径的发行目录中：

1. 双击 **`安装开机自启.bat`**
2. 注销会写入当前用户注册表：

```text
HKCU\Software\Microsoft\Windows\CurrentVersion\Run
名称：MouseEffectTool
数据："D:\Apps\MouseEffectTool\MouseEffectTool.exe"
```

3. 重启或注销后应自动启动  
4. 取消自启：双击 **`uninstall-autostart.bat`**

### 方式二：源码目录脚本

未打包时，也可在源码目录运行：

- `install-autostart.bat`：优先指向 `dist\...\MouseEffectTool.exe`，否则指向 `start.bat`
- `uninstall-autostart.bat`：取消自启

### 方式三：手动设置

1. `Win + R` → 输入 `shell:startup` → 回车  
2. 在启动文件夹中为 `MouseEffectTool.exe` 创建快捷方式  

或：

1. `Win + R` → `regedit`  
2. 打开 `HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Run`  
3. 新建字符串值 `MouseEffectTool`，数值为 exe 的完整路径（建议带引号）

### 自启注意

- 使用 **当前用户** 启动项即可，一般不需要管理员权限  
- 先固定安装路径，再点「安装开机自启」  
- 若杀毒软件拦截注册表写入，请放行或改用「启动文件夹」方式  
- 自启后程序在后台运行，可通过**托盘图标**打开设置或退出  

## 功能说明

| 功能 | 说明 |
|------|------|
| 透明无边框窗口 | `package.json` 中 `transparent` + `frame: false`，置顶覆盖桌面 |
| 多种特效 | 火花粒子 / 霓虹拖尾 / 柔光烟雾 / 星光闪烁 / 气泡上浮 |
| 鼠标穿透 | 开启后点击作用于下层窗口，特效仍跟随全局光标 |
| 自定义准星 | 穿透时系统光标隐藏，由画布绘制彩色准星 |
| 设置持久化 | 写入 `settings.json`，下次启动自动恢复 |
| 托盘控制 | 无全局快捷键，避免与其他软件冲突 |

## 操作方式

启动后**默认不打开设置面板**，直接进入特效。

通过**系统托盘图标**操作：

- 显示 / 隐藏设置面板
- 开关鼠标穿透
- 切换特效类型
- 退出

说明：

- 打开面板时会**临时关闭穿透**，以便面板可点击
- 关闭面板且已勾选穿透时，自动重新开启穿透
- 修改面板参数会自动保存

## 项目结构

```text
mouse-effect-tool/
├── package.json              # NW.js 窗口清单（透明/无边框等）
├── package.transparent.bak   # 透明配置备份（start.bat 会写回）
├── index.html                # 页面：画布 + 设置面板
├── settings.json             # 用户设置（运行后自动生成）
├── icon.png                  # 托盘图标
├── start.bat                 # 一键启动
├── restore-cursor.bat        # 紧急恢复系统光标
├── css/style.css             # 透明层与面板样式
├── js/
│   ├── effects.js            # Canvas 特效引擎
│   ├── clickthrough.js       # 与 MouseBridge 的进程通信封装
│   └── app.js                # 主逻辑：窗口、托盘、设置、穿透同步
└── tools/
    ├── MouseBridge.cs        # Win32 辅助源码
    └── MouseBridge.exe       # 编译产物（穿透 + 全局光标）
```

## 核心思路

1. **透明覆盖层**  
   创建全屏、透明、无边框、置顶窗口，在 Canvas 上绘制特效，背景保持透明以看到桌面。

2. **鼠标跟踪**  
   - 未穿透：窗口直接接收 `mousemove` / `mousedown`  
   - 已穿透：窗口不再接收鼠标事件，由 `MouseBridge.exe` 用 `GetCursorPos` 轮询全局坐标并推送给前端

3. **鼠标穿透（Windows）**  
   辅助进程对目标窗口设置扩展样式：

   - `WS_EX_TRANSPARENT`：点击穿透到下层  
   - `WS_EX_LAYERED`：分层/透明合成  
   - `WS_EX_NOACTIVATE`：避免抢焦点  

4. **系统光标**  
   穿透开启时用空白光标替换常见系统光标；关闭穿透或退出时通过 `SPI_SETCURSORS` 恢复。  
   可视指针由画布准星提供。

## package.json 关键配置

```json
{
  "window": {
    "title": "Mouse Effect Tool",
    "frame": false,
    "transparent": true,
    "always_on_top": true,
    "fullscreen": false
  },
  "chromium-args": "--enable-transparent-visuals --disable-gpu"
}
```

注意：

- `window.title` 必须与 `index.html` 的 `<title>`、桥接进程查找标题一致  
- Windows 上透明窗口有时首次显示为空白，程序会微调窗口尺寸触发 DWM 重新合成  
- `--disable-gpu` 有助于部分环境下透明生效，但可能影响性能

## 用户设置（settings.json）

运行后自动生成，字段示例：

```json
{
  "effect": "spark",
  "density": 40,
  "trailLen": 18,
  "size": 1.0,
  "rainbow": true,
  "clickFx": true,
  "penetrate": true
}
```

| 字段 | 含义 |
|------|------|
| `effect` | 特效 id：`spark` / `neon` / `smoke` / `star` / `bubble` |
| `density` | 粒子数量 |
| `trailLen` | 拖尾长度 |
| `size` | 特效整体缩放 |
| `rainbow` | 彩虹变色 |
| `clickFx` | 点击波纹 |
| `penetrate` | 是否默认开启穿透 |

## 模块说明

### `js/effects.js` — 特效引擎

只负责绘制，不关心穿透。输入为客户区坐标。

- 粒子 / 拖尾 / 点击波纹 / 准星光标  
- 每帧 `clearRect` 清空画布（不可用半透明黑叠加，否则透明窗会发灰）

### `js/clickthrough.js` — 桥接封装

负责编译/启动 `MouseBridge.exe`，解析 stdout 的 JSON 行，stdin 发送命令。

通信协议示例：

```text
← {"type":"ready","hwnd":12345}
← {"type":"mouse","x":100,"y":200}
← {"type":"click","x":100,"y":200}
← {"type":"clickthrough","enabled":true}
→ clickthrough:1
→ clickthrough:0
→ restore-cursor
→ quit
```

### `js/app.js` — 主程序

- 窗口铺满、透明刷新、托盘菜单  
- 设置读写与面板绑定  
- 穿透状态同步：仅当「用户开启穿透」且「面板关闭」时真正启用 OS 穿透  
- 退出时先停桥接并恢复系统光标

### `tools/MouseBridge.cs` — 原生辅助

- 按窗口标题（优先）或 PID 查找 NW.js 窗口  
- 设置/取消穿透样式  
- 轮询光标并换算客户区坐标  
- `--restore-cursor` 独立恢复光标模式  

若 `MouseBridge.exe` 缺失，程序会尝试用本机 `csc.exe`（.NET Framework）自动编译源码。

## 已知注意点

1. **全屏遮罩未穿透时会挡住下层点击**；日常使用请保持穿透开启，用托盘调设置。  
2. **不要强杀进程**；应通过托盘「退出」，以确保恢复系统光标。  
3. 若曾误用会覆盖 `package.json` 的脚本，启动前确认 `transparent` 仍为 `true`。  
4. 本工具**不使用全局快捷键**，避免与其他应用冲突。

## 故障排查

| 现象 | 处理 |
|------|------|
| 清单文件缺失或不可读取 | 检查 `package.json` 是否为合法 UTF-8 JSON（勿用损坏的中文编码） |
| 启动后白底窗口 | 确认 `transparent: true`，可用 `package.transparent.bak` 覆盖回 `package.json` |
| 无特效 / 空白透明窗 | 等待透明合成刷新；或看托盘是否已启动 |
| 提示穿透模块失败 | 确认 `tools/MouseBridge.exe` 存在，或安装 .NET Framework 以便自动编译 |
| 退出后鼠标消失 | 运行 `restore-cursor.bat` |

## 开发说明

修改 `MouseBridge.cs` 后需重新编译：

```bat
"%WINDIR%\Microsoft.NET\Framework64\v4.0.30319\csc.exe" /nologo /optimize+ /target:exe /out:tools\MouseBridge.exe tools\MouseBridge.cs
```

编译前请先退出本工具（否则 exe 可能被占用）。
