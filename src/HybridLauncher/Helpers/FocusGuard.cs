using System.Runtime.InteropServices;
using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// A game in front must keep the focus. Windows tells this class each time the foreground window changes (a WinEvent hook on the
/// UI thread). When one of Hybrid Launcher's own windows (the main window, an achievement pop-up) becomes the foreground while a
/// game was in front, and nobody touched the keyboard, mouse, or controller just before (alt-tab, click, pad navigation), Hybrid
/// Launcher took it by itself: a game in exclusive full screen then minimizes or loses its input. The foreground is given back to
/// the game at once, and the log says which window took it and what the app was doing, so the cause can be found and fixed.
/// Windows / Xbox Full Screen Experience shell hosts (OmniConsole.exe, ApplicationFrameHost.exe, Explorer, GameBar) are never
/// treated as active games when returning foreground, so launching Hybrid Launcher as an Xbox FSE frontend works reliably.
/// </summary>
public static class FocusGuard
{
    static nint _hook;
    static WinEventProc? _proc; // kept alive while the hook exists
    static nint _lastOther;     // the last foreground window of another process
    static long _allowUntil;
    static long _lastPadTick;
    static string? _context;    // what the app was doing lately (set around pop-ups)
    static long _contextUntil;

    public static void Start()
    {
        if (_hook != 0) return;
        try
        {
            _proc = OnEvent;
            _hook = SetWinEventHook(3 /* EVENT_SYSTEM_FOREGROUND */, 3, 0, _proc, 0, 0, 0 /* OUTOFCONTEXT */);
            if (_hook == 0) Log.Warn("Focus guard: hook refused");
            var fg = GetForegroundWindow();
            if (fg != 0 && !Ours(fg)) _lastOther = fg;
        }
        catch (Exception ex) { Log.Warn($"Focus guard: {ex.Message}"); }
    }

    public static void Stop()
    {
        if (_hook != 0) UnhookWinEvent(_hook);
        _hook = 0;
    }

    /// <summary>Hybrid Launcher comes forward on purpose for a while (startup, Home button, notification clicked).</summary>
    public static void Allow(int ms = 2500) => _allowUntil = Math.Max(_allowUntil, Environment.TickCount64 + ms);

    /// <summary>Records controller activity so XInput/Gamepad navigation counts as intentional user input.</summary>
    public static void NoteControllerInput() => Volatile.Write(ref _lastPadTick, Environment.TickCount64);

    /// <summary>True when Windows Xbox Full Screen Experience (OmniConsole family / FSE shell) is currently the foreground shell.</summary>
    public static bool IsGamingShellInFront()
    {
        var fg = GetForegroundWindow();
        if (fg == 0) return false;
        var proc = ProcessShortName(fg);
        return IsOmniConsoleFamily(proc) || proc is "anyfse" or "shellhost" or "onexconsole";
    }

    /// <summary>
    /// Names what the app is doing (e.g. "achievement pop-up opening"), for the log line if the focus is taken within the next
    /// moment (Windows reports the change a little later, on the UI thread's queue).
    /// </summary>
    public static void Note(string what)
    {
        _context = what;
        _contextUntil = Environment.TickCount64 + 1500;
    }

