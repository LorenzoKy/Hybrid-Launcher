using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;

namespace HybridLauncher.Helpers;

/// <summary>
/// When Hybrid Launcher's videos (trailers, the looping clips of store descriptions) may play by themselves. A game launcher must not
/// take GPU time from the game it started, so nothing plays while a game runs or while the window is minimized or in the
/// notification area. A trailer the user paused keeps the other trailers paused until they play one again (kept in the
/// settings, so also after a restart); the looping clips of descriptions keep moving. With hardware acceleration off nothing plays by itself and the GPU effects are left out.
/// </summary>
public static class MediaPolicy
{
    static DispatcherQueue? _ui;
    static bool _windowHidden;
    static bool _background;
    static bool _windowActive = true;
    static bool _shellFront;

    /// <summary>Raised on the UI thread whenever <see cref="MayAutoplay"/> or <see cref="Effects"/> may have changed.</summary>
    public static event Action? Changed;

    /// <summary>The user paused a video: the others wait until they play one again.</summary>
    public static bool UserPaused => AppState.Settings.TrailersPaused;

    /// <summary>A game started from Hybrid Launcher (or seen running) is on: no video plays.</summary>
    public static bool GameRunning { get; private set; }

    /// <summary>
    /// Hardware acceleration (Settings → Graphics, on by default): blur, reflections and videos that start by themselves. It is also
    /// paused while a game runs (unless the user turned that off), so a launcher left open beside a game takes no GPU time from it,
    /// and it comes back by itself when the game closes.
    /// </summary>
    public static bool Effects => AppState.Settings.HardwareAcceleration && !(AppState.Settings.PauseEffectsInGame && GameRunning);

    /// <summary>Whether a video may start or go on by itself now.</summary>
    public static bool MayAutoplay => Effects && !UserPaused && !GameRunning && !_windowHidden;

    /// <summary>
    /// Whether the looping clips of a description (animated GIFs and their video versions) may play: like <see cref="MayAutoplay"/>
    /// but not held by the user pausing the trailer. They are pictures that move, not videos, and pausing a trailer leaves them on.
    /// </summary>
    public static bool MayLoop => Effects && !GameRunning && !_windowHidden && !InBackground;

    /// <summary>
    /// True while Xbox FSE mode is enabled and a shell surface holds the foreground over our visible window (no game running):
    /// treated as foreground so EcoQoS and background rest never throttle Big Picture audio while navigating.
    /// </summary>
    static bool IsShellFrontEffective() => !_windowHidden && !GameRunning && AppState.Settings.XboxFseMode && _shellFront;

    /// <summary>
    /// The window is on screen but another app is in front, and the background saver is on (Settings → Graphics): the moving clips
    /// and muted trailers pause and nothing polls, until it is in front again.
    /// </summary>
    public static bool InBackground => _background && !IsShellFrontEffective() && !_windowHidden && AppState.Settings.BackgroundSaver;

    /// <summary>Nobody is working with the window (hidden, minimized or behind another app): timers that refresh what it shows can rest.</summary>
    public static bool Quiet => _windowHidden || InBackground;

    /// <summary>The window is minimized or in the notification area: nothing on it needs refreshing.</summary>
    public static bool WindowHidden => _windowHidden;

    /// <summary>For the log: what holds the videos back.</summary>
    public static string Why => $"effects {Effects}, user paused {UserPaused}, game running {GameRunning}, window hidden {_windowHidden}, background {InBackground}";

    /// <summary>Whether a video may play at all now (the user pressing Play still wins over the user pause, not over a game).</summary>
    public static bool Suspended => GameRunning || _windowHidden;

