using System.Diagnostics;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Core.Opti;

namespace HybridLauncher.Core;

public enum GameRunState { Stopped, Starting, Running, Stopping }

/// <summary>
/// Which games are running: the ones started from Hybrid Launcher (watched from the click on Play) and any other game found running from
/// its folder. Every 2 seconds the game's whole install folder (every sub-folder too) is checked for a running exe, so a game that hands
/// over from a launcher exe to one in a sub-folder (Xbox games: gamelaunchhelper → start_protected_game → Binaries\WinGDK\Game.exe;
/// Unreal games: Game.exe → Game\Binaries\Win64\Game-Win64-Shipping.exe) stays one session, and a game closed in any way (its own menu,
/// Alt+F4, a crash, Task Manager, Stop in Hybrid Launcher) is seen as closed. On top of that:
///  • time played for non-Steam games (Steam counts its own);
///  • Smart HDR: Windows HDR is turned on when a game with Smart HDR starts, from Hybrid Launcher or not (only if it was off), and off
///    again when it closes.
/// Events are raised on the thread that started the first session (the UI thread).
/// </summary>
public static class GameSessions
{
    sealed class Session
    {
        public required Game Game;
        public required GameSettings Settings;
        // The folder watched: the game's install folder when its exe sits inside it (see WatchDir), with every sub-folder.
        public required string Dir;
        public GameRunState State;
        public DateTime StartedAt;
        public DateTime? RunningSince;
        /// <summary>First time a non-helper process under the game's folder was seen during Starting.</summary>
        public DateTime? ProcessSeenAt;
        /// <summary>First time a real game window (not a splash/helper) was seen open during Starting.</summary>
        public DateTime? WindowSeenAt;
        /// <summary>When the game was first seen running (UTC); RunningSince moves on as the minutes are counted.</summary>
        public DateTime? FirstRunning;
        public double PendingMinutes;
        public int Misses;
        public string? Process;
        public bool Launched;
        /// <summary>The game process waited on (its exit checks the game at once instead of at the next 2 s look).</summary>
        public int WaitPid;
        public RegisteredWaitHandle? Wait;
        public WaitHandle? WaitObject;
    }

    sealed class ProcessHandle : WaitHandle
    {
        public ProcessHandle(nint handle) => SafeWaitHandle = new Microsoft.Win32.SafeHandles.SafeWaitHandle(handle, ownsHandle: true);
    }

    /// <summary>
    /// Waits on the game's process (SYNCHRONIZE only, granted for most processes): when it exits the sessions are checked at once
    /// and twice more within a second, so a closed game ends its session in about a second instead of 4 to 6 (1.4.0-rc.20: the
    /// window came back late, and users opened it by hand before the app saw the game closed).
    /// </summary>
    static void WaitOnExit(Session s, int pid)
    {
        if (pid <= 0 || s.WaitPid == pid) return;
        StopWaiting(s);
        var h = OpenProcess(0x00100000, false, pid);
        if (h == 0) return;
        ProcessHandle? handle = null;
        try
        {
            handle = new ProcessHandle(h);
            s.WaitPid = pid;
            s.WaitObject = handle;
            s.Wait = ThreadPool.RegisterWaitForSingleObject(handle, (_, _) => _ = QuickChecksAsync(), null, Timeout.Infinite, executeOnlyOnce: true);
        }
        catch (Exception ex)
        {
            s.WaitObject = null;
            s.WaitPid = 0;
            try { handle?.Dispose(); } catch { }
            Log.Warn($"Session wait: {ex.Message}");
        }
    }

    static void StopWaiting(Session s)
    {
        try { s.Wait?.Unregister(null); } catch { }
        try { s.WaitObject?.Dispose(); } catch { }
        s.Wait = null;
        s.WaitObject = null;
        s.WaitPid = 0;
    }

    static async Task QuickChecksAsync()
    {
        foreach (var delay in new[] { 150, 500, 500, 600 })
        {
            await Task.Delay(delay);
            Tick();
        }
    }

    static readonly Dictionary<string, Session> Sessions = new(StringComparer.OrdinalIgnoreCase);
    static SynchronizationContext? _ui;
    static Timer? _timer;
    static int _ticking;

    /// <summary>A game's state changed (game id).</summary>
    public static event Action<string>? Changed;

    /// <summary>A game's time played changed (game id).</summary>
    public static event Action<string>? PlaytimeChanged;

    /// <summary>A game closed, however it was started or closed (cloud saves go up then).</summary>
    public static event Action<Game>? Ended;

    /// <summary>Smart HDR could not switch HDR (message for the user).</summary>
    public static event Action<string>? HdrProblem;

    static void OnUi(Action a)
    {
        if (_ui is null) a();
        else _ui.Post(_ => { try { a(); } catch (Exception ex) { Log.Error("Game session event", ex); } }, null);
    }

    public static GameRunState State(string gameId)
    {
        lock (Sessions) return Sessions.TryGetValue(gameId, out var s) ? s.State : GameRunState.Stopped;
    }

    public static bool IsActive(string gameId) => State(gameId) is GameRunState.Starting or GameRunState.Running or GameRunState.Stopping;

