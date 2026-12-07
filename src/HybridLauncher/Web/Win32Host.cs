using System.Runtime.InteropServices;
using HybridLauncher.Core;
using Microsoft.Web.WebView2.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The app's window (3.0): a top-level window made with CreateWindowEx, the WebView2 put straight into it through a
/// CoreWebView2Controller, no XAML at all. The window keeps Windows' own frame for resizing, snap and the shadow, with the
/// caption removed (WM_NCCALCSIZE) so the page's title bar (app-region: drag) is the caption.
///
/// It is made hidden (the app may start in the notification area) and shown by <see cref="Show"/>. Closing it (X, Alt+F4, the
/// taskbar) only raises <see cref="CloseRequested"/>: MainWindow decides between the notification area and quitting.
/// </summary>
internal static partial class Win32Host
{
    public static IntPtr Hwnd { get; private set; }
    public static CoreWebView2Controller? Controller { get; private set; }
    public static bool Exists => Hwnd != IntPtr.Zero;
    public static bool Maximized => Exists && IsZoomed(Hwnd);
    public static bool Minimized => Exists && IsIconic(Hwnd);
    public static bool Visible => Exists && IsWindowVisible(Hwnd);
    public static bool Fullscreen => _fullscreen;
    public static bool HasWebFocus => _webHasFocus;

    static bool _fullscreen;
    static bool _webHasFocus;
    static long _lastFocusAssertTick;
    static int _idleFocusRetries;
    static long _beforeStyle;
    static bool _beforeMax;
    static int _fsW, _fsH;
    static WINDOWPLACEMENT _beforePlacement;

    /// <summary>X, Alt+F4 or the taskbar's Close.</summary>
    public static event Action? CloseRequested;

    /// <summary>Maximized, restored, minimized, shown or hidden.</summary>
    public static event Action? StateChanged;

    /// <summary>The window came to the front.</summary>
    public static event Action? Activated;

    /// <summary>The window came to the front (true) or another window did (false).</summary>
    public static event Action<bool>? ActiveChanged;

    /// <summary>The window moved or was resized (popovers and tips placed by the app follow).</summary>
    public static event Action? Moved;

    /// <summary>The screens changed (a resolution, a screen plugged in or out).</summary>
    public static event Action? DisplayChanged;

    static WndProcDelegate? _proc; // kept alive: Windows calls it for the window's whole life
    const string ClassName = "HybridLauncherWindow";

    /// <summary>The size of the window when not maximized (saved for the next start), in physical pixels.</summary>
    public static (int Width, int Height)? NormalSize
    {
        get
        {
            if (!Exists) return null;
            var wp = new WINDOWPLACEMENT { length = Marshal.SizeOf<WINDOWPLACEMENT>() };
            if (!GetWindowPlacement(Hwnd, ref wp)) return null;
            var r = wp.rcNormalPosition;
            return (r.Right - r.Left, r.Bottom - r.Top);
        }
    }

