/*
 * MouseBridge.exe — Windows 原生辅助进程
 * ------------------------------------------------------------
 * 功能：
 * 1. 为 NW.js 透明窗口设置 WS_EX_TRANSPARENT（鼠标穿透）
 * 2. 轮询全局光标坐标，换算为客户区坐标后输出 JSON 给父进程
 * 3. 穿透时用透明系统光标替换默认光标；退出时必须恢复
 *
 * 用法：
 *   MouseBridge.exe --pid <nw进程PID> --title "Mouse Effect Tool"
 *   MouseBridge.exe --restore-cursor   // 仅恢复系统光标后退出
 *
 * 与父进程通过 stdin/stdout 文本行通信（见 js/clickthrough.js）。
 */
using System;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;

namespace MouseBridge
{
    internal static class Program
    {
        // ---- Win32 扩展样式：穿透核心是 WS_EX_TRANSPARENT ----
        private const int GWL_EXSTYLE = -20;
        private const int WS_EX_TRANSPARENT = 0x00000020; // 鼠标事件穿透到下层窗口
        private const int WS_EX_LAYERED = 0x00080000;     // 分层窗口（透明合成需要）
        private const int WS_EX_NOACTIVATE = 0x08000000;  // 点击不抢焦点
        private const int VK_LBUTTON = 0x01;

        private static IntPtr _targetHwnd = IntPtr.Zero;
        private static int _lastX = int.MinValue;
        private static int _lastY = int.MinValue;
        private static bool _clickThrough;
        private static int _savedExStyle; // 开启穿透前的扩展样式，用于还原
        private static bool _prevLeftDown;
        private static string _titleFilter = "Mouse Effect Tool";
        private static bool _cursorHidden;
        private static bool _cleaning;


        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct MSG
        {
            public IntPtr hwnd;
            public uint message;
            public IntPtr wParam;
            public IntPtr lParam;
            public uint time;
            public POINT pt;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct ICONINFO
        {
            public bool fIcon;
            public int xHotspot;
            public int yHotspot;
            public IntPtr hbmMask;
            public IntPtr hbmColor;
        }

        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern bool GetCursorPos(out POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern short GetAsyncKeyState(int vKey);

        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        private static extern int SetWindowLong(IntPtr hWnd, int nIndex, int dwNewLong);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);

        [DllImport("user32.dll")]
        private static extern bool GetMessage(out MSG lpMsg, IntPtr hWnd, uint wMsgFilterMin, uint wMsgFilterMax);

        [DllImport("user32.dll")]
        private static extern bool TranslateMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern IntPtr DispatchMessage(ref MSG lpMsg);

        [DllImport("user32.dll")]
        private static extern void PostQuitMessage(int nExitCode);

        [DllImport("user32.dll")]
        private static extern bool ScreenToClient(IntPtr hWnd, ref POINT lpPoint);

        [DllImport("user32.dll")]
        private static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        private static extern bool SetSystemCursor(IntPtr hcur, uint id);

        [DllImport("user32.dll")]
        private static extern bool SystemParametersInfo(uint uiAction, uint uiParam, IntPtr pvParam, uint fWinIni);

        [DllImport("user32.dll")]
        private static extern IntPtr CreateIconIndirect(ref ICONINFO piconinfo);

        [DllImport("gdi32.dll")]
        private static extern IntPtr CreateBitmap(int nWidth, int nHeight, uint cPlanes, uint cBitsPerPel, IntPtr lpvBits);

        [DllImport("gdi32.dll")]
        private static extern bool DeleteObject(IntPtr hObject);

        private const uint SPI_SETCURSORS = 0x0057;
        private const uint SPIF_UPDATEINIFILE = 0x01;
        private const uint SPIF_SENDCHANGE = 0x02;

        private const uint OCR_NORMAL = 32512;
        private const uint OCR_IBEAM = 32513;
        private const uint OCR_WAIT = 32514;
        private const uint OCR_CROSS = 32515;
        private const uint OCR_UP = 32516;
        private const uint OCR_SIZENWSE = 32642;
        private const uint OCR_SIZENESW = 32643;
        private const uint OCR_SIZEWE = 32644;
        private const uint OCR_SIZENS = 32645;
        private const uint OCR_SIZEALL = 32646;
        private const uint OCR_NO = 32648;
        private const uint OCR_HAND = 32649;
        private const uint OCR_APPSTARTING = 32650;

        private static void Main(string[] args)
        {
            // 独立恢复模式：供 restore-cursor.bat / 父进程紧急调用
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--restore-cursor")
                {
                    ForceRestoreSystemCursor();
                    return;
                }
            }

            // 正常启动前先恢复，避免上次崩溃后光标仍不可见
            ForceRestoreSystemCursor();

            AppDomain.CurrentDomain.ProcessExit += delegate
            {
                Cleanup();
            };

            try
            {
                Run(args);
            }
            finally
            {
                Cleanup();
            }
        }