    static void OnEvent(nint hook, uint ev, nint hwnd, int idObject, int idChild, uint thread, uint time)
    {
        try
        {
            if (hwnd == 0) return;
            if (!Ours(hwnd))
            {
                _lastOther = hwnd;
                return;
            }
            var from = _lastOther;
            if (from == 0 || !IsWindow(from) || Environment.TickCount64 < _allowUntil) return;
            // Never hand foreground back to a dismissed, hidden, minimized, or DWM-cloaked overlay (e.g., Game Bar after closing).
            if (!IsEffectivelyVisible(from)) return;
            // A hand on the keyboard, mouse, or controller in the last half second: alt-tab, click, or Xbox FSE frontend launch.
            // Also check live controller state directly so a first press returning from an overlay isn't mistaken for an unprompted focus steal.
            if (XInputPad.HasAnyInput() || (DualSensePad.TryRead(out var ds) && ds.HasActivity) || (XboxHidPad.TryRead(out var xh) && xh.HasActivity))
            {
                NoteControllerInput();
                return;
            }
            if (MsSinceInput() < 500) return;
            // Never hand foreground back to Windows or Xbox Full Screen Experience shell hosts (OmniConsole, OneXConsole, GameBar, etc.)
            // unless a tracked game session is actually running.
            bool activeSession = GameSessions.Active().Count > 0;
            if (!activeSession && IsShellHost(from)) return;
            // Only when the window left was a game's: a game being watched, or a non-shell app in full screen.
            bool game = activeSession || FullScreen(from);
            if (!game) return;
            Log.Warn($"Focus guard: \"{Title(hwnd)}\" ({Class(hwnd)}) took the foreground from {ProcessName(from)} without any input" +
                     $"{(_context is null || Environment.TickCount64 > _contextUntil ? "" : $" right after {_context}")}; given back");
            ToFront(from);
        }
        catch (Exception ex) { Log.Warn($"Focus guard: {ex.Message}"); }
    }

    /// <summary>The foreground window covers its whole monitor (a game in full screen, exclusive or borderless).</summary>
    public static bool FullScreen(nint hwnd)
    {
        if (!GetWindowRect(hwnd, out var r)) return false;
        var mon = MonitorFromWindow(hwnd, 2);
        var info = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        if (!GetMonitorInfo(mon, ref info)) return false;
        return r.Left <= info.Monitor.Left && r.Top <= info.Monitor.Top && r.Right >= info.Monitor.Right && r.Bottom >= info.Monitor.Bottom;
    }

    /// <summary>Snapshot of the current foreground window and how Hybrid Launcher should classify it.</summary>
    public readonly record struct ForegroundSnapshot(
        bool IsOurs,
        bool IsOverlay,
        bool IsStranded,
        bool IsPassiveShell,
        string Process,
        string Class,
        bool Visible);

    /// <summary>Inspects the current foreground window in a single pass so reclaim/yield decisions never race.</summary>
    public static ForegroundSnapshot InspectForeground()
    {
        bool gameActive = GameSessions.Active().Count > 0;
        var fg = GetForegroundWindow();
        if (fg == 0)
            return new ForegroundSnapshot(false, false, !gameActive, !gameActive, "no window", "", false);
        var cls = Class(fg);
        if (Ours(fg))
            return new ForegroundSnapshot(true, false, false, false, "HybridLauncher.exe", cls, true);
        var proc = ProcessName(fg);
        bool visible = IsEffectivelyVisible(fg);
        if (!visible)
            return new ForegroundSnapshot(false, false, !gameActive, !gameActive, proc, cls, false);
        if (IsShellOverlaySurface(fg))
            return new ForegroundSnapshot(false, true, false, false, proc, cls, true);
        if (cls is "Progman" or "WorkerW")
            return new ForegroundSnapshot(false, false, !gameActive, !gameActive, proc, cls, true);
        if (cls is "Shell_TrayWnd" or "Shell_SecondaryTrayWnd")
            return new ForegroundSnapshot(false, false, false, !gameActive, proc, cls, true);
        return new ForegroundSnapshot(false, false, false, false, proc, cls, true);
    }

    /// <summary>True when an interactive Windows/Xbox shell overlay (task switcher, Game Bar, OmniConsole, etc.) visibly owns the foreground.</summary>
    public static bool IsShellOverlayInFront(out string procName, out string className)
    {
        var snap = InspectForeground();
        if (snap.IsOverlay)
        {
            procName = snap.Process;
            className = snap.Class;
            return true;
        }
        procName = "";
        className = "";
        return false;
    }

    /// <summary>True when no game session is active and Windows left foreground stranded on null, desktop shell, or a hidden/cloaked overlay (never while a visible shell overlay owns foreground).</summary>
    public static bool IsForegroundStranded() => InspectForeground().IsStranded;