    /// <summary>Follows the main window (minimized, hidden in the notification area, behind other apps) and the running games.</summary>
    public static void Attach(bool hidden)
    {
        _ui = DispatcherQueue.Main;
        _windowHidden = hidden;
        // Shown, hidden, minimized: MainWindow says so (SetWindowHidden) from the window's own state.
        Web.Win32Host.ActiveChanged += front =>
        {
            _windowActive = front;
            SetBackground(!front && !IsShellFrontEffective());
        };
        Downloads.Changed += () => Post(UpdateEfficiency);
        // 2.3.1: in front but nobody using the PC for a minute: the pages not touched go back to Windows once per idle stretch.
        _idleTimer = _ui.CreateTimer();
        var idleTimer = _idleTimer;
        idleTimer.Interval = TimeSpan.FromSeconds(20);
        double lastIdle = 0;
        bool trimmedThisStretch = false, releasedThisStretch = false;
        idleTimer.Tick += (_, _) =>
        {
            double idle = UserInput.IdleMs();
            if (idle < lastIdle) { trimmedThisStretch = releasedThisStretch = false; App.Window?.ResumeAfterIdle(); }
            lastIdle = idle;
            if (Downloads.ActiveCount > 0) return;
            if (idle > ReleaseAfter.TotalMilliseconds && !releasedThisStretch) { releasedThisStretch = trimmedThisStretch = true; App.Window?.ReleaseIdle(); Efficiency.TrimWorkingSet(); }
            else if (idle > 120000 && !trimmedThisStretch) { trimmedThisStretch = true; Efficiency.TrimWorkingSet(); }
        };
        if (!hidden) idleTimer.Start();
        GameSessions.Changed += _ => Post(() =>
        {
            bool running = GameSessions.Active().Count > 0;
            if (running == GameRunning) return;
            GameRunning = running;
            UpdateEfficiency();
            Raise();
        });
    }

    /// <summary>The user pressed pause (true) or play (false) on a video.</summary>
    public static void SetUserPaused(bool paused)
    {
        if (paused == UserPaused) return;
        // Kept in the settings (2.3): a pause holds after Hybrid Launcher is closed and started again.
        AppState.Settings.TrailersPaused = paused;
        SettingsStore.Save();
        Raise();
    }

    /// <summary>Settings changed hardware acceleration.</summary>
    public static void NotifyEffectsChanged()
    {
        UpdateEfficiency();
        Raise();
    }

    /// <summary>The window went to the notification area (true) or came back from it (false): said by the code that does it, since
    /// a window that was never shown (a start with Windows) raises no visibility event when it first opens.</summary>
    public static void SetWindowHidden(bool hidden) => SetHidden(hidden);

    /// <summary>
    /// A game window is open and Hybrid Launcher stepped to the tray: turn on Efficiency Mode immediately, then release WebView
    /// memory and trim the working set shortly after so the launcher takes almost nothing while playing.
    /// </summary>
    public static void EnterGameEfficiency() => Post(() =>
    {
        if (!_windowHidden)
        {
            _windowHidden = true;
            _idleTimer?.Stop();
            Log.Info("Media policy: game window ready, entering efficiency mode");
        }
        int token = ++_hiddenToken;
        UpdateEfficiency();
        Raise();
        if (_ui is not null)
        {
            Later.Run(_ui, TimeSpan.FromSeconds(2.5), () =>
            {
                if (_windowHidden && token == _hiddenToken && Downloads.ActiveCount == 0 && _awake == 0)
                {
                    App.Window?.ReleaseIdle();
                    Efficiency.TrimWorkingSet();
                }
            });
        }
    });

    /// <summary>Shell / FSE holds the foreground while our window stays visible: keep foreground audio/QoS policy active.</summary>
    public static void SetShellFront(bool shellFront) => Post(() =>
    {
        bool effective = shellFront && AppState.Settings.XboxFseMode;
        if (effective == _shellFront) return;
        _shellFront = effective;
        if (effective) SetBackground(false);
        else if (!_windowActive) SetBackground(true);
        UpdateEfficiency();
        Raise();
    });

    static int _hiddenToken;

    static void SetHidden(bool hidden)
    {
        if (hidden == _windowHidden) return;
        Log.Info($"Media policy: window {(hidden ? "hidden" : "shown")}");
        _windowHidden = hidden;
        if (hidden) _idleTimer?.Stop();
        else _idleTimer?.Start();
        int token = ++_hiddenToken;
        if (!hidden) Post(() => App.Window?.ResumeAfterIdle());
        UpdateEfficiency();
        Raise();
        // Hidden for a while (not a quick minimize and restore): give back the memory the window no longer needs.
        if (hidden && _ui is not null) Later.Run(_ui, TimeSpan.FromSeconds(20), () => { if (_windowHidden && token == _hiddenToken) Efficiency.TrimWorkingSet(); });
    }

