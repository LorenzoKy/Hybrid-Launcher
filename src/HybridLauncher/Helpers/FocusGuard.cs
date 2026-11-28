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

    /// <summary>True when Windows Xbox Full Screen Experience (OmniConsole.exe) is currently the foreground shell.</summary>
    public static bool IsGamingShellInFront()
    {
        var fg = GetForegroundWindow();
        return fg != 0 && ProcessShortName(fg) is "omniconsole" or "anyfse" or "shellhost" or "onexconsole";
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

    /// <summary>True when no game session is active and Windows left foreground stranded on null, desktop shell, or a hidden/cloaked overlay.</summary>
    public static bool IsForegroundStranded()
    {
        if (GameSessions.Active().Count > 0) return false;
        var fg = GetForegroundWindow();
        if (fg == 0 || !IsEffectivelyVisible(fg)) return true;
        return Class(fg) is "Progman" or "WorkerW";
    }

    /// <summary>
    /// 3.0.0-rc.7: Hybrid Launcher set as the Xbox Full Screen Experience home app (through a tool such as AnyFSE) is shown full
    /// screen, but Windows can leave the foreground on the FSE shell (OmniConsole), the desktop, a cloaked overlay or nothing at
    /// all. Touch reaches the window anyway, the controller did not: it was read only for the foreground window. True when no
    /// game is being played and what Windows calls the foreground is such a shell window, never another app's real window
    /// (a File Explorer window counts as an app). <paramref name="name"/> says which process holds it, for the log.
    /// </summary>
    public static bool ShellHoldsForeground(out string name)
    {
        name = "";
        if (GameSessions.Active().Count > 0) return false;
        var fg = GetForegroundWindow();
        if (fg == 0) { name = "no window"; return true; }
        if (Ours(fg)) return false;
        name = ProcessName(fg);
        if (!IsEffectivelyVisible(fg)) return true;
        var cls = Class(fg);
        if (cls is "CabinetWClass" or "ExploreWClass") return false;
        return IsShellHost(fg);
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

    static bool IsShellHost(nint hwnd)
    {
        var cls = Class(hwnd);
        if (cls is "Progman" or "WorkerW" or "Shell_TrayWnd" or "Shell_SecondaryTrayWnd") return true;
        var proc = ProcessShortName(hwnd);
        return proc is "omniconsole" or "anyfse" or "shellhost" or "onexconsole" or "xboxpcapp" or "xboxgamebar" or "xboxgamebarwidgets"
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

    static double MsSinceInput()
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
}