    /// <summary>
    /// 3.0.0-rc.7 / rc.13: True when no game is being played and Windows left foreground on a passive/non-interactive shell
    /// surface (no window, hidden/cloaked overlay, desktop, or taskbar) behind Hybrid Launcher. Visible interactive shell overlays
    /// (task switcher, ShellHost, ShellExperienceHost, XboxGameBarWidgets, GameBar, OmniConsole family) and real apps return false
    /// so Hybrid Launcher yields foreground and controller input while the user navigates them.
    /// </summary>
    public static bool ShellHoldsForeground(out string name)
    {
        var snap = InspectForeground();
        name = snap.IsOurs ? "" : snap.Process;
        return snap.IsPassiveShell;
    }

    /// <summary>The window in front is another app in full screen (a game): Hybrid Launcher must not come forward by itself.</summary>
    public static bool GameInFront()
    {
        var fg = GetForegroundWindow();
        if (fg == 0 || Ours(fg)) return false;
        if (GameSessions.Active().Count > 0) return true;
        return IsEffectivelyVisible(fg) && FullScreen(fg) && !IsShellHost(fg);
    }

    static bool IsCloaked(nint hwnd)
    {
        try { return DwmGetWindowAttribute(hwnd, 14 /* DWMWA_CLOAKED */, out int cloaked, sizeof(int)) == 0 && cloaked != 0; }
        catch { return false; }
    }

    static bool IsEffectivelyVisible(nint hwnd) =>
        hwnd != 0 && IsWindow(hwnd) && IsWindowVisible(hwnd) && !IsIconic(hwnd) && !IsCloaked(hwnd);

    static bool IsOmniConsoleFamily(string proc) =>
        proc.Equals("omniconsole", StringComparison.Ordinal) || proc.StartsWith("omniconsole.", StringComparison.Ordinal) || proc.StartsWith("omniconsole", StringComparison.Ordinal);

    /// <summary>
    /// Recognizes interactive Windows/Xbox/handheld shell overlays and task switchers that are real foreground owners:
    /// ShellExperienceHost, MultitaskingViewFrame, XamlExplorerHostIslandWindow, XboxGameBarWidgets, ShellHost, GameBar,
    /// Start/Search/Lock/TextInput overlays, and the OmniConsole family (OmniConsole, OmniConsole.PhantomKey, OmniConsole.PhantomLink, etc.).
    /// </summary>
    static bool IsShellOverlaySurface(nint hwnd)
    {
        if (IsShellOverlayWindow(hwnd)) return true;
        var root = GetAncestor(hwnd, 2 /* GA_ROOT */);
        return root != 0 && root != hwnd && IsShellOverlayWindow(root);
    }

    static bool IsShellOverlayWindow(nint hwnd)
    {
        var cls = Class(hwnd);
        if (cls is "MultitaskingViewFrame" or "XamlExplorerHostIslandWindow") return true;
        var proc = ProcessShortName(hwnd);
        if (IsOmniConsoleFamily(proc)) return true;
        return proc is "shellexperiencehost" or "shellhost" or "xboxgamebarwidgets" or "xboxgamebar"
            or "gamebar" or "gamebarftserver" or "startmenuexperiencehost" or "searchhost"
            or "lockapp" or "textinputhost" or "anyfse" or "onexconsole"
            or "armourycrate" or "armourycratese" or "legionspace" or "msicenterm" or "ayaspace"
            or "handheldcompanion" or "motionassistant" or "gameoverlayui";
    }