    /// <summary>Makes the window, hidden, at the size of the last session (0: the default size), centred on the screen.</summary>
    public static void Create(int width, int height)
    {
        if (Hwnd != IntPtr.Zero) return;
        var instance = GetModuleHandle(null);
        _proc = WndProc;
        IntPtr large = IntPtr.Zero, small = IntPtr.Zero;
        try { ExtractIconEx(Environment.ProcessPath ?? "", 0, out large, out small, 1); } catch { }
        var wc = new WNDCLASSEX
        {
            cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
            // Omit CS_HREDRAW|CS_VREDRAW: full client invalidation on resize fights DirectComposition/MPO during live drag-resize.
            style = 0,
            lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_proc),
            hInstance = instance,
            hCursor = LoadCursor(IntPtr.Zero, 32512),
            hbrBackground = IntPtr.Zero,
            lpszClassName = ClassName,
            hIcon = large,
            hIconSm = small,
        };
        RegisterClassEx(ref wc);
        const uint WS_OVERLAPPEDWINDOW = 0x00CF0000;
        const uint WS_CLIPCHILDREN = 0x02000000;
        const uint WS_CLIPSIBLINGS = 0x04000000;
        const uint WS_EX_NOREDIRECTIONBITMAP = 0x00200000;
        // WS_EX_NOREDIRECTIONBITMAP + WS_CLIPCHILDREN drops the legacy GDI redirection surface so Windows DWM promotes the
        // Chromium DirectComposition swapchain natively (MPO / Hardware Flip) during both live desktop resizing and fullscreen.
        Hwnd = CreateWindowEx(WS_EX_NOREDIRECTIONBITMAP, ClassName, AppInfo.Name,
            WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN | WS_CLIPSIBLINGS, unchecked((int)0x80000000), unchecked((int)0x80000000),
            1320, 880, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
        // Dark frame, rounded corners and 1px DWM top frame so Windows 11 resize/snap and MPO composition behave natively.
        int dark = 1;
        DwmSetWindowAttribute(Hwnd, 20, ref dark, sizeof(int));
        ApplyDwmFrame(Hwnd, false);
        // The size of the last session, else 1320 x 880 at this screen's scale; clamped to the screen and centred on it.
        double k = GetDpiForWindow(Hwnd) / 96.0;
        int w = width > 0 ? width : (int)(1320 * k), h = height > 0 ? height : (int)(880 * k);
        var work = WorkArea(Hwnd);
        w = Math.Min(w, work.Right - work.Left);
        h = Math.Min(h, work.Bottom - work.Top);
        int x = work.Left + (work.Right - work.Left - w) / 2, y = work.Top + (work.Bottom - work.Top - h) / 2;
        // The caption removed: the frame is worked out again at once.
        SetWindowPos(Hwnd, IntPtr.Zero, x, y, w, h, 0x0004 | 0x0020 | 0x0010); // NOZORDER|FRAMECHANGED|NOACTIVATE
        Log.Info($"Window made ({w} x {h})");
    }

    /// <summary>Shows the window (maximized when asked), in front when <paramref name="activate"/>, else behind what is in front.</summary>
    public static void Show(bool maximized, bool activate)
    {
        if (!Exists) return;
        if (maximized) ShowWindow(Hwnd, 3); // SW_SHOWMAXIMIZED
        else if (IsIconic(Hwnd)) ShowWindow(Hwnd, activate ? 9 : 4); // SW_RESTORE : SW_SHOWNOACTIVATE
        else ShowWindow(Hwnd, activate ? 5 : 8); // SW_SHOW : SW_SHOWNA
        if (Controller is not null && !IsIconic(Hwnd))
        {
            Resize();
            Controller.IsVisible = true;
        }
        if (activate)
        {
            SetForegroundWindow(Hwnd);
            QueueFocus();
        }
        NotifyState();
    }

    public static void Hide()
    {
        if (!Exists) return;
        ShowWindow(Hwnd, 0);
        // A hidden browser draws nothing and lets the page know it is hidden (timers and videos slow down).
        if (Controller is not null) Controller.IsVisible = false;
        NotifyState();
    }

    /// <summary>The browser put into the window (WebHost makes the environment and sets the page up).</summary>
    public static async Task<CoreWebView2> AttachAsync(CoreWebView2Environment env)
    {
        var controller = await env.CreateCoreWebView2ControllerAsync(Hwnd);
        // Opaque dark base so Chromium keeps DirectWrite ClearType LCD subpixel rendering enabled across the whole UI.
        controller.DefaultBackgroundColor = System.Drawing.Color.FromArgb(255, 32, 32, 32);
        // Keep physical pixel 1:1 bounds so live drag-resize and multi-monitor snap avoid fractional DIP jitter.
        controller.BoundsMode = CoreWebView2BoundsMode.UseRawPixels;
        controller.ShouldDetectMonitorScaleChanges = true;
        Controller = controller;
        Resize();
        controller.IsVisible = IsWindowVisible(Hwnd);
        controller.GotFocus += (_, _) => { _webHasFocus = true; _idleFocusRetries = 0; };
        controller.LostFocus += (_, _) => _webHasFocus = false;
        controller.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
        // Keys the page does not take (Alt+F4, Alt+Space) still reach the window.
        controller.AcceleratorKeyPressed += (_, e) =>
        {
            if (e.KeyEventKind == CoreWebView2KeyEventKind.SystemKeyDown && e.VirtualKey == 0x73) { e.Handled = true; Close(); }
        };
        return controller.CoreWebView2;
    }