        /** 查找目标窗口，启动 stdin 命令线程与光标轮询线程，进入消息循环 */
        private static void Run(string[] args)
        {
            int pid = 0;
            for (int i = 0; i < args.Length; i++)
            {
                if (args[i] == "--pid" && i + 1 < args.Length)
                    int.TryParse(args[i + 1], out pid);
                else if (args[i] == "--title" && i + 1 < args.Length)
                    _titleFilter = args[i + 1];
            }

            for (int i = 0; i < 120 && _targetHwnd == IntPtr.Zero; i++)
            {
                _targetHwnd = FindWindow(pid, _titleFilter);
                if (_targetHwnd == IntPtr.Zero) Thread.Sleep(50);
            }

            if (_targetHwnd == IntPtr.Zero)
            {
                Console.WriteLine("{\"type\":\"error\",\"message\":\"window not found\"}");
                Console.Out.Flush();
                return;
            }

            _savedExStyle = GetWindowLong(_targetHwnd, GWL_EXSTYLE);
            Console.WriteLine("{\"type\":\"ready\",\"hwnd\":" + _targetHwnd.ToInt64() + "}");
            Console.Out.Flush();

            Thread stdinThread = new Thread(ReadStdin);
            stdinThread.IsBackground = true;
            stdinThread.Start();

            Thread pollThread = new Thread(PollCursor);
            pollThread.IsBackground = true;
            pollThread.Start();

            MSG msg;
            while (GetMessage(out msg, IntPtr.Zero, 0, 0))
            {
                TranslateMessage(ref msg);
                DispatchMessage(ref msg);
            }
        }

        /** 读取父进程命令行（关闭穿透 / 恢复光标 / 退出） */
        private static void ReadStdin()
        {
            string line;
            while ((line = Console.ReadLine()) != null)
            {
                line = line.Trim().ToLowerInvariant();
                if (line == "quit" || line == "exit")
                {
                    // 退出消息循环前先恢复光标，避免残留隐藏状态
                    Cleanup();
                    PostQuitMessage(0);
                    break;
                }
                if (line == "clickthrough:1" || line == "clickthrough:on")
                    SetClickThrough(true);
                else if (line == "clickthrough:0" || line == "clickthrough:off")
                    SetClickThrough(false);
                else if (line == "restore-cursor")
                    ForceRestoreSystemCursor();
            }

            // 父进程关闭 stdin 时同样走清理
            Cleanup();
            PostQuitMessage(0);
        }

        /** ~60fps 轮询全局光标；同时检测左键按下边沿作为 click 事件 */
        private static void PollCursor()
        {
            while (!_cleaning)
            {
                if (_targetHwnd != IntPtr.Zero && !IsWindow(_targetHwnd))
                {
                    Cleanup();
                    PostQuitMessage(0);
                    break;
                }

                POINT pt;
                if (GetCursorPos(out pt))
                {
                    bool leftDown = (GetAsyncKeyState(VK_LBUTTON) & 0x8000) != 0;
                    bool clicked = leftDown && !_prevLeftDown;
                    _prevLeftDown = leftDown;
                    EmitMouse(pt.X, pt.Y, clicked);
                }
                Thread.Sleep(15);
            }
        }

        /** 输出鼠标 JSON；屏幕坐标转换为目标窗口客户区坐标 */
        private static void EmitMouse(int screenX, int screenY, bool click)
        {
            if (!click && screenX == _lastX && screenY == _lastY) return;
            _lastX = screenX;
            _lastY = screenY;

            POINT pt = new POINT { X = screenX, Y = screenY };
            int clientX = screenX;
            int clientY = screenY;
            if (_targetHwnd != IntPtr.Zero && ScreenToClient(_targetHwnd, ref pt))
            {
                clientX = pt.X;
                clientY = pt.Y;
            }

            if (click)
                Console.WriteLine("{\"type\":\"click\",\"x\":" + clientX + ",\"y\":" + clientY + "}");
            else
                Console.WriteLine("{\"type\":\"mouse\",\"x\":" + clientX + ",\"y\":" + clientY + "}");
            Console.Out.Flush();
        }

        /**
         * 开关鼠标穿透。
         * 开启：加上 WS_EX_TRANSPARENT，并隐藏系统光标（由 NW 画布画准星）。
         * 关闭：还原扩展样式，并恢复系统光标方案。
         */
        private static void SetClickThrough(bool enabled)
        {
            if (_targetHwnd == IntPtr.Zero) return;
            if (enabled == _clickThrough) return;

            int style = GetWindowLong(_targetHwnd, GWL_EXSTYLE);
            if (enabled)
            {
                _savedExStyle = style;
                style |= WS_EX_LAYERED | WS_EX_TRANSPARENT | WS_EX_NOACTIVATE;
                SetWindowLong(_targetHwnd, GWL_EXSTYLE, style);
                _clickThrough = true;
                HideSystemCursor();
            }
            else
            {
                style = _savedExStyle;
                style |= WS_EX_LAYERED;
                style &= ~WS_EX_TRANSPARENT;
                style &= ~WS_EX_NOACTIVATE;
                SetWindowLong(_targetHwnd, GWL_EXSTYLE, style);
                _clickThrough = false;
                ForceRestoreSystemCursor();
            }

            Console.WriteLine("{\"type\":\"clickthrough\",\"enabled\":" + (enabled ? "true" : "false") + "}");
            Console.Out.Flush();
        }

