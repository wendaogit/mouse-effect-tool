/**
 * 主程序入口（NW.js）
 * ------------------------------------------------------------
 * 职责：
 * 1. 创建/管理透明置顶全屏窗口
 * 2. 连接特效引擎 EffectEngine，响应用户设置
 * 3. 通过 MouseBridge 实现鼠标穿透与全局光标跟踪
 * 4. 将设置持久化到 settings.json，并提供托盘菜单操作入口
 *
 * 说明：
 * - 穿透开启后，本窗口不再接收鼠标事件，坐标由桥接进程推送
 * - 打开设置面板时会临时关闭穿透，以便面板可点击
 */
(function () {
  "use strict";

  var gui = require("nw.gui");
  var fs = require("fs");
  var path = require("path");
  var win = gui.Window.get();

  /** 可选特效列表（id 对应 effects.js 中的分支） */
  var EFFECTS = [
    { id: "spark", name: "火花粒子" },
    { id: "neon", name: "霓虹拖尾" },
    { id: "smoke", name: "柔光烟雾" },
    { id: "star", name: "星光闪烁" },
    { id: "bubble", name: "气泡上浮" }
  ];

  /** 首次运行时的默认设置 */
  var DEFAULT_SETTINGS = {
    effect: "spark",
    density: 40,
    trailLen: 18,
    size: 1.0,
    rainbow: true,
    clickFx: true,
    penetrate: true
  };

  var canvas = document.getElementById("fx-canvas");
  var panel = document.getElementById("panel");
  var toastEl = document.getElementById("toast");
  var penetrateCheck = document.getElementById("penetrate");
  var densityEl = document.getElementById("density");
  var trailEl = document.getElementById("trail");
  var sizeEl = document.getElementById("size");
  var rainbowEl = document.getElementById("rainbow");
  var clickFxEl = document.getElementById("click-fx");

  var engine = new EffectEngine(canvas);
  var toastTimer = null;
  var tray = null;
  var bridge = null;
  var appRoot = null;
  var saveTimer = null;

  /** 用户是否希望开启穿透（偏好，写入 settings.json） */
  var penetrateEnabled = true;
  /** 操作系统层面穿透是否已生效（面板打开时必须为 false） */
  var penetrateActive = false;

  window.onerror = function (msg) {
    showToast("脚本错误: " + msg);
    return false;
  };

  /** 底部短暂提示 */
  function showToast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.add("hidden");
    }, 1800);
  }

  /**
   * 解析应用根目录（需能找到 package.json / MouseBridge.exe）
   * NW.js 在不同启动方式下 cwd、pathname 可能不一致，因此多路径兜底。
   */
  function resolveAppDir() {
    var candidates = [];

    try {
      var pathname = decodeURIComponent(window.location.pathname || "");
      // Chromium file URL: /E:/path/index.html -> E:/path/index.html
      if (pathname.charAt(0) === "/" && /^[a-zA-Z]:/.test(pathname.slice(1))) {
        pathname = pathname.slice(1);
      }
      pathname = pathname.replace(/\//g, path.sep);
      if (pathname) candidates.push(path.dirname(pathname));
    } catch (e0) {}

    try {
      if (nw.App && nw.App.startPath) candidates.push(nw.App.startPath);
    } catch (e1) {}

    candidates.push(process.cwd());

    try {
      var execDir = path.dirname(process.execPath);
      candidates.push(path.join(execDir, "mouse-effect-tool"));
    } catch (e2) {}

    // 优先选择同时具备清单与桥接程序的目录
    for (var i = 0; i < candidates.length; i++) {
      try {
        var dir = candidates[i];
        if (dir && fs.existsSync(path.join(dir, "package.json")) &&
            fs.existsSync(path.join(dir, "tools", "MouseBridge.exe"))) {
          return dir;
        }
      } catch (e3) {}
    }

    for (var j = 0; j < candidates.length; j++) {
      try {
        if (candidates[j] && fs.existsSync(path.join(candidates[j], "package.json"))) {
          return candidates[j];
        }
      } catch (e4) {}
    }
    return process.cwd();
  }

  function settingsPath() {
    return path.join(appRoot || resolveAppDir(), "settings.json");
  }

  /** 从当前运行状态收集可持久化配置 */
  function collectSettings() {
    return {
      effect: engine.settings.effect,
      density: engine.settings.density,
      trailLen: engine.settings.trailLen,
      size: engine.settings.size,
      rainbow: engine.settings.rainbow,
      clickFx: engine.settings.clickFx,
      penetrate: penetrateEnabled
    };
  }

  function saveSettings() {
    try {
      fs.writeFileSync(settingsPath(), JSON.stringify(collectSettings(), null, 2), "utf8");
    } catch (e) {}
  }

  /** 防抖写入，避免拖动滑条时频繁落盘 */
  function saveSettingsSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveSettings, 200);
  }

  /** 读取 settings.json，缺省项用 DEFAULT_SETTINGS 补齐 */
  function loadSettings() {
    var data = {};
    try {
      var file = settingsPath();
      if (fs.existsSync(file)) {
        data = JSON.parse(fs.readFileSync(file, "utf8")) || {};
      }
    } catch (e) {
      data = {};
    }

    return {
      effect: data.effect || DEFAULT_SETTINGS.effect,
      density: Number(data.density != null ? data.density : DEFAULT_SETTINGS.density),
      trailLen: Number(data.trailLen != null ? data.trailLen : DEFAULT_SETTINGS.trailLen),
      size: Number(data.size != null ? data.size : DEFAULT_SETTINGS.size),
      rainbow: data.rainbow != null ? !!data.rainbow : DEFAULT_SETTINGS.rainbow,
      clickFx: data.clickFx != null ? !!data.clickFx : DEFAULT_SETTINGS.clickFx,
      penetrate: data.penetrate != null ? !!data.penetrate : DEFAULT_SETTINGS.penetrate
    };
  }

  /** 把已加载的设置同步到引擎与面板控件 */
  function applySettingsToUI(settings) {
    engine.settings.density = settings.density;
    engine.settings.trailLen = settings.trailLen;
    engine.settings.size = settings.size;
    engine.settings.rainbow = settings.rainbow;
    engine.settings.clickFx = settings.clickFx;
    engine.setEffect(settings.effect);

    penetrateEnabled = settings.penetrate;

    densityEl.value = String(settings.density);
    trailEl.value = String(settings.trailLen);
    sizeEl.value = String(Math.round(settings.size * 10));
    rainbowEl.checked = settings.rainbow;
    clickFxEl.checked = settings.clickFx;
    if (penetrateCheck) penetrateCheck.checked = settings.penetrate;

    document.getElementById("density-val").textContent = densityEl.value;
    document.getElementById("trail-val").textContent = trailEl.value;
    document.getElementById("size-val").textContent = settings.size.toFixed(1);

    var buttons = document.querySelectorAll(".effect-btn");
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (btn.getAttribute("data-id") === settings.effect) btn.classList.add("active");
      else btn.classList.remove("active");
    }
  }

  /** 将窗口铺满主显示器工作区 */
  function coverPrimaryScreen() {
    var w = window.screen.availWidth || window.screen.width || 1280;
    var h = window.screen.availHeight || window.screen.height || 720;
    var x = window.screen.availLeft || 0;
    var y = window.screen.availTop || 0;

    try {
      gui.Screen.Init();
      var screens = gui.Screen.screens;
      if (screens && screens.length) {
        var b = screens[0].bounds;
        x = b.x;
        y = b.y;
        w = b.width;
        h = b.height;
      }
    } catch (e) {}

    win.x = x;
    win.y = y;
    win.width = w;
    win.height = h;
  }

  /**
   * Windows 下 NW.js 透明窗口常见问题：初次显示内容为空白，
   * 需要微调一次窗口尺寸触发 DWM 重新合成。
   */
  function forceTransparentRefresh() {
    var w = win.width;
    var h = win.height;
    win.width = w + 1;
    win.height = h + 1;
    setTimeout(function () {
      win.width = w;
      win.height = h;
      engine.resize();
    }, 50);
  }

  /** 初始化窗口置顶、铺满屏幕，并处理透明合成 */
  function setupWindow() {
    try {
      win.setAlwaysOnTop(true);
    } catch (e) {}

    var isTransparent = true;
    try {
      var manifest = nw.App.manifest || gui.App.manifest;
      if (manifest && manifest.window && manifest.window.transparent === false) {
        isTransparent = false;
        document.documentElement.style.background = "#0b1020";
        document.body.style.background = "#0b1020";
      }
    } catch (e2) {}

    coverPrimaryScreen();
    win.show();

    if (isTransparent) {
      forceTransparentRefresh();
      setTimeout(function () {
        coverPrimaryScreen();
        forceTransparentRefresh();
        engine.resize();
      }, 300);
    } else {
      try {
        win.enterFullscreen();
      } catch (e3) {}
      engine.resize();
    }
  }

  /** 切换特效类型；quiet=true 时不弹 Toast（用于启动恢复设置） */
  function setEffect(id, quiet) {
    engine.setEffect(id);
    var buttons = document.querySelectorAll(".effect-btn");
    for (var i = 0; i < buttons.length; i++) {
      var btn = buttons[i];
      if (btn.getAttribute("data-id") === id) btn.classList.add("active");
      else btn.classList.remove("active");
    }
    if (!quiet) {
      for (var j = 0; j < EFFECTS.length; j++) {
        if (EFFECTS[j].id === id) {
          showToast("特效：" + EFFECTS[j].name);
          break;
        }
      }
    }
    saveSettingsSoon();
  }

  function buildEffectButtons() {
    var list = document.getElementById("effect-list");
    list.innerHTML = "";
    for (var i = 0; i < EFFECTS.length; i++) {
      (function (ef) {
        var btn = document.createElement("button");
        btn.className = "effect-btn" + (ef.id === engine.settings.effect ? " active" : "");
        btn.setAttribute("data-id", ef.id);
        btn.textContent = ef.name;
        btn.addEventListener("click", function (e) {
          e.stopPropagation();
          setEffect(ef.id);
        });
        list.appendChild(btn);
      })(EFFECTS[i]);
    }
  }

  function isPanelOpen() {
    return !panel.classList.contains("hidden");
  }

  /**
   * 同步操作系统穿透状态：
   * 仅当「用户开启穿透」且「面板已关闭」时真正启用 WS_EX_TRANSPARENT。
   */
  function syncPenetrate() {
    var want = penetrateEnabled && !isPanelOpen();
    if (want === penetrateActive) {
      if (penetrateCheck) penetrateCheck.checked = penetrateEnabled;
      return;
    }
    penetrateActive = want;
    if (bridge) bridge.setClickThrough(want);
    // DOM 光标隐藏，由画布绘制准星；系统光标由桥接进程在穿透时隐藏
    document.body.style.cursor = "none";
    canvas.style.cursor = "none";
    if (penetrateCheck) penetrateCheck.checked = penetrateEnabled;
  }

  function setPenetrateEnabled(enabled, quiet) {
    penetrateEnabled = !!enabled;
    if (penetrateCheck) penetrateCheck.checked = penetrateEnabled;
    // 开启穿透时关闭面板，否则面板点不到
    if (penetrateEnabled && isPanelOpen()) {
      panel.classList.add("hidden");
    }
    syncPenetrate();
    if (!quiet) {
      showToast(penetrateEnabled ? "已开启鼠标穿透" : "已关闭鼠标穿透");
    }
    saveSettingsSoon();
  }

  function togglePenetrate() {
    setPenetrateEnabled(!penetrateEnabled);
  }

  /** 显示/隐藏设置面板；打开面板时临时关闭穿透 */
  function togglePanel() {
    if (isPanelOpen()) {
      panel.classList.add("hidden");
    } else {
      panel.classList.remove("hidden");
      if (penetrateActive && bridge) {
        penetrateActive = false;
        bridge.setClickThrough(false);
      }
      try {
        win.focus();
      } catch (e) {}
    }
    syncPenetrate();
  }

  function isOverPanel(x, y) {
    if (!isPanelOpen()) return false;
    var rect = panel.getBoundingClientRect();
    return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom;
  }

  /** 非穿透时：本窗口直接接收鼠标移动 */
  function onMouseMove(e) {
    if (penetrateActive) return;
    if (isOverPanel(e.clientX, e.clientY)) return;
    engine.setMouse(e.clientX, e.clientY);
  }

  /** 非穿透时：本窗口直接接收点击（用于波纹） */
  function onMouseDown(e) {
    if (penetrateActive) return;
    if (e.button !== 0) return;
    if (isOverPanel(e.clientX, e.clientY)) return;
    engine.clickAt(e.clientX, e.clientY);
  }

  /** 处理 MouseBridge 通过 stdout 推送的 JSON 消息 */
  function onBridgeMessage(msg) {
    if (!msg || !msg.type) return;

    if (msg.type === "ready") {
      syncPenetrate();
      return;
    }

    // 穿透模式下的全局鼠标坐标（客户区坐标）
    if (msg.type === "mouse") {
      if (penetrateActive) engine.setMouse(msg.x, msg.y);
      return;
    }

    if (msg.type === "click") {
      if (penetrateActive && engine.settings.clickFx) {
        engine.clickAt(msg.x, msg.y);
      }
      return;
    }

    if (msg.type === "clickthrough") {
      penetrateActive = !!msg.enabled;
      return;
    }

    if (msg.type === "error") {
      showToast("穿透模块: " + msg.message);
    }
  }

  /** 启动 Windows 桥接进程（延迟到窗口 HWND 就绪后） */
  function startBridge() {
    bridge = new ClickThroughBridge({
      appDir: appRoot,
      pid: process.pid,
      title: "Mouse Effect Tool",
      onMessage: onBridgeMessage,
      onError: function (err) {
        showToast(String(err).slice(0, 100));
      }
    });
    if (!bridge.start()) {
      penetrateEnabled = false;
      if (penetrateCheck) penetrateCheck.checked = false;
      showToast("穿透模块启动失败");
      bridge = null;
      saveSettingsSoon();
    }
  }

  /** 绑定面板控件事件，变更后自动保存 */
  function bindPanel() {
    densityEl.addEventListener("input", function () {
      engine.settings.density = Number(densityEl.value);
      document.getElementById("density-val").textContent = densityEl.value;
      saveSettingsSoon();
    });
    trailEl.addEventListener("input", function () {
      engine.settings.trailLen = Number(trailEl.value);
      document.getElementById("trail-val").textContent = trailEl.value;
      saveSettingsSoon();
    });
    sizeEl.addEventListener("input", function () {
      engine.settings.size = Number(sizeEl.value) / 10;
      document.getElementById("size-val").textContent = engine.settings.size.toFixed(1);
      saveSettingsSoon();
    });
    rainbowEl.addEventListener("change", function () {
      engine.settings.rainbow = rainbowEl.checked;
      saveSettingsSoon();
    });
    clickFxEl.addEventListener("change", function () {
      engine.settings.clickFx = clickFxEl.checked;
      saveSettingsSoon();
    });

    if (penetrateCheck) {
      penetrateCheck.addEventListener("change", function () {
        setPenetrateEnabled(penetrateCheck.checked);
      });
    }

    document.getElementById("btn-close-panel").addEventListener("click", function () {
      panel.classList.add("hidden");
      syncPenetrate();
    });
    document.getElementById("btn-quit").addEventListener("click", quitApp);

    // 阻止面板操作冒泡到画布，避免误触发点击特效
    panel.addEventListener("mousedown", function (e) {
      e.stopPropagation();
    });
  }

  /**
   * 退出流程：先保存设置，再停止桥接并恢复系统光标，最后退出应用。
   * 恢复光标非常关键，否则穿透模式下隐藏的系统光标会残留。
   */
  function quitApp() {
    saveSettings();
    try {
      if (bridge) {
        bridge.stop();
      } else {
        var helper = new ClickThroughBridge({ appDir: appRoot || resolveAppDir() });
        helper.restoreCursor();
      }
    } catch (e) {}
    try {
      if (tray) tray.remove();
    } catch (e2) {}
    try {
      engine.destroy();
    } catch (e3) {}
    gui.App.quit();
  }

  /** 系统托盘：穿透时无快捷键，主要通过托盘操作 */
  function createTray() {
    try {
      tray = new gui.Tray({
        title: "鼠标特效",
        tooltip: "鼠标特效工具（托盘可打开设置）",
        icon: "icon.png"
      });

      var menu = new gui.Menu();
      menu.append(
        new gui.MenuItem({
          label: "显示/隐藏面板",
          click: togglePanel
        })
      );
      menu.append(
        new gui.MenuItem({
          label: "开关鼠标穿透",
          click: togglePenetrate
        })
      );
      menu.append(new gui.MenuItem({ type: "separator" }));

      for (var i = 0; i < EFFECTS.length; i++) {
        (function (ef) {
          menu.append(
            new gui.MenuItem({
              label: ef.name,
              click: function () {
                setEffect(ef.id);
              }
            })
          );
        })(EFFECTS[i]);
      }

      menu.append(new gui.MenuItem({ type: "separator" }));
      menu.append(
        new gui.MenuItem({
          label: "退出",
          click: quitApp
        })
      );

      tray.menu = menu;
      tray.on("click", togglePanel);
    } catch (e) {}
  }

  function bindEvents() {
    window.addEventListener("mousemove", onMouseMove, true);
    window.addEventListener("mousedown", onMouseDown, true);
    canvas.addEventListener("mousemove", onMouseMove, true);
    canvas.addEventListener("mousedown", onMouseDown, true);

    win.on("close", function () {
      this.hide();
      quitApp();
    });
  }

  function init() {
    appRoot = resolveAppDir();
    setupWindow();
    buildEffectButtons();
    bindPanel();
    bindEvents();
    createTray();

    // 恢复上次用户设置
    var settings = loadSettings();
    applySettingsToUI(settings);

    // 启动不弹面板，避免挡住桌面；设置从托盘进入
    panel.classList.add("hidden");
    document.body.style.cursor = "none";
    canvas.style.cursor = "none";

    // 稍等窗口创建完成后再找 HWND 启动桥接
    setTimeout(function () {
      startBridge();
    }, 1200);
  }

  init();
})();