    static bool IsShellHost(nint hwnd)
    {
        var cls = Class(hwnd);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd"
            or "MultitaskingViewFrame" or "XamlExplorerHostIslandWindow") return true;
        var proc = ProcessShortName(hwnd);
        if (IsOmniConsoleFamily(proc)) return true;
        return proc is "anyfse" or "shellhost" or "onexconsole" or "xboxpcapp" or "xboxgamebar" or "xboxgamebarwidgets"
            or "gamebar" or "gamebarftserver" or "applicationframehost" or "shellexperiencehost"
            or "startmenuexperiencehost" or "searchhost" or "explorer" or "lockapp" or "textinputhost" or "dwm"
            or "armourycrate" or "armourycratese" or "legionspace" or "msicenterm" or "ayaspace"
            or "handheldcompanion" or "motionassistant" or "gameoverlayui" or "rtss";
    }

    static bool Ours(nint hwnd)
    {
        _ = GetWindowThreadProcessId(hwnd, out uint pid);
        return pid == (uint)Environment.ProcessId;
    }

    public static double MsSinceInput()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf<LastInputInfo>() };
        double kbdMouse = GetLastInputInfo(ref info) ? unchecked((uint)Environment.TickCount - info.Time) : double.MaxValue;
        long padTick = Volatile.Read(ref _lastPadTick);
        double padMs = padTick > 0 ? Math.Max(0, Environment.TickCount64 - padTick) : double.MaxValue;
        return Math.Min(kbdMouse, padMs);
    }

    static void ToFront(nint hwnd)
    {
        // This process has the foreground now, so Windows lets it hand it on.
        if (IsIconic(hwnd)) ShowWindow(hwnd, 9);
        SetForegroundWindow(hwnd);
    }

    static string Title(nint hwnd)
    {
        var buf = new char[256];
        int n = GetWindowText(hwnd, buf, buf.Length);
        return n > 0 ? new string(buf, 0, Math.Min(n, buf.Length)) : "";
    }

    static string Class(nint hwnd)
    {
        var buf = new char[256];
        int n = GetClassName(hwnd, buf, buf.Length);
        return n > 0 ? new string(buf, 0, Math.Min(n, buf.Length)) : "";
    }

    static string ProcessShortName(nint hwnd)
    {
        try
        {
            _ = GetWindowThreadProcessId(hwnd, out uint pid);
            using var p = System.Diagnostics.Process.GetProcessById((int)pid);
            return p.ProcessName.ToLowerInvariant();
        }
        catch { return ""; }
    }

    static string ProcessName(nint hwnd)
    {
        var name = ProcessShortName(hwnd);
        return name.Length > 0 ? name + ".exe" : "another app";
    }

    delegate void WinEventProc(nint hook, uint ev, nint hwnd, int idObject, int idChild, uint thread, uint time);

    [StructLayout(LayoutKind.Sequential)] struct LastInputInfo { public uint Size, Time; }
    [StructLayout(LayoutKind.Sequential)] struct RectI { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public RectI Monitor, Work; public uint Flags; }

    [DllImport("user32.dll")] static extern nint SetWinEventHook(uint min, uint max, nint module, WinEventProc proc, uint pid, uint thread, uint flags);
    [DllImport("user32.dll")] static extern bool UnhookWinEvent(nint hook);
    [DllImport("user32.dll")] static extern nint GetForegroundWindow();
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32.dll")] static extern bool IsWindow(nint hwnd);
    [DllImport("user32.dll")] static extern bool IsWindowVisible(nint hwnd);
    [DllImport("user32.dll")] static extern bool IsIconic(nint hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(nint hwnd, int cmd);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(nint hwnd, int attr, out int value, int size);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(nint hwnd, out uint pid);
    [DllImport("user32.dll")] static extern bool GetLastInputInfo(ref LastInputInfo info);
    [DllImport("user32.dll")] static extern bool GetWindowRect(nint hwnd, out RectI rect);
    [DllImport("user32.dll")] static extern nint MonitorFromWindow(nint hwnd, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(nint monitor, ref MonitorInfo info);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetWindowText(nint hwnd, [Out] char[] text, int max);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(nint hwnd, [Out] char[] text, int max);
    [DllImport("user32.dll")] static extern nint GetAncestor(nint hwnd, uint gaFlags);
}
