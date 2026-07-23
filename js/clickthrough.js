/**
 * ClickThroughBridge —— NW.js 与 MouseBridge.exe 的通信封装
 * ------------------------------------------------------------
 * 为什么需要原生辅助进程？
 * - NW.js/Chromium 无法直接设置 WS_EX_TRANSPARENT（鼠标穿透）
 * - 穿透后本窗口收不到 mousemove，必须用 Win32 GetCursorPos 轮询全局坐标
 * - 穿透时还需临时隐藏系统光标，退出时务必恢复
 *
 * 通信协议（stdout 每行一个 JSON）：
 *   { type:"ready", hwnd }
 *   { type:"mouse", x, y }          // 客户区坐标
 *   { type:"click", x, y }
 *   { type:"clickthrough", enabled }
 *   { type:"error", message }
 *
 *  stdin 命令：
 *   clickthrough:1 / clickthrough:0
 *   restore-cursor
 *   quit
 */
(function (global) {
  "use strict";

  var fs = require("fs");
  var path = require("path");
  var spawn = require("child_process").spawn;
  var execFileSync = require("child_process").execFileSync;

  function ClickThroughBridge(options) {
    this.appDir = options.appDir;
    this.pid = options.pid || process.pid;
    this.title = options.title || "Mouse Effect Tool";
    this.onMessage = options.onMessage || function () {};
    this.onError = options.onError || function () {};
    this.proc = null;
    this.buf = "";
    this.ready = false;
    this.exePath = path.join(this.appDir, "tools", "MouseBridge.exe");
    this.csPath = path.join(this.appDir, "tools", "MouseBridge.cs");
  }

  /** 若 exe 不存在则尝试用本机 csc.exe 编译源码 */
  ClickThroughBridge.prototype.ensureBuilt = function () {
    if (fs.existsSync(this.exePath)) return true;
    return this.compile();
  };

  ClickThroughBridge.prototype.findCsc = function () {
    var windir = process.env.WINDIR || "C:\\Windows";
    var candidates = [
      windir + "\\Microsoft.NET\\Framework64\\v4.0.30319\\csc.exe",
      windir + "\\Microsoft.NET\\Framework\\v4.0.30319\\csc.exe",
      windir + "\\Microsoft.NET\\Framework64\\v3.5\\csc.exe",
      windir + "\\Microsoft.NET\\Framework\\v3.5\\csc.exe"
    ];
    for (var i = 0; i < candidates.length; i++) {
      if (fs.existsSync(candidates[i])) return candidates[i];
    }
    return null;
  };

  ClickThroughBridge.prototype.compile = function () {
    var csc = this.findCsc();
    if (!csc) {
      this.onError("csc.exe not found");
      return false;
    }
    if (!fs.existsSync(this.csPath)) {
      this.onError("MouseBridge.cs missing at " + this.csPath);
      return false;
    }
    try {
      var toolsDir = path.dirname(this.exePath);
      if (!fs.existsSync(toolsDir)) fs.mkdirSync(toolsDir);
      execFileSync(
        csc,
        ["/nologo", "/optimize+", "/target:exe", "/out:" + this.exePath, this.csPath],
        { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] }
      );
      return fs.existsSync(this.exePath);
    } catch (e) {
      var detail = "";
      try {
        detail = (e.stderr && e.stderr.toString()) || e.message || String(e);
      } catch (e2) {
        detail = String(e);
      }
      this.onError("compile failed: " + detail);
      return false;
    }
  };

  /**
   * 独立进程恢复系统光标（--restore-cursor）。
   * 即使主桥接进程被强杀，也能靠这个把光标救回来。
   */
  ClickThroughBridge.prototype.restoreCursor = function () {
    try {
      if (!fs.existsSync(this.exePath) && !this.ensureBuilt()) return false;
      execFileSync(this.exePath, ["--restore-cursor"], {
        windowsHide: true,
        stdio: ["ignore", "ignore", "ignore"],
        timeout: 5000
      });
      return true;
    } catch (e) {
      return false;
    }
  };

  /** 启动桥接进程，并开始解析 stdout JSON 行 */
  ClickThroughBridge.prototype.start = function () {
    // 启动前先恢复一次，防止上次异常退出导致光标仍隐藏
    this.restoreCursor();

    if (!fs.existsSync(this.exePath) && !this.ensureBuilt()) {
      this.onError("MouseBridge.exe not found: " + this.exePath);
      return false;
    }

    var self = this;
    this.proc = spawn(
      this.exePath,
      ["--pid", String(this.pid), "--title", this.title],
      {
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
        cwd: this.appDir
      }
    );

    this.proc.stdout.setEncoding("utf8");
    this.proc.stdout.on("data", function (chunk) {
      self.buf += chunk;
      var parts = self.buf.split(/\r?\n/);
      self.buf = parts.pop();
      for (var i = 0; i < parts.length; i++) {
        var line = parts[i].trim();
        if (!line) continue;
        try {
          var msg = JSON.parse(line);
          if (msg.type === "ready") self.ready = true;
          self.onMessage(msg);
        } catch (e) {}
      }
    });

    this.proc.stderr.setEncoding("utf8");
    this.proc.stderr.on("data", function (chunk) {
      self.onError(String(chunk));
    });

    this.proc.on("error", function (err) {
      self.onError("spawn failed: " + err.message);
    });

    this.proc.on("exit", function () {
      self.ready = false;
      self.proc = null;
      // 非正常停止时再救一次光标
      if (!self._stopped) {
        try {
          self.restoreCursor();
        } catch (e) {}
      }
    });

    return true;
  };

  ClickThroughBridge.prototype.send = function (cmd) {
    if (!this.proc || !this.proc.stdin || !this.proc.stdin.writable) return;
    try {
      this.proc.stdin.write(cmd + "\n");
    } catch (e) {}
  };

  ClickThroughBridge.prototype.setClickThrough = function (enabled) {
    this.send(enabled ? "clickthrough:1" : "clickthrough:0");
  };

  /**
   * 停止桥接：先关穿透/恢复光标，再发 quit；
   * 另外再 exec 一次 --restore-cursor 作为双保险。
   */
  ClickThroughBridge.prototype.stop = function () {
    this._stopped = true;
    var proc = this.proc;

    try {
      this.send("clickthrough:0");
      this.send("restore-cursor");
      this.send("quit");
    } catch (e) {}

    // 关闭 stdin 可触发辅助进程 Cleanup（即使 quit 丢失）
    try {
      if (proc && proc.stdin) proc.stdin.end();
    } catch (e2) {}

    this.proc = null;
    this.restoreCursor();

    if (!proc) return;
    setTimeout(function () {
      try {
        if (!proc.killed) proc.kill();
      } catch (e3) {}
    }, 800);
  };

  global.ClickThroughBridge = ClickThroughBridge;
})(window);