    /// <summary>The game's current session was started from Hybrid Launcher (not found running on its own).</summary>
    public static bool WasLaunched(string gameId)
    {
        lock (Sessions) return Sessions.TryGetValue(gameId, out var s) && s.State != GameRunState.Stopped && s.Launched;
    }

    /// <summary>Ids of the games running or starting now.</summary>
    public static List<string> Active()
    {
        lock (Sessions) return Sessions.Values.Where(s => s.State != GameRunState.Stopped).Select(s => s.Game.Id).ToList();
    }

    // When Play was last pressed for a game here (or its launched session ended): a session that shows up soon after is still
    // that launch. Games that start through a launcher exe, restart themselves once (Steam's DRM wrapper, anti-cheat) or come
    // up before the launch call returned were taken for games "started outside" and the window stayed on screen over them.
    static readonly Dictionary<string, DateTime> Intent = new(StringComparer.OrdinalIgnoreCase);
    static readonly TimeSpan IntentFor = TimeSpan.FromMinutes(3), RestartFor = TimeSpan.FromSeconds(75);

    /// <summary>Play was pressed for this game: called before anything is started, so whatever finds the game running knows.</summary>
    public static void WillLaunch(string gameId)
    {
        lock (Sessions) Intent[gameId] = DateTime.UtcNow + IntentFor;
    }

    // Under the Sessions lock.
    static bool Intended(string gameId) => Intent.TryGetValue(gameId, out var until) && DateTime.UtcNow < until;

    /// <summary>Called right after the game was started from Hybrid Launcher: turns HDR on when the game asks for it, then watches it.</summary>
    public static void Launched(Game game, GameSettings settings, string dir)
    {
        _ui ??= SynchronizationContext.Current;
        if (settings.SmartHdr) HdrOn(game);
        else if (EffectiveAutoBrightness(settings, out var pct)) BrightnessOn(game, pct);
        lock (Sessions)
        {
            if (Sessions.TryGetValue(game.Id, out var prev)) StopWaiting(prev);
            Sessions[game.Id] = new Session { Game = game, Settings = settings, Dir = WatchDir(game, dir), State = GameRunState.Starting, StartedAt = DateTime.UtcNow, Launched = true };
            Intent[game.Id] = DateTime.UtcNow + IntentFor;
        }
        Raise(game.Id);
        EnsureTimer();
    }

    /// <summary>
    /// Looks once whether a game is running although Hybrid Launcher did not start it (opened from its launcher); then it is watched too.
    /// Cheap enough for the game page to call when it opens.
    /// </summary>
    public static void Observe(Game game, GameSettings settings, string? dir)
    {
        _ui ??= SynchronizationContext.Current;
        if (dir is null || IsActive(game.Id)) return;
        dir = WatchDir(game, dir);
        _ = Task.Run(() =>
        {
            var running = RunningUnder(dir);
            if (running is null) return;
            lock (Sessions)
            {
                if (Sessions.TryGetValue(game.Id, out var s))
                {
                    if (s.State != GameRunState.Stopped) return;
                    StopWaiting(s);
                }
                Sessions[game.Id] = new Session
                {
                    Game = game, Settings = settings, Dir = dir, State = GameRunState.Running, StartedAt = DateTime.UtcNow,
                    RunningSince = DateTime.UtcNow, FirstRunning = DateTime.UtcNow, Process = running, Launched = Intended(game.Id),
                };
            }
            Log.Info($"Session: {game.Name} found running ({running})");
            if (settings.SmartHdr) OnUi(() => HdrOn(game));
            else if (EffectiveAutoBrightness(settings, out var pct)) BrightnessOn(game, pct);
            OnUi(() => Raise(game.Id));
            EnsureTimer();
        });
    }

    // ---------- every game, however it was started ----------

    static Func<IEnumerable<(Game Game, GameSettings Settings)>>? _library;
    static Timer? _scanTimer;
    static int _scanning;
    // The exe path of each process seen (asked once per process id; a reused id with another start time is asked again). Shared by
    // the library scan and the sessions' own checks, so it is locked.
    static readonly Dictionary<int, (DateTime Start, string? Path)> Seen = [];

    /// <summary>
    /// Watches every game of the library, not only those opened in Hybrid Launcher: every few seconds the running processes are matched
    /// against the games' folders, so a game started from Steam, a shortcut or its own exe, before or after Hybrid Launcher, shows as
    /// running (Play becomes Stop, time played counts, the tray says so) and as closed once it is gone — as Steam and other
    /// launchers do. Cheap: each process's path is asked of Windows once, with the lightest access right.
    /// </summary>
    public static void WatchAll(Func<IEnumerable<(Game Game, GameSettings Settings)>> library)
    {
        _ui ??= SynchronizationContext.Current;
        _library = library;
        _scanTimer ??= new Timer(_ => Scan(), null, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(3));
    }