        /** 创建全透明光标（AND 掩码全 1） */
        private static IntPtr CreateBlankCursor()
        {
            int width = 32;
            int height = 32;
            int stride = width / 8;
            // 单色光标掩码高度为 2*height：上半 AND，下半 XOR
            byte[] mask = new byte[stride * height * 2];
            for (int i = 0; i < stride * height; i++) mask[i] = 0xFF;

            GCHandle handle = GCHandle.Alloc(mask, GCHandleType.Pinned);
            try
            {
                IntPtr hMask = CreateBitmap(width, height * 2, 1, 1, handle.AddrOfPinnedObject());
                ICONINFO info = new ICONINFO();
                info.fIcon = false;
                info.xHotspot = 0;
                info.yHotspot = 0;
                info.hbmMask = hMask;
                info.hbmColor = IntPtr.Zero;
                IntPtr cursor = CreateIconIndirect(ref info);
                DeleteObject(hMask);
                return cursor;
            }
            finally
            {
                handle.Free();
            }
        }

        /**
         * 用空白光标替换常见系统光标类型。
         * 注意：SetSystemCursor 会接管句柄所有权；必须在退出时 SPI_SETCURSORS 还原。
         */
        private static void HideSystemCursor()
        {
            if (_cursorHidden) return;
            uint[] ids = new uint[]
            {
                OCR_NORMAL, OCR_IBEAM, OCR_WAIT, OCR_CROSS, OCR_UP,
                OCR_SIZENWSE, OCR_SIZENESW, OCR_SIZEWE, OCR_SIZENS,
                OCR_SIZEALL, OCR_NO, OCR_HAND, OCR_APPSTARTING
            };
            for (int i = 0; i < ids.Length; i++)
            {
                IntPtr blank = CreateBlankCursor();
                if (blank != IntPtr.Zero) SetSystemCursor(blank, ids[i]);
            }
            _cursorHidden = true;
        }

        /** 从当前系统鼠标方案重新加载全部光标 */
        private static void ForceRestoreSystemCursor()
        {
            SystemParametersInfo(SPI_SETCURSORS, 0, IntPtr.Zero, SPIF_UPDATEINIFILE | SPIF_SENDCHANGE);
            SystemParametersInfo(SPI_SETCURSORS, 0, IntPtr.Zero, SPIF_SENDCHANGE);
            _cursorHidden = false;
        }

        /** 优先按窗口标题匹配，其次按 PID；应对 NW.js 多进程 HWND 归属差异 */
        private static IntPtr FindWindow(int preferredPid, string titleFilter)
        {
            IntPtr byTitle = IntPtr.Zero;
            IntPtr byPid = IntPtr.Zero;

            EnumWindows(delegate(IntPtr hWnd, IntPtr lParam)
            {
                if (!IsWindowVisible(hWnd)) return true;

                StringBuilder sb = new StringBuilder(512);
                GetWindowText(hWnd, sb, sb.Capacity);
                string title = sb.ToString();
                if (string.IsNullOrEmpty(title)) return true;

                bool titleMatch =
                    title.IndexOf(titleFilter, StringComparison.OrdinalIgnoreCase) >= 0 ||
                    title.IndexOf("Mouse Effect", StringComparison.OrdinalIgnoreCase) >= 0 ||
                    title.IndexOf("Mouse FX", StringComparison.OrdinalIgnoreCase) >= 0;

                uint windowPid;
                GetWindowThreadProcessId(hWnd, out windowPid);

                if (titleMatch)
                {
                    byTitle = hWnd;
                    if (preferredPid > 0 && windowPid == (uint)preferredPid)
                    {
                        byPid = hWnd;
                        return false;
                    }
                }
                else if (preferredPid > 0 && windowPid == (uint)preferredPid && byPid == IntPtr.Zero)
                {
                    byPid = hWnd;
                }
                return true;
            }, IntPtr.Zero);

            if (byTitle != IntPtr.Zero) return byTitle;
            return byPid;
        }

        /** 幂等清理：取消穿透 + 强制恢复系统光标 */
        private static void Cleanup()
        {
            if (_cleaning) return;
            _cleaning = true;

            try
            {
                if (_clickThrough && _targetHwnd != IntPtr.Zero && IsWindow(_targetHwnd))
                {
                    int style = _savedExStyle | WS_EX_LAYERED;
                    style &= ~WS_EX_TRANSPARENT;
                    style &= ~WS_EX_NOACTIVATE;
                    SetWindowLong(_targetHwnd, GWL_EXSTYLE, style);
                    _clickThrough = false;
                }
            }
            catch { }

            try
            {
                ForceRestoreSystemCursor();
            }
            catch { }
        }
    }
}