    static int _bgToken;

    /// <summary>
    /// Another window took the focus (true) or this one is back in front (false). Losing the focus waits a moment before
    /// anything changes: opening and closing windows over this one quickly made efficiency mode, the memory target and the
    /// page's state flip on and off for every flicker, and the browser stalled for about a minute after it.
    /// </summary>
    static void SetBackground(bool background)
    {
        int token = ++_bgToken;
        if (background && _ui is not null)
        {
            Later.Run(_ui, TimeSpan.FromMilliseconds(1500), () =>
            {
                if (token == _bgToken && !IsShellFrontEffective()) ApplyBackground(true);
            });
            return;
        }
        ApplyBackground(background);
    }

    static void ApplyBackground(bool background)
    {
        if (background && IsShellFrontEffective()) return;
        if (background == _background) return;
        _background = background;
        if (!background) Post(() => App.Window?.ResumeAfterIdle());
        if (AppState.Settings.BackgroundSaver) Log.Info($"Media policy: {(background ? "in the background, resting" : "in front again")}");
        UpdateEfficiency();
        Raise();
        // 2.3.1: behind another window for a while: the pages nobody touches go back to Windows (Task Manager's Memory column).
        // 2.3.1: the working set after a minute behind, the pages and kept views only after ReleaseAfter (a minute in a browser
        // and back rebuilt the pages: the return was no longer instant).
        if (background && _ui is not null)
        {
            int stretch = ++_backgroundStretch;
            Later.Run(_ui, TimeSpan.FromSeconds(60), () => { if (_background && stretch == _backgroundStretch && Downloads.ActiveCount == 0) Efficiency.TrimWorkingSet(); });
            Later.Run(_ui, ReleaseAfter, () => { if (_background && !_windowHidden && stretch == _backgroundStretch) { App.Window?.ReleaseIdle(); if (Downloads.ActiveCount == 0) Efficiency.TrimWorkingSet(); } });
        }
    }

    /// <summary>How long nobody uses the window (behind other windows, or no input) before its pages and kept views are let go.
    /// HL_RELEASE_AFTER_S (seconds) shortens it for the self-test (HL_SELFTEST_REAL_IDLE needs 60 or less).</summary>
    static readonly TimeSpan ReleaseAfter = TimeSpan.FromSeconds(int.TryParse(Environment.GetEnvironmentVariable("HL_RELEASE_AFTER_S"), out var s) && s > 0 ? s : 300);
    static int _backgroundStretch;

    static DispatcherQueueTimer? _idleTimer; // held: a timer nobody holds can be collected
    static bool _efficient;
    static int _awake;

    /// <summary>
    /// An achievement pop-up is on screen: full speed and normal priority until it is gone. In efficiency mode, over a running
    /// game, its frame clock and window moves would stutter.
    /// </summary>
    public static void KeepAwake(bool on) => Post(() =>
    {
        _awake = Math.Max(0, _awake + (on ? 1 : -1));
        UpdateEfficiency();
    });

    /// <summary>
    /// Windows' efficiency mode (EcoQoS and a lower priority, as Task Manager's leaf shows) while nobody works with the window or a
    /// game runs; off while anything downloads, so a download keeps its speed, and off at once when the window comes in front.
    /// </summary>
    static void UpdateEfficiency()
    {
        bool want = (_windowHidden || InBackground || (GameRunning && _background)) && Downloads.ActiveCount == 0 && _awake == 0;
        if (want == _efficient) return;
        _efficient = want;
        Efficiency.Set(want);
    }

    static void Post(Action a)
    {
        if (_ui is null || _ui.HasThreadAccess) a();
        else _ui.TryEnqueue(() => a());
    }

    static void Raise() => Post(() =>
    {
        try { Changed?.Invoke(); }
        catch (Exception ex) { Log.Warn($"Media policy: {ex.Message}"); }
    });
}