    static void Scan()
    {
        if (_library is null || Interlocked.Exchange(ref _scanning, 1) == 1) return;
        try
        {
            // The game folders, longest first (a game inside another game's folder is that game, not the outer one). A folder at
            // the top of a drive ("D:\Games") is never a single game.
            var games = _library()
                .Select(g => (g.Game, g.Settings, Dir: g.Game.InstallDir?.TrimEnd('\\', '/') ?? ""))
                .Where(g => IsGameFolder(g.Dir) && !g.Game.NotInstalled && !g.Game.Installing)
                .OrderByDescending(g => g.Dir.Length).ToList();
            if (games.Count == 0) return;
            var alive = new HashSet<int>();
            var found = new Dictionary<string, (Game Game, GameSettings Settings, string Exe)>(StringComparer.OrdinalIgnoreCase);
            // Process ids only (EnumProcesses): Process.GetProcesses made a few hundred objects every 2 s.
            var pids = new uint[4096];
            if (!EnumProcesses(pids, (uint)(pids.Length * sizeof(uint)), out uint needed)) needed = 0;
            int count = Math.Min(pids.Length, (int)(needed / sizeof(uint)));
            for (int i = 0; i < count; i++)
            {
                {
                    int pid = (int)pids[i];
                    if (pid <= 4) continue;
                    alive.Add(pid);
                    if (PathOf(pid) is not { } path) continue;
                    foreach (var g in games)
                    {
                        if (!path.StartsWith(g.Dir + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                        if (IsHelperExe(path)) break;
                        found.TryAdd(g.Game.Id, (g.Game, g.Settings, path));
                        break;
                    }
                }
            }
            lock (Seen) foreach (var pid in Seen.Keys.Where(k => !alive.Contains(k)).ToList()) Seen.Remove(pid);

            foreach (var (id, (game, settings, exe)) in found)
            {
                bool added = false, launched = false;
                lock (Sessions)
                {
                    if (!Sessions.TryGetValue(id, out var s) || s.State == GameRunState.Stopped)
                    {
                        if (s is not null) StopWaiting(s);
                        Sessions[id] = new Session
                        {
                            Game = game, Settings = settings, Dir = WatchDir(game, Path.GetDirectoryName(exe)!), State = GameRunState.Running,
                            StartedAt = DateTime.UtcNow, RunningSince = DateTime.UtcNow, FirstRunning = DateTime.UtcNow, Process = Path.GetFileName(exe),
                            Launched = launched = Intended(id),
                        };
                        added = true;
                    }
                    else if (s.State == GameRunState.Starting && !Below(exe, s.Dir))
                    {
                        // Started from Hybrid Launcher through a launcher: the game's own exe may sit in another folder than the one watched.
                        s.Dir = WatchDir(game, Path.GetDirectoryName(exe)!);
                    }
                }
                if (!added) continue;
                Log.Info($"Session: {game.Name} found running ({Path.GetFileName(exe)}), {(launched ? "started from Hybrid Launcher a moment ago" : "started outside Hybrid Launcher")}");
                // Smart HDR / Auto SDR Brightness follow the game however it was started (the Xbox app, Steam, a shortcut), not only from Play here.
                if (settings.SmartHdr) OnUi(() => HdrOn(game));
                else if (EffectiveAutoBrightness(settings, out var pct)) BrightnessOn(game, pct);
                OnUi(() =>
                {
                    settings.LastPlayed = DateTime.Now;
                    if (game.Store != GameStore.Steam) PlaytimeLedger.Started(game, DateTime.Now);
                    SettingsStore.Save();
                    PlaytimeChanged?.Invoke(game.Id);
                });
                Raise(id);
                EnsureTimer();
            }
        }
        catch (Exception ex) { Log.Warn($"Game watch: {ex.Message}"); }
        finally { Interlocked.Exchange(ref _scanning, 0); }
    }

    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
    static extern nint OpenProcess(uint access, bool inherit, int pid);

    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true, CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern bool QueryFullProcessImageName(nint process, int flags, System.Text.StringBuilder name, ref int size);

    [System.Runtime.InteropServices.DllImport("kernel32.dll")]
    static extern bool CloseHandle(nint handle);

    /// <summary>
    /// Crash reporters, uninstallers and redistributables shipped in a game folder are not the game. Crashpad's handler is also
    /// run by many other apps (browsers, Discord, launchers) under the same name.
    /// </summary>
    internal static bool IsHelperExe(string exe)
    {
        var name = Path.GetFileNameWithoutExtension(exe);
        return name.Contains("crashreport", StringComparison.OrdinalIgnoreCase) || name.Contains("crashhandler", StringComparison.OrdinalIgnoreCase)
            || name.Contains("crashpad", StringComparison.OrdinalIgnoreCase) || name.StartsWith("unins", StringComparison.OrdinalIgnoreCase)
            || name.Contains("redist", StringComparison.OrdinalIgnoreCase);
    }

    static bool IsSplashOrWrapper(string exe)
    {
        var name = Path.GetFileNameWithoutExtension(exe);
        return IsHelperExe(exe) || name.Contains("easyanticheat", StringComparison.OrdinalIgnoreCase)
            || name.Equals("start_protected_game", StringComparison.OrdinalIgnoreCase)
            || name.Contains("battleye", StringComparison.OrdinalIgnoreCase)
            || name.StartsWith("beclient", StringComparison.OrdinalIgnoreCase)
            || name.StartsWith("beservice", StringComparison.OrdinalIgnoreCase);
    }

    delegate bool EnumWindowsProc(nint hwnd, nint lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, nint lParam);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool IsWindowVisible(nint hwnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool IsIconic(nint hwnd);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(nint hwnd, out uint lpdwProcessId);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern bool GetWindowRect(nint hwnd, out RECT rect);

    [System.Runtime.InteropServices.DllImport("user32.dll", CharSet = System.Runtime.InteropServices.CharSet.Unicode)]
    static extern int GetClassName(nint hwnd, System.Text.StringBuilder lpClassName, int nMaxCount);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern nint GetWindowLongPtr(nint hwnd, int nIndex);

    [System.Runtime.InteropServices.DllImport("dwmapi.dll")]
    static extern int DwmGetWindowAttribute(nint hwnd, int dwAttribute, out int pvAttribute, int cbAttribute);

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct RECT { public int Left, Top, Right, Bottom; }

    /// <summary>
    /// True when a real game process under <paramref name="dir"/> owns a visible, non-tiny top-level window (excludes tiny splashes,
    /// anti-cheat popups, console windows, and cloaked helpers), so Hybrid Launcher stays open until the game window appears.
    /// </summary>
    static bool HasOpenGameWindow(string dir)
    {
        var pids = new HashSet<uint>();
        foreach (var p in Under(dir, helpers: false))
        {
            using (p)
            {
                if (PathOf(p) is { } path && !IsSplashOrWrapper(path)) pids.Add((uint)p.Id);
            }
        }
        if (pids.Count == 0) return false;

        bool found = false;
        EnumWindows((hwnd, lParam) =>
        {
            if (!IsWindowVisible(hwnd) || IsIconic(hwnd)) return true;
            _ = GetWindowThreadProcessId(hwnd, out uint pid);
            if (!pids.Contains(pid)) return true;
            if (DwmGetWindowAttribute(hwnd, 14, out int cloaked, sizeof(int)) == 0 && cloaked != 0) return true;
            if (!GetWindowRect(hwnd, out var rect)) return true;
            int w = rect.Right - rect.Left, h = rect.Bottom - rect.Top;
            if (w < 360 || h < 220) return true;
            long exStyle = GetWindowLongPtr(hwnd, -20).ToInt64();
            if ((exStyle & 0x00000080L) != 0 && (w < 640 || h < 400)) return true; // WS_EX_TOOLWINDOW small splash
            var cls = new System.Text.StringBuilder(64);
            if (GetClassName(hwnd, cls, cls.Capacity) > 0 && cls.ToString().Equals("ConsoleWindowClass", StringComparison.Ordinal)) return true;
            found = true;
            return false;
        }, 0);
        return found;
    }

    /// <summary>A folder that can be one game's: not the top of a drive and not a library root like "D:\Games".</summary>
    static bool IsGameFolder(string dir) => dir.Length > 3 && dir.Count(c => c == '\\') >= 2;

    static bool Below(string path, string dir) => path.StartsWith(dir.TrimEnd('\\', '/') + "\\", StringComparison.OrdinalIgnoreCase);

    /// <summary>
    /// The folder to watch for a game: its install folder when the exe sits inside it, so the launcher exe handing over to the real
    /// game in a sub-folder (Xbox, Unreal) is still the same game; else the exe's own folder (an exe picked by hand elsewhere).
    /// </summary>
    static string WatchDir(Game game, string exeDir)
    {
        var root = game.InstallDir?.TrimEnd('\\', '/');
        exeDir = exeDir.TrimEnd('\\', '/');
        return root is not null && IsGameFolder(root) && (exeDir.Equals(root, StringComparison.OrdinalIgnoreCase) || Below(exeDir, root)) ? root : exeDir;
    }

    /// <summary>A process's exe path, asked of Windows once per process (a reused id with another start time is asked again).</summary>
    /// <summary>
    /// The process's exe path, cached by pid and start time (a reused pid is read again). Both come from one handle opened with
    /// limited rights: Process.StartTime needed more and threw "access denied" for every protected process, every 3 seconds.
    /// </summary>
    static string? PathOf(Process p) => PathOf(p.Id);

    static string? PathOf(int pid)
    {
        var h = OpenProcess(0x1000, false, pid);
        if (h == 0) return null;
        try
        {
            var start = GetProcessTimes(h, out var created, out _, out _, out _) ? DateTime.FromFileTimeUtc(created) : default;
            lock (Seen) if (Seen.TryGetValue(pid, out var seen) && seen.Start == start) return seen.Path;
            var sb = new System.Text.StringBuilder(1024);
            int size = sb.Capacity;
            var path = QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString(0, size) : null;
            lock (Seen) Seen[pid] = (start, path);
            return path;
        }
        finally { CloseHandle(h); }
    }

    [System.Runtime.InteropServices.DllImport("psapi.dll", SetLastError = true)]
    static extern bool EnumProcesses(uint[] pids, uint size, out uint needed);

    [System.Runtime.InteropServices.DllImport("kernel32.dll", SetLastError = true)]
    static extern bool GetProcessTimes(nint process, out long creation, out long exit, out long kernel, out long user);

    /// <summary>The processes whose exe sits in this folder or any folder below it, matched by their real path.</summary>
    static List<Process> Under(string dir, bool helpers)
    {
        var list = new List<Process>();
        foreach (var p in Process.GetProcesses())
        {
            if (p.Id > 4 && PathOf(p) is { } path && Below(path, dir) && (helpers || !IsHelperExe(path))) list.Add(p);
            else p.Dispose();
        }
        return list;
    }

    /// <summary>The exe name of a game process running from this folder or below it, or null (crash handlers and the like do not count).</summary>
    static string? RunningUnder(string dir) => RunningUnder(dir, out _);

    static string? RunningUnder(string dir, out int pid)
    {
        var procs = Under(dir, helpers: false);
        pid = procs.Count > 0 ? procs[0].Id : 0;
        try { return procs.Count > 0 ? procs[0].ProcessName + ".exe" : null; }
        finally { foreach (var p in procs) p.Dispose(); }
    }

    /// <summary>The processes whose exe sits right in this folder, matched by their real path (never by name alone).</summary>
    internal static List<Process> InFolder(string dir, bool helpers)
    {
        var list = new List<Process>();
        string[] names;
        try { names = Directory.GetFiles(dir, "*.exe").Select(Path.GetFileNameWithoutExtension).ToArray()!; }
        catch { return list; }
        var wanted = new HashSet<string>(names.Where(n => helpers || !IsHelperExe(n)), StringComparer.OrdinalIgnoreCase);
        if (wanted.Count == 0) return list;
        // One look at the running processes for every exe of the folder (2.0.0-rc.9): GetProcessesByName walks them all on each
        // call, once per exe, and a game page asks on every refresh (10-25 ms on the UI thread for a folder of a few exes).
        foreach (var p in Process.GetProcesses())
        {
            if (!wanted.Contains(p.ProcessName)) { p.Dispose(); continue; }
            // A path Windows will not give is another program's process with the same name: never assume it is the game.
            var path = ImagePath(p.Id);
            if (path is not null && string.Equals(Path.GetDirectoryName(path), dir.TrimEnd('\\', '/'), StringComparison.OrdinalIgnoreCase)) list.Add(p);
            else p.Dispose();
        }
        return list;
    }

    /// <summary>A process's exe path, asked with PROCESS_QUERY_LIMITED_INFORMATION (works for most processes, even elevated ones).</summary>
    internal static string? ImagePath(int pid)
    {
        var h = OpenProcess(0x1000, false, pid);
        if (h == 0) return null;
        try
        {
            var sb = new System.Text.StringBuilder(1024);
            int size = sb.Capacity;
            return QueryFullProcessImageName(h, 0, sb, ref size) ? sb.ToString(0, size) : null;
        }
        finally { CloseHandle(h); }
    }

    /// <summary>
    /// Closes the game: asks its windows to close (the game can save), then ends every process still running from its folder
    /// after a few seconds. True when it is gone.
    /// </summary>
    public static async Task<bool> StopAsync(string gameId)
    {
        Session? s;
        lock (Sessions)
        {
            if (!Sessions.TryGetValue(gameId, out s) || s.State == GameRunState.Stopped) return true;
            s.State = GameRunState.Stopping;
        }
        Raise(gameId);
        var dir = s.Dir;
        bool gone = await Task.Run(async () =>
        {
            foreach (var p in Processes(dir)) using (p) { try { p.CloseMainWindow(); } catch { } }
            for (int i = 0; i < 16; i++)
            {
                await Task.Delay(500);
                if (RunningUnder(dir) is null) return true;
            }
            foreach (var p in Processes(dir))
                using (p)
                {
                    try { p.Kill(entireProcessTree: true); }
                    catch (Exception ex) { Log.Warn($"Stop {p.ProcessName}: {ex.Message}"); }
                }
            for (int i = 0; i < 10; i++)
            {
                await Task.Delay(300);
                if (RunningUnder(dir) is null) return true;
            }
            return false;
        });
        Log.Info($"Stop {s.Game.Name}: {(gone ? "closed" : "still running")}");
        if (gone) Tick();
        else lock (Sessions) if (s.State == GameRunState.Stopping) s.State = GameRunState.Running;
        Raise(gameId);
        return gone;
    }

    /// <summary>Every process whose exe sits in the game's folder or below it (its crash handler included, so nothing is left behind).</summary>
    static List<Process> Processes(string dir) => Under(dir, helpers: true);

    static void Raise(string id) => OnUi(() => Changed?.Invoke(id));

    static void EnsureTimer()
    {
        lock (Sessions) _timer ??= new Timer(_ => Tick(), null, TimeSpan.FromSeconds(1), TimeSpan.FromSeconds(1));
    }

    /// <summary>One look at every watched game: started, still running, or gone.</summary>
    static void Tick()
    {
        if (Interlocked.Exchange(ref _ticking, 1) == 1) return;
        try
        {
            List<Session> sessions;
            lock (Sessions) sessions = Sessions.Values.Where(s => s.State != GameRunState.Stopped).ToList();
            foreach (var s in sessions)
            {
                var running = RunningUnder(s.Dir, out int pid);
                var now = DateTime.UtcNow;
                if (running is not null && s.State is GameRunState.Starting or GameRunState.Running) WaitOnExit(s, pid);
                switch (s.State)
                {
                    case GameRunState.Starting when running is not null:
                        s.ProcessSeenAt ??= now;
                        bool windowOpen = AppInfo.AgentTest || HasOpenGameWindow(s.Dir);
                        if (windowOpen) s.WindowSeenAt ??= now;
                        else s.WindowSeenAt = null;
                        bool ready = windowOpen && (AppInfo.AgentTest || (now - s.WindowSeenAt!.Value) >= TimeSpan.FromMilliseconds(850));
                        bool fallback = (now - s.ProcessSeenAt.Value) >= TimeSpan.FromSeconds(30);
                        if (!ready && !fallback) break;

                        s.State = GameRunState.Running;
                        s.RunningSince = s.FirstRunning = now;
                        s.Process = running;
                        Log.Info($"Session: {s.Game.Name} is running ({running}, {(ready ? "window open" : "process timeout fallback")})");
                        // Last played for every store (Steam's own date comes late); the time stays Steam's to count.
                        OnUi(() =>
                        {
                            s.Settings.LastPlayed = DateTime.Now;
                            if (s.Game.Store != GameStore.Steam) PlaytimeLedger.Started(s.Game, DateTime.Now);
                            SettingsStore.Save();
                            PlaytimeChanged?.Invoke(s.Game.Id);
                        });
                        Raise(s.Game.Id);
                        break;

                    case GameRunState.Starting:
                        s.ProcessSeenAt = null;
                        s.WindowSeenAt = null;
                        // Launchers (Steam, Epic, GOG Galaxy) can take a while to start the game itself; past 5 minutes it did not start.
                        if (now - s.StartedAt > TimeSpan.FromMinutes(5)) End(s, "never started");
                        break;

                    case GameRunState.Running or GameRunState.Stopping:
                        // Two misses in a row (4 s): some games restart their exe once (launcher → game).
                        s.Misses = running is null ? s.Misses + 1 : 0;
                        if (s.Game.Store != GameStore.Steam && s.RunningSince is { } since)
                        {
                            s.PendingMinutes += (now - since).TotalMinutes;
                            s.RunningSince = now;
                            if (s.PendingMinutes >= 1 || s.Misses >= 2) SavePlaytime(s);
                        }
                        if (s.Misses >= 2) End(s, "closed");
                        break;
                }
            }
        }
        catch (Exception ex) { Log.Warn($"Game sessions: {ex.Message}"); }
        finally { Interlocked.Exchange(ref _ticking, 0); }
    }

    static void SavePlaytime(Session s)
    {
        long whole = (long)Math.Floor(s.PendingMinutes);
        if (whole <= 0 && s.Misses < 2) return;
        s.PendingMinutes -= whole;
        OnUi(() =>
        {
            s.Settings.PlayMinutes += Math.Max(0, whole);
            s.Settings.LastPlayed = DateTime.Now;
            SettingsStore.Save();
            // Hybrid Launcher's own record too, kept when the game is uninstalled, moved or added again.
            PlaytimeLedger.Add(s.Game, Math.Max(0, whole), DateTime.Now);
            PlaytimeChanged?.Invoke(s.Game.Id);
        });
    }

    static void End(Session s, string why)
    {
        s.State = GameRunState.Stopped;
        StopWaiting(s);
        if (s.Game.Store == GameStore.Steam && s.FirstRunning is not null) OnUi(() =>
        {
            s.Settings.LastPlayed = DateTime.Now;
            SettingsStore.Save();
            PlaytimeChanged?.Invoke(s.Game.Id);
        });
        // A launched game that closes and comes back within a minute restarted itself: still the same launch.
        if (s.Launched) lock (Sessions) Intent[s.Game.Id] = DateTime.UtcNow + RestartFor;
        Log.Info($"Session: {s.Game.Name} {why}");
        // The game Dashboard's list of sessions: from the moment it was seen running to now.
        if ((s.FirstRunning ?? s.RunningSince) is { } since)
        {
            var start = since.ToLocalTime();
            // Two missed checks (4 s) told it closed: they are not play time.
            double minutes = (DateTime.UtcNow - since).TotalMinutes - (s.Misses >= 2 ? 4 / 60.0 : 0);
            var game = s.Game;
            _ = Task.Run(() => SessionLog.Add(new PlaySession(game.Id, game.Name, start, minutes)));
        }
        OnUi(() => HdrRestoreFor(s.Game.Id));
        OnUi(() => BrightnessRestoreFor(s.Game.Id));
        Raise(s.Game.Id);
        OnUi(() => Ended?.Invoke(s.Game));
    }

    // ---------- Smart HDR ----------

    /// <summary>Whether any display of this PC can show HDR (null when Windows could not say).</summary>
    public static bool? HdrAvailable()
    {
        try { return Displays.Read().Any(d => d.HdrSupported); }
        catch { return null; }
    }

    /// <summary>Whether Windows HDR is on now on the display a game opens on (null when no display can show HDR).</summary>
    public static bool? HdrIsOn() => HdrDisplay()?.HdrOn;

    /// <summary>The display a game opens on: the main one when it can do HDR, else the first that can.</summary>
    static DisplayInfo? HdrDisplay()
    {
        try
        {
            var displays = Displays.Read();
            return displays.FirstOrDefault(d => d.Primary && d.HdrSupported) ?? displays.FirstOrDefault(d => d.HdrSupported);
        }
        catch (Exception ex)
        {
            Log.Warn($"Smart HDR displays: {ex.Message}");
            return null;
        }
    }

    static void HdrOn(Game game)
    {
        var d = HdrDisplay();
        if (d is null)
        {
            HdrProblem?.Invoke(L.T("Smart HDR: no display on this PC can show HDR."));
            return;
        }
        if (d.HdrOn) return; // Already on: it was the user's choice, so it stays on after the game too.
        try
        {
            DisplaySettings.SetHdr(d, true);
            var list = SettingsStore.Current.HdrRestore;
            list.RemoveAll(r => r.TargetId == d.TargetId && r.AdapterLow == d.AdapterLow && r.AdapterHigh == d.AdapterHigh);
            list.Add(new HdrRestore { GameId = game.Id, AdapterLow = d.AdapterLow, AdapterHigh = d.AdapterHigh, TargetId = d.TargetId });
            SettingsStore.Save();
            Log.Info($"Smart HDR: on for {game.Name} ({d.Name})");
        }
        catch (Exception ex)
        {
            Log.Warn($"Smart HDR on: {ex.Message}");
            HdrProblem?.Invoke(L.F("Smart HDR could not turn HDR on: {0}", ex.Message));
        }
    }

    /// <summary>Turns HDR back off on the displays Hybrid Launcher turned it on for this game, unless another running game still wants it.</summary>
    static void HdrRestoreFor(string gameId)
    {
        var list = SettingsStore.Current.HdrRestore;
        var mine = list.Where(r => r.GameId.Equals(gameId, StringComparison.OrdinalIgnoreCase)).ToList();
        if (mine.Count == 0) return;
        var others = Active().Where(id => !id.Equals(gameId, StringComparison.OrdinalIgnoreCase) && SettingsStore.Current.For(id).SmartHdr).ToList();
        foreach (var r in mine)
        {
            list.Remove(r);
            if (others.Count > 0)
            {
                // Handed over to the game still running: it turns HDR off when it closes.
                r.GameId = others[0];
                list.Add(r);
                continue;
            }
            Off(r);
        }
        SettingsStore.Save();
    }

    static void Off(HdrRestore r)
    {
        try
        {
            var d = Displays.Read().FirstOrDefault(x => x.TargetId == r.TargetId && x.AdapterLow == r.AdapterLow && x.AdapterHigh == r.AdapterHigh);
            if (d is { HdrOn: true })
            {
                DisplaySettings.SetHdr(d, false);
                Log.Info($"Smart HDR: off again ({d.Name})");
            }
        }
        catch (Exception ex) { Log.Warn($"Smart HDR off: {ex.Message}"); }
    }

    /// <summary>
    /// At start: HDR or SDR brightness that Hybrid Launcher changed for a game that is no longer running (Hybrid Launcher was closed
    /// or the PC slept meanwhile) goes back to its previous state.
    /// </summary>
    public static void RestoreLeftovers(Func<string, Game?> find)
    {
        _ui ??= SynchronizationContext.Current;
        var list = SettingsStore.Current.HdrRestore;
        if (list.Count > 0)
        {
            foreach (var r in list.ToList())
            {
                var game = find(r.GameId);
                var settings = game is null ? null : SettingsStore.Current.For(game.Id);
                var exe = game is null ? null : Detection.GameScanner.EffectiveExe(game, settings!);
                var dir = exe is null ? null : WatchDir(game!, Path.GetDirectoryName(exe)!);
                if (game is not null && dir is not null && RunningUnder(dir) is { } running)
                {
                    // Still running: watch it, and turn HDR off when it closes.
                    lock (Sessions)
                        Sessions[game.Id] = new Session { Game = game, Settings = settings!, Dir = dir, State = GameRunState.Running, StartedAt = DateTime.UtcNow, RunningSince = DateTime.UtcNow, FirstRunning = DateTime.UtcNow, Process = running };
                    EnsureTimer();
                    continue;
                }
                list.Remove(r);
                Off(r);
            }
            SettingsStore.Save();
        }

        var bList = SettingsStore.Current.BrightnessRestore;
        if (bList.Count > 0)
        {
            var toRestore = new List<BrightnessRestore>();
            foreach (var r in bList.ToList())
            {
                var game = find(r.GameId);
                var settings = game is null ? null : SettingsStore.Current.For(game.Id);
                var exe = game is null ? null : Detection.GameScanner.EffectiveExe(game, settings!);
                var dir = exe is null ? null : WatchDir(game!, Path.GetDirectoryName(exe)!);
                if (game is not null && dir is not null && RunningUnder(dir) is { } running)
                {
                    lock (Sessions)
                    {
                        if (!Sessions.ContainsKey(game.Id))
                            Sessions[game.Id] = new Session { Game = game, Settings = settings!, Dir = dir, State = GameRunState.Running, StartedAt = DateTime.UtcNow, RunningSince = DateTime.UtcNow, FirstRunning = DateTime.UtcNow, Process = running };
                    }
                    EnsureTimer();
                    continue;
                }
                bList.Remove(r);
                toRestore.Add(r);
            }
            SettingsStore.Save();
            if (toRestore.Count > 0) _ = Task.Run(() => { foreach (var r in toRestore) ApplyRestoreBrightness(r); });
        }
    }

    // ---------- Auto SDR Brightness (DDC/CI & WMI) ----------

    static readonly object BrightnessLock = new();

    /// <summary>Resolves global Auto SDR Brightness + per-game override. Always false when Smart HDR is enabled.</summary>
    static bool EffectiveAutoBrightness(GameSettings settings, out int targetPercent)
    {
        targetPercent = 100;
        if (settings.SmartHdr) return false;
        if (settings.AutoBrightnessOverride is true)
        {
            targetPercent = Math.Clamp(settings.GameBrightness, 0, 100);
            return true;
        }
        if (settings.AutoBrightnessOverride is false) return false;
        if (settings.AutoBrightness)
        {
            targetPercent = Math.Clamp(settings.GameBrightness, 0, 100);
            return true;
        }
        if (SettingsStore.Current.AutoBrightness)
        {
            targetPercent = Math.Clamp(SettingsStore.Current.GameBrightness, 0, 100);
            return true;
        }
        return false;
    }

    static DisplayInfo? PrimaryDisplay()
    {
        try
        {
            var displays = Displays.Read();
            return displays.FirstOrDefault(d => d.Primary) ?? displays.FirstOrDefault();
        }
        catch (Exception ex)
        {
            Log.Warn($"Auto brightness displays: {ex.Message}");
            return null;
        }
    }

    /// <summary>Sets primary display SDR brightness when a game starts (off UI thread; skipped if HDR is active).</summary>
    static void BrightnessOn(Game game, int targetPercent)
    {
        int target = Math.Clamp(targetPercent, 0, 100);
        string gameId = game.Id, gameName = game.Name;
        _ = Task.Run(() =>
        {
            lock (BrightnessLock)
            {
                var d = PrimaryDisplay();
                if (d is null) return;
                if (d.HdrOn)
                {
                    Log.Info($"Auto brightness: skipped for {gameName} ({d.Name} is in HDR)");
                    return;
                }
                int? current = DisplaySettings.Brightness(d);
                if (current is null)
                {
                    Log.Info($"Auto brightness: {d.Name} does not expose DDC/CI or panel brightness");
                    return;
                }
                if (current.Value == target) return;
                if (!DisplaySettings.SetBrightness(d, target))
                {
                    Log.Warn($"Auto brightness: could not set {d.Name} to {target}%");
                    return;
                }
                Log.Info($"Auto brightness: {d.Name} {current.Value}% -> {target}% for {gameName}");
                OnUi(() =>
                {
                    var list = SettingsStore.Current.BrightnessRestore;
                    var existing = list.FirstOrDefault(r => r.GdiName.Equals(d.GdiName, StringComparison.OrdinalIgnoreCase));
                    // Keep the original pre-game brightness if another game already overrode this display.
                    int original = existing?.PreviousPercent ?? current.Value;
                    list.RemoveAll(r => r.GdiName.Equals(d.GdiName, StringComparison.OrdinalIgnoreCase));
                    list.Add(new BrightnessRestore { GameId = gameId, GdiName = d.GdiName, Internal = d.Internal, PreviousPercent = original });
                    SettingsStore.Save();
                });
            }
        });
    }

    /// <summary>Restores the previous SDR brightness when the game closes, unless another running game wants its own level.</summary>
    static void BrightnessRestoreFor(string gameId)
    {
        var list = SettingsStore.Current.BrightnessRestore;
        var mine = list.Where(r => r.GameId.Equals(gameId, StringComparison.OrdinalIgnoreCase)).ToList();
        if (mine.Count == 0) return;
        var others = Active()
            .Where(id => !id.Equals(gameId, StringComparison.OrdinalIgnoreCase))
            .Select(id =>
            {
                var gs = SettingsStore.Current.For(id);
                bool on = EffectiveAutoBrightness(gs, out var pct);
                return (Id: id, On: on, Pct: pct);
            })
            .Where(x => x.On)
            .ToList();
        var toRestore = new List<BrightnessRestore>();
        int? handoffTarget = null;
        foreach (var r in mine)
        {
            list.Remove(r);
            if (others.Count > 0)
            {
                r.GameId = others[0].Id;
                list.Add(r);
                handoffTarget = others[0].Pct;
                continue;
            }
            toRestore.Add(r);
        }
        SettingsStore.Save();
        if (handoffTarget is { } nextPct)
        {
            var gdi = mine[0].GdiName;
            _ = Task.Run(() =>
            {
                lock (BrightnessLock)
                {
                    var d = Displays.Read().FirstOrDefault(x => x.GdiName.Equals(gdi, StringComparison.OrdinalIgnoreCase)) ?? PrimaryDisplay();
                    if (d is { HdrOn: false }) DisplaySettings.SetBrightness(d, nextPct);
                }
            });
        }
        else if (toRestore.Count > 0)
        {
            _ = Task.Run(() =>
            {
                lock (BrightnessLock)
                {
                    foreach (var r in toRestore) ApplyRestoreBrightness(r);
                }
            });
        }
    }

    static void ApplyRestoreBrightness(BrightnessRestore r)
    {
        try
        {
            var displays = Displays.Read();
            var d = displays.FirstOrDefault(x => x.GdiName.Equals(r.GdiName, StringComparison.OrdinalIgnoreCase))
                ?? displays.FirstOrDefault(x => x.Primary);
            if (d is null || d.HdrOn) return;
            if (DisplaySettings.SetBrightness(d, Math.Clamp(r.PreviousPercent, 0, 100)))
                Log.Info($"Auto brightness: restored {d.Name} to {r.PreviousPercent}%");
        }
        catch (Exception ex) { Log.Warn($"Auto brightness restore: {ex.Message}"); }
    }
}