    public static double Scale => Hwnd == IntPtr.Zero ? 1 : GetDpiForWindow(Hwnd) / 96.0;

    public static void Minimize() => DispatcherQueue.Main.TryEnqueue(() =>
    {
        if (Hwnd != IntPtr.Zero && !IsIconic(Hwnd)) ShowWindow(Hwnd, 6);
    });

    public static void ToggleMaximize() => DispatcherQueue.Main.TryEnqueue(() =>
    {
        if (Hwnd == IntPtr.Zero) return;
        if (_fullscreen) { SetFullscreen(false); return; }
        ShowWindow(Hwnd, IsZoomed(Hwnd) ? 9 : 3);
    });

    /// <summary>Borderless fullscreen across the current monitor (for Big Picture Mode), restoring exact placement on exit.</summary>
    public static void SetFullscreen(bool on) => DispatcherQueue.Main.TryEnqueue(() =>
    {
        if (Hwnd == IntPtr.Zero || _fullscreen == on) return;
        const int GWL_STYLE = -16;
        const uint WS_OVERLAPPEDWINDOW = 0x00CF0000;
        const uint WS_POPUP = 0x80000000;
        const uint WS_CLIPCHILDREN = 0x02000000;
        const uint WS_CLIPSIBLINGS = 0x04000000;
        if (on)
        {
            _beforeMax = IsZoomed(Hwnd);
            _beforePlacement = new WINDOWPLACEMENT { length = Marshal.SizeOf<WINDOWPLACEMENT>() };
            GetWindowPlacement(Hwnd, ref _beforePlacement);
            _beforeStyle = GetWindowLongPtr(Hwnd, GWL_STYLE).ToInt64();
            _fullscreen = true;
            var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
            GetMonitorInfo(MonitorFromWindow(Hwnd, 2), ref mi);
            _fsW = mi.rcMonitor.Right - mi.rcMonitor.Left;
            _fsH = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
            if (_beforeMax) ShowWindow(Hwnd, 9);
            // Match exact monitor bounds with borderless popup style so DWM/MPO Independent Flip and VRR/FreeSync work cleanly
            // (Big Picture renders its own GPU-composited cursor inside the swapchain, so hardware cursor plane is not needed).
            SetWindowLongPtr(Hwnd, GWL_STYLE, new IntPtr(unchecked((int)(WS_POPUP | WS_CLIPCHILDREN | WS_CLIPSIBLINGS))));
            ApplyDwmFrame(Hwnd, true);
            SetWindowPos(Hwnd, IntPtr.Zero, mi.rcMonitor.Left, mi.rcMonitor.Top, _fsW, _fsH,
                0x0020 | 0x0040); // SWP_FRAMECHANGED | SWP_SHOWWINDOW
            if (GetForegroundWindow() != Hwnd) SetForegroundWindow(Hwnd);
            QueueFocus();
            EnsureCursorVisible();
            PokeWebViewCursor();
        }
        else
        {
            _fullscreen = false;
            _fsW = 0;
            _fsH = 0;
            SetWindowLongPtr(Hwnd, GWL_STYLE, new IntPtr(_beforeStyle != 0 ? _beforeStyle : unchecked((int)(WS_OVERLAPPEDWINDOW | WS_CLIPCHILDREN | WS_CLIPSIBLINGS))));
            SetWindowPlacement(Hwnd, ref _beforePlacement);
            if (_beforeMax) ShowWindow(Hwnd, 3);
            ApplyDwmFrame(Hwnd, false);
            SetWindowPos(Hwnd, IntPtr.Zero, 0, 0, 0, 0, 0x0001 | 0x0002 | 0x0004 | 0x0020 | 0x0200);
        }
        Resize();
        NotifyState();
    });

    static void PokeWebViewCursor()
    {
        try
        {
            if (GetCursorPos(out var pt) && GetWindowRect(Hwnd, out var wr)
                && pt.X >= wr.Left && pt.X < wr.Right && pt.Y >= wr.Top && pt.Y < wr.Bottom)
            {
                var c = pt;
                ScreenToClient(Hwnd, ref c);
                IntPtr lParam = (IntPtr)(((c.Y & 0xFFFF) << 16) | (c.X & 0xFFFF));
                EnumChildWindows(Hwnd, (child, _) =>
                {
                    PostMessage(child, 0x0200, IntPtr.Zero, lParam); // WM_MOUSEMOVE forces WebView2 cursor hit-test
                    return true;
                }, IntPtr.Zero);
            }
        }
        catch { }
    }

    static void EnsureCursorVisible()
    {
        try
        {
            var ci = new CURSORINFO { cbSize = Marshal.SizeOf<CURSORINFO>() };
            if (GetCursorInfo(ref ci) && ci.flags == 0)
            {
                for (int i = 0; i < 4 && ShowCursor(true) < 0; i++) { }
            }
        }
        catch { }
    }

    /// <summary>Asks the window to close, as Alt+F4 does (so "close to the notification area" applies).</summary>
    public static void Close() { if (Hwnd != IntPtr.Zero) PostMessage(Hwnd, 0x0010, IntPtr.Zero, IntPtr.Zero); }

    /// <summary>The window goes for good (the app is quitting).</summary>
    public static void Destroy()
    {
        if (Hwnd == IntPtr.Zero) return;
        DestroyWindow(Hwnd);
    }

    public static void NoteWebFocus(bool hasFocus)
    {
        _webHasFocus = hasFocus;
        if (hasFocus) _idleFocusRetries = 0;
    }

    public static void Focus()
    {
        if (!Exists || !Visible || Minimized || Controller is not { IsVisible: true } ctrl || GetForegroundWindow() != Hwnd) return;
        _lastFocusAssertTick = Environment.TickCount64;
        try { ctrl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic); }
        catch (Exception ex) { Log.Warn($"Window focus: {ex.Message}"); }
    }

    /// <summary>Re-asserts WebView2 keyboard focus when our window is foreground but the web view lacks focus (throttled).</summary>
    public static bool EnsureWebFocus(int minIntervalMs = 750, bool idle = false)
    {
        if (_webHasFocus) return false;
        if (!Exists || !Visible || Minimized || Controller is not { IsVisible: true } ctrl || GetForegroundWindow() != Hwnd) return false;
        if (idle && _idleFocusRetries >= 6) return false;
        long now = Environment.TickCount64;
        if (now - _lastFocusAssertTick < minIntervalMs) return false;
        _lastFocusAssertTick = now;
        if (idle) _idleFocusRetries++;
        else _idleFocusRetries = 0;
        try
        {
            ctrl.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
            return true;
        }
        catch (Exception ex)
        {
            Log.Warn($"Window focus: {ex.Message}");
            return false;
        }
    }

    static bool _queuedState, _queuedMove, _queuedFocus, _queuedActive;
    static bool _lastActive;

    static void QueueFocus(bool throttled = false)
    {
        if (_queuedFocus) return;
        _queuedFocus = true;
        DispatcherQueue.Main.TryEnqueue(() =>
        {
            _queuedFocus = false;
            if (throttled) EnsureWebFocus(250, idle: false);
            else Focus();
        });
    }

    static void NotifyState()
    {
        if (_queuedState) return;
        _queuedState = true;
        DispatcherQueue.Main.TryEnqueue(() =>
        {
            _queuedState = false;
            if (!Exists) return;
            ShellFeed.Changed();
            StateChanged?.Invoke();
        });
    }

    static void NotifyMove()
    {
        if (_queuedMove) return;
        _queuedMove = true;
        DispatcherQueue.Main.TryEnqueue(() =>
        {
            _queuedMove = false;
            if (!Exists) return;
            try { Controller?.NotifyParentWindowPositionChanged(); } catch { }
            Moved?.Invoke();
        });
    }

    static void NotifyActive(bool active)
    {
        _lastActive = active;
        if (_queuedActive) return;
        _queuedActive = true;
        DispatcherQueue.Main.TryEnqueue(() =>
        {
            _queuedActive = false;
            if (!Exists) return;
            if (_lastActive) Activated?.Invoke();
            ActiveChanged?.Invoke(_lastActive);
        });
    }

    /// <summary>The window's client area in physical pixels.</summary>
    public static (int Width, int Height) ClientSize
    {
        get
        {
            if (!Exists) return (0, 0);
            GetClientRect(Hwnd, out var r);
            return (r.Right - r.Left, r.Bottom - r.Top);
        }
    }

    /// <summary>The window's place on the screen in physical pixels.</summary>
    public static (int X, int Y) ClientOrigin
    {
        get
        {
            var p = new POINT();
            if (Exists) ClientToScreen(Hwnd, ref p);
            return (p.X, p.Y);
        }
    }

    static void Resize()
    {
        if (Controller is null || Hwnd == IntPtr.Zero || IsIconic(Hwnd)) return;
        GetClientRect(Hwnd, out var r);
        int w = _fullscreen && _fsW > 0 ? _fsW : r.Right - r.Left;
        int h = _fullscreen && _fsH > 0 ? _fsH : r.Bottom - r.Top;
        if (w <= 0 || h <= 0) return;
        Controller.Bounds = new System.Drawing.Rectangle(0, 0, w, h);
    }

    static RECT WorkArea(IntPtr hwnd)
    {
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        GetMonitorInfo(MonitorFromWindow(hwnd, 2), ref mi);
        return mi.rcWork;
    }

    static IntPtr WndProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        try
        {
            switch (msg)
            {
                case 0x0014: // WM_ERASEBKGND: Chromium/DirectComposition owns the surface; skip GDI erase during live resize
                    return (IntPtr)1;
                case 0x0083 when wParam != IntPtr.Zero: // WM_NCCALCSIZE: Windows' frame on the sides and the foot, no caption
                {
                    if (_fullscreen) return IntPtr.Zero;
                    var p = Marshal.PtrToStructure<NCCALCSIZE_PARAMS>(lParam);
                    int top = p.rgrc0.Top;
                    var result = DefWindowProc(hwnd, msg, wParam, lParam);
                    p = Marshal.PtrToStructure<NCCALCSIZE_PARAMS>(lParam);
                    // Maximized: trim the off-screen FrameY overhang. Restored: keep 1px top border so Windows DWM/hit-test
                    // retains native top-edge resize and crisp Win11 border/shadow alongside WebView2.
                    p.rgrc0.Top = IsZoomed(hwnd) ? top + FrameY(hwnd) : top + 1;
                    Marshal.StructureToPtr(p, lParam, false);
                    return result;
                }
                case 0x0084: // WM_NCHITTEST: keep top edge and top corners resizable cleanly
                {
                    var hit = DefWindowProc(hwnd, msg, wParam, lParam);
                    if (!_fullscreen && !IsZoomed(hwnd))
                    {
                        GetWindowRect(hwnd, out var wr);
                        int x = (short)((long)lParam & 0xFFFF);
                        int y = (short)(((long)lParam >> 16) & 0xFFFF);
                        int fx = FrameX(hwnd), fy = FrameY(hwnd);
                        if (y < wr.Top + fy)
                        {
                            if (x < wr.Left + fx * 2) return 13; // HTTOPLEFT
                            if (x >= wr.Right - fx * 2) return 14; // HTTOPRIGHT
                            return 12; // HTTOP
                        }
                    }
                    return hit;
                }
                case 0x0005: // WM_SIZE
                {
                    bool iconic = wParam.ToInt64() == 1 || IsIconic(hwnd);
                    if (Controller is not null)
                    {
                        if (iconic)
                        {
                            if (Controller.IsVisible) Controller.IsVisible = false;
                        }
                        else
                        {
                            Resize();
                            bool vis = IsWindowVisible(hwnd);
                            if (Controller.IsVisible != vis) Controller.IsVisible = vis;
                        }
                        NotifyState();
                        if (!iconic) NotifyMove();
                    }
                    return IntPtr.Zero;
                }
                case 0x0003: // WM_MOVE
                    if (!IsIconic(hwnd)) NotifyMove();
                    break;
                case 0x0006: // WM_ACTIVATE
                {
                    long wp = wParam.ToInt64();
                    bool active = (wp & 0xFFFF) != 0;
                    bool iconic = ((wp >> 16) & 0xFFFF) != 0 || IsIconic(hwnd);
                    bool visible = IsWindowVisible(hwnd);
                    if (!active) _webHasFocus = false;
                    else _idleFocusRetries = 0;
                    NotifyActive(active && !iconic && visible);
                    if (active && !iconic && visible) QueueFocus();
                    break;
                }
                case 0x0007: // WM_SETFOCUS: host HWND received keyboard focus; hand it to WebView2 (throttled)
                    if (IsWindowVisible(hwnd) && !IsIconic(hwnd) && !_webHasFocus) QueueFocus(throttled: true);
                    break;
                case 0x0024: // WM_GETMINMAXINFO: allow native Windows Snap / quarter-snap / FancyZones at 125-150% DPI too
                {
                    var mmi = Marshal.PtrToStructure<MINMAXINFO>(lParam);
                    double k = GetDpiForWindow(hwnd) / 96.0;
                    mmi.ptMinTrackSize.X = (int)(420 * k);
                    mmi.ptMinTrackSize.Y = (int)(320 * k);
                    Marshal.StructureToPtr(mmi, lParam, false);
                    return IntPtr.Zero;
                }
                case 0x0232: // WM_EXITSIZEMOVE: ensure bounds lock in after live drag-resize or Snap completes
                    Resize();
                    break;
                case 0x02E0: // WM_DPICHANGED: to the size Windows suggests for the new screen (or refit monitor in fullscreen)
                {
                    if (_fullscreen)
                        RefreshFullscreenBounds(hwnd);
                    else
                    {
                        var r = Marshal.PtrToStructure<RECT>(lParam);
                        SetWindowPos(hwnd, IntPtr.Zero, r.Left, r.Top, r.Right - r.Left, r.Bottom - r.Top, 0x0004 | 0x0010);
                    }
                    WebHost.ScaleChangedFromHost();
                    return IntPtr.Zero;
                }
                case 0x007E: // WM_DISPLAYCHANGE
                    if (_fullscreen) RefreshFullscreenBounds(hwnd);
                    DisplayChanged?.Invoke();
                    break;
                case 0x001A: // WM_SETTINGCHANGE: Windows' text size and colours
                    WebHost.ScaleChangedFromHost();
                    break;
                case 0x0010: // WM_CLOSE: MainWindow decides (notification area or quit)
                    CloseRequested?.Invoke();
                    return IntPtr.Zero;
                case 0x0002: // WM_DESTROY
                    try { Controller?.Close(); } catch { }
                    Controller = null;
                    _webHasFocus = false;
                    Hwnd = IntPtr.Zero;
                    return IntPtr.Zero;
            }
        }
        catch (Exception ex) { Log.Warn($"Window message 0x{msg:X4}: {ex.Message}"); }
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }

    static void RefreshFullscreenBounds(IntPtr hwnd)
    {
        if (!_fullscreen || hwnd == IntPtr.Zero) return;
        var mi = new MONITORINFO { cbSize = Marshal.SizeOf<MONITORINFO>() };
        if (!GetMonitorInfo(MonitorFromWindow(hwnd, 2), ref mi)) return;
        int w = mi.rcMonitor.Right - mi.rcMonitor.Left;
        int h = mi.rcMonitor.Bottom - mi.rcMonitor.Top;
        if (w <= 0 || h <= 0) return;
        _fsW = w;
        _fsH = h;
        SetWindowPos(hwnd, IntPtr.Zero, mi.rcMonitor.Left, mi.rcMonitor.Top, _fsW, _fsH, 0x0004 | 0x0010 | 0x0020); // SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED
        Resize();
    }

    static void ApplyDwmFrame(IntPtr hwnd, bool fullscreen)
    {
        if (hwnd == IntPtr.Zero) return;
        // DWMWA_WINDOW_CORNER_PREFERENCE = 33 (2 = DWMWCP_ROUND, 1 = DWMWCP_DONOTROUND)
        int corner = fullscreen ? 1 : 2;
        try { DwmSetWindowAttribute(hwnd, 33, ref corner, sizeof(int)); } catch { }
        var margins = fullscreen ? default : new MARGINS { Top = 1 };
        try { DwmExtendFrameIntoClientArea(hwnd, ref margins); } catch { }
    }

    static int FrameX(IntPtr hwnd)
    {
        uint dpi = GetDpiForWindow(hwnd);
        return GetSystemMetricsForDpi(32, dpi) + GetSystemMetricsForDpi(92, dpi); // SM_CXSIZEFRAME + SM_CXPADDEDBORDER
    }

    static int FrameY(IntPtr hwnd)
    {
        uint dpi = GetDpiForWindow(hwnd);
        return GetSystemMetricsForDpi(33, dpi) + GetSystemMetricsForDpi(92, dpi); // SM_CYSIZEFRAME + SM_CXPADDEDBORDER
    }

    delegate IntPtr WndProcDelegate(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    delegate bool EnumChildProc(IntPtr hwnd, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize; public uint style; public IntPtr lpfnWndProc; public int cbClsExtra; public int cbWndExtra;
        public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground;
        public string? lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct POINT { public int X, Y; }
    [StructLayout(LayoutKind.Sequential)] struct MINMAXINFO { public POINT ptReserved, ptMaxSize, ptMaxPosition, ptMinTrackSize, ptMaxTrackSize; }
    [StructLayout(LayoutKind.Sequential)] struct NCCALCSIZE_PARAMS { public RECT rgrc0, rgrc1, rgrc2; public IntPtr lppos; }
    [StructLayout(LayoutKind.Sequential)] struct WINDOWPLACEMENT { public int length, flags, showCmd; public POINT ptMinPosition, ptMaxPosition; public RECT rcNormalPosition; }
    [StructLayout(LayoutKind.Sequential)] struct MONITORINFO { public int cbSize; public RECT rcMonitor, rcWork; public uint dwFlags; }
    [StructLayout(LayoutKind.Sequential)] struct CURSORINFO { public int cbSize, flags; public IntPtr hCursor; public POINT ptScreenPos; }
    [StructLayout(LayoutKind.Sequential)] struct MARGINS { public int Left, Right, Top, Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(uint exStyle, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern IntPtr DefWindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsZoomed(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(IntPtr hwnd);
    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] static extern bool ClientToScreen(IntPtr hwnd, ref POINT p);
    [DllImport("user32.dll")] static extern bool GetWindowPlacement(IntPtr hwnd, ref WINDOWPLACEMENT wp);
    [DllImport("user32.dll")] static extern bool SetWindowPlacement(IntPtr hwnd, [In] ref WINDOWPLACEMENT wp);
    [DllImport("user32.dll")] static extern IntPtr GetWindowLongPtr(IntPtr hwnd, int nIndex);
    [DllImport("user32.dll")] static extern IntPtr SetWindowLongPtr(IntPtr hwnd, int nIndex, IntPtr dwNewLong);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern uint GetDpiForWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern int GetSystemMetricsForDpi(int index, uint dpi);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(POINT pt, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO mi);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr instance, int id);
    [DllImport("user32.dll")] static extern IntPtr SetCursor(IntPtr hCursor);
    [DllImport("user32.dll")] static extern int ShowCursor(bool show);
    [DllImport("user32.dll")] static extern bool GetCursorInfo(ref CURSORINFO pci);
    [DllImport("user32.dll")] static extern bool GetCursorPos(out POINT lpPoint);
    [DllImport("user32.dll")] static extern bool ScreenToClient(IntPtr hwnd, ref POINT lpPoint);
    [DllImport("user32.dll")] static extern bool EnumChildWindows(IntPtr parent, EnumChildProc cb, IntPtr lParam);
    [DllImport("gdi32.dll")] static extern IntPtr CreateSolidBrush(uint color);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string? name);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint ExtractIconEx(string file, int index, out IntPtr large, out IntPtr small, uint count);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr hwnd, ref MARGINS margins);
}
