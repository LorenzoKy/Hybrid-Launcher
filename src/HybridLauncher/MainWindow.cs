using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Net;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// The app's window and what it does for the whole session (3.0: no XAML). The window itself is <see cref="Win32Host"/>, a plain
/// Win32 window holding the one WebView2 that draws every page (<see cref="WebHost"/>); this class keeps what the app does around
/// it: which page shows and the history behind Back and Forward, the notification area, stepping aside while a game is played,
/// the start (scan, watchers, background checks), the theme, and the notes at the foot of the window.
/// </summary>
public sealed partial class MainWindow
{
    string _filter = "";
    bool _closed;
    bool _quitting;
    bool _hidden;
    // The window went to the notification area by itself for a game (Settings → General): it comes back when the last game closes,
    // unless the user opened it meanwhile.
    bool _hiddenForGame;
    DateTime _hiddenForGameAt;
    Tray? _tray;
    DispatcherQueueTimer? _configTimer;
    long _lastConfigSyncTick;

    void ScheduleConfigSync(TimeSpan delay)
    {
        if (_closed || _configTimer is null || !HybridLauncher.Core.Cloud.ConfigSync.On) return;
        _configTimer.Stop();
        _configTimer.Interval = delay;
        _configTimer.Start();
    }

    /// <summary>The UI thread's queue.</summary>
    public DispatcherQueue DispatcherQueue { get; } = DispatcherQueue.Main;

    public MainWindow()
    {
        var st = AppState.Settings;
        Win32Host.Create(st.WindowWidth is > 400 and var ww ? ww : 0, st.WindowHeight is > 300 and var wh ? wh : 0);
        Win32Host.CloseRequested += OnCloseRequested;
        Win32Host.StateChanged += () =>
        {
            ShellFeed.Changed();
            MediaPolicy.SetWindowHidden(_hidden || Win32Host.Minimized);
        };
        // Maximized again only when the window is first shown: maximizing a window not shown yet shows it, which opened the
        // window at sign-in although Hybrid Launcher was set to start in the notification area.
        _maximizeOnShow = st.WindowMaximized;
        StartGamepad();
        StartHomeButton();
        // A game in front keeps the focus: a Hybrid Launcher window that takes it by itself gives it back (and the log says which).
        FocusGuard.Start();
        GameUpdater.Start(DispatcherQueue);
        EpicWeb.Start(DispatcherQueue);
        ApplyTheme(st.Theme);
        WatchWindowsColours();
        Http.GitHubLimitReached += OfferGitHubSignIn;
        HybridLauncher.Core.Media.ArtOverrides.Changed += OnArtChanged;
        // Stalls of the UI thread go to the log (Helpers.UiPerf), and its watchdog restarts a copy whose UI thread stopped.
        UiPerf.Attach(DispatcherQueue, () => _current.ToString());

        // The list sorts and filters like the library: an order or filter that needs play time, achievements or tags
        // is applied again once those are read (in the background, after the games are found).
        AppState.GamesChanged += () => _ = Library.LoadStatsAsync(DispatcherQueue);
        GameSessions.HdrProblem += message => ShowError(L.T("Smart HDR"), message);
        GameSessions.Changed += _ => UpdateTrayTip();
        GameSessions.Changed += HideWhilePlaying;
        GameSessions.Changed += id => { if (GameSessions.State(id) == GameRunState.Stopped) DispatcherQueue.TryEnqueue(TaskbarJumpList.Update); };
        if (st.CloseToTray) EnsureTray();
        WebHost.Start();
        // The start page shows while the launchers are read (Home.tsx), then the page of the last session.
        Navigate(new PageRoute("home"), history: false);
        _ = StartAsync();
        AchievementWatcher.Start(DispatcherQueue);
        UnlockExtras.Start();
    }

    // ---------- pages and history ----------

    /// <summary>A page of the app: its route in the web pages ("library", "game", "settings"...) and its argument (a game, a tab).</summary>
    public readonly record struct PageRoute(string Name, string? Arg = null)
    {
        public override string ToString() => Arg is null ? Name : $"{Name} {Arg}";
    }

    PageRoute _current = new("home");
    readonly List<PageRoute> _back = [];
    readonly List<PageRoute> _forward = [];

    /// <summary>The page on screen.</summary>
    internal PageRoute Current => _current;

    internal bool CanGoBackWeb => _back.Any(r => r.Name != "home");
    internal bool CanGoForwardWeb => _forward.Count > 0;
    internal string WebSearchFilter => _filter;
    internal bool WebPaneOpen => AppState.Settings.PaneOpen;
    internal bool IsWindowMaximized => Win32Host.Maximized;

    /// <summary>The game the web game page shows (null when another page shows).</summary>
    internal string? WebGameId => _current.Name == "game" ? _current.Arg : null;

    /// <summary>Shows a page; the one left goes on the Back history (unless <paramref name="history"/> is false).</summary>
    void Navigate(PageRoute route, bool history = true)
    {
        if (route == _current) { ShowRoute(route); return; }
        if (history && _current.Name != "home")
        {
            _back.Add(_current);
            if (_back.Count > 50) _back.RemoveAt(0);
            _forward.Clear();
        }
        _current = route;
        ShowRoute(route);
    }

    void ShowRoute(PageRoute route)
    {
        using var __perf = UiPerf.Scope("MainWindow.Show " + route.Name);
        switch (route.Name)
        {
            case "game":
                AppState.Settings.LastGameId = route.Arg;
                WebHost.Show("game", new System.Text.Json.Nodes.JsonObject { ["id"] = route.Arg });
                if (route.Arg is not null) GameFeed.Shown(route.Arg);
                break;
            case "settings":
                if (route.Arg is not null) AppState.Settings.SettingsTab = route.Arg;
                WebHost.Show("settings");
                if (route.Arg is not null) SettingsFeed.SelectTab(route.Arg);
                break;
            case "library":
                AppState.Settings.LastGameId = LibraryTag;
                WebHost.Show("library");
                break;
            default:
                WebHost.Show(route.Name);
                break;
        }
        ShellFeed.Changed();
    }

    /// <summary>The page before (the start page does not count).</summary>
    public void GoBack()
    {
        while (_back.Count > 0 && _back[^1].Name == "home") _back.RemoveAt(_back.Count - 1);
        if (_back.Count == 0) return;
        var to = _back[^1];
        _back.RemoveAt(_back.Count - 1);
        _forward.Add(_current);
        _current = SkipGone(to);
        ShowRoute(_current);
    }

    public void GoForward()
    {
        if (_forward.Count == 0) return;
        var to = _forward[^1];
        _forward.RemoveAt(_forward.Count - 1);
        _back.Add(_current);
        _current = SkipGone(to);
        ShowRoute(_current);
    }

    /// <summary>A game in the history that is gone since (uninstalled, removed) becomes the library.</summary>
    static PageRoute SkipGone(PageRoute r) =>
        r.Name == "game" && (r.Arg is null || AppState.FindAny(r.Arg) is null) ? new PageRoute("library") : r;

    const string LibraryTag = "library";

    internal void OpenLibrary() => Navigate(new PageRoute("library"));

    internal void OpenMods() => Navigate(new PageRoute("mods"));

    internal void OpenHardware() => Navigate(new PageRoute("hardware"));

    /// <summary>Opens the Downloads tab (from a game page's Download button while it downloads).</summary>
    public void OpenDownloads() => Navigate(new PageRoute("downloads"));

    /// <summary>Opens Settings on one of its tabs ("appearance", "features"...).</summary>
    public void OpenSettings(string tab)
    {
        AppState.Settings.SettingsTab = tab;
        if (_current.Name == "settings") { _current = new PageRoute("settings", tab); SettingsFeed.SelectTab(tab); return; }
        Navigate(new PageRoute("settings", tab));
    }

    /// <summary>The user's dashboard.</summary>
    public void OpenProfile() => Navigate(new PageRoute("profile"));

    internal void OpenProfileFromWeb()
    {
        OpenProfile();
        if (Profiles.Active is null) WebHost.Post("profile.create", null);
    }

    /// <summary>Opens a game page (from the library, the list, a pop-up...).</summary>
    public void OpenGame(string id)
    {
        if (AppState.FindAny(id) is null)
        {
            // A game owned on a launcher but not installed: its page opens through the launcher's library.
            if (OwnedLibrary.Find(id) is { } owned) { AppState.AddOwned(OwnedLibrary.AsGame(owned)); }
            else return;
        }
        if (WebGameId is { } shown && shown.Equals(id, StringComparison.OrdinalIgnoreCase)) return;
        Navigate(new PageRoute("game", id));
    }

    internal void OpenGameFromWeb(string id) => OpenGame(id);

    /// <summary>The page of the game on screen made again (a change of features, of the game's page settings).</summary>
    public void ReloadGame(string id)
    {
        GameFeed.ForgetArt(id);
        GameFeed.Changed();
    }

    /// <summary>Opens a game's page on one of its achievements (the Library's Latest achievements panel, a pop-up).</summary>
    public void OpenAchievement(string gameId, string key)
    {
        OpenGame(gameId);
        GameFeed.ShowAchievement(key);
    }

    /// <summary>A game's Properties, over the page on screen.</summary>
    public void ShowProperties(string id, string? page = null)
    {
        if (AppState.FindAny(id) is null) return;
        PropsFeed.Show(id, page ?? "general");
    }

    /// <summary>A game was uninstalled: its open page becomes its Download page when you own it on a linked launcher, else the library opens.</summary>
    public void GameRemoved(string id)
    {
        try
        {
            if (WebGameId is not { } open || !open.Equals(id, StringComparison.OrdinalIgnoreCase) || AppState.Find(id) is not null) return;
            if (OwnedLibrary.Find(id) is { } owned)
            {
                AppState.AddOwned(OwnedLibrary.AsGame(owned));
                ShowRoute(_current);
            }
            else { _current = new PageRoute("library"); ShowRoute(_current); }
        }
        catch (Exception ex) { Log.Warn($"Page after uninstall: {ex.Message}"); }
    }

    /// <summary>The library's lists changed (groups, order, filters): the side list and the Library follow.</summary>
    public void RefreshList() => ShellFeed.Changed();

    public void RefreshLibrary() => LibraryFeed.Changed();

    public void ApplyFold(string key)
    {
        LibraryFeed.Changed();
        ShellFeed.Changed();
    }

    /// <summary>The most not-installed games one block of the side list holds (2.1.2, issue 9).</summary>
    internal const int OwnedListMax = 50;

    internal void SetSearchFromWeb(string text)
    {
        var trimmed = text.Trim();
        if (_filter == trimmed) return;
        _filter = trimmed;
        LibraryFeed.SetFilter(_filter);
        ShellFeed.Changed();
    }

    internal void SetPaneOpenFromWeb(bool open)
    {
        AppState.Settings.PaneOpen = open;
        SettingsStore.Save();
        ShellFeed.Changed();
    }

    const double MinPane = 240, MaxPane = 480;

    internal void SetPaneWidthFromWeb(double width, bool save)
    {
        AppState.Settings.SidebarWidth = Math.Round(Math.Clamp(width, MinPane, MaxPane));
        if (save) SettingsStore.Save();
        ShellFeed.Changed();
    }

    /// <summary>The games listed around <paramref name="id"/> in the library's order, nearest first (warmed ahead).</summary>
    internal List<string> GamesNear(string id, int count)
    {
        var ids = Library.Apply(AppState.VisibleGames.Where(g => !g.NotInstalled), Library.ListFilter).Select(g => g.Id).ToList();
        int at = ids.FindIndex(t => t.Equals(id, StringComparison.OrdinalIgnoreCase));
        var near = new List<string>();
        for (int d = 1; near.Count < count && (at - d >= 0 || at + d < ids.Count); d++)
        {
            if (at + d < ids.Count) near.Add(ids[at + d]);
            if (near.Count < count && at - d >= 0) near.Add(ids[at - d]);
        }
        return near;
    }

    // ---------- window ----------

    internal void MinimizeWindow() => Win32Host.Minimize();
    internal void ToggleMaximizeWindow() => Win32Host.ToggleMaximize();
    /// <summary>The same path as Alt+F4 (so "close to the notification area" applies).</summary>
    internal void CloseWindowFromWeb() => Win32Host.Close();

    bool _maximizeOnShow;

    /// <summary>A normal start: the window opens (maximized when it was last time).</summary>
    public void ShowAtStart()
    {
        FocusGuard.Allow(4000);
        Win32Host.Show(maximized: _maximizeOnShow, activate: true);
        if (Native.GetForegroundWindow() != Win32Host.Hwnd) ToFront(Win32Host.Hwnd);
        _maximizeOnShow = false;
    }

    /// <summary>Started with Windows: only the icon in the notification area; the window opens from there.</summary>
    public void StartInTray()
    {
        EnsureTray();
        _hidden = true;
        SetPadTrayPaused(true);
        _configTimer?.Stop();
        MediaPolicy.SetWindowHidden(true);
    }

    /// <summary>The window closes (its X, Alt+F4, the taskbar): to the notification area, or the app quits.</summary>
    void OnCloseRequested()
    {
        if (_quitting || !AppState.Settings.CloseToTray)
        {
            if (CloudSync.IsSending && !_cloudWaitStarted)
            {
                QuitAfterCloudAsync().ContinueWith(t => Log.Warn($"Quit after cloud: {t.Exception?.GetBaseException().Message}"), TaskContinuationOptions.OnlyOnFaulted);
                return;
            }
            Closing();
            return;
        }
        HideToTray();
    }

    /// <summary>The window goes for good: everything is saved and the app ends.</summary>
    void Closing()
    {
        if (_closed) return;
        App.WatchShutdown();
        _closed = true;
        StopPad();
        _home?.Dispose();
        _home = null;
        try { _optiChecks?.Cancel(); _optiChecks?.Dispose(); } catch { }
        _optiChecks = null;
        try { _modChecks?.Cancel(); _modChecks?.Dispose(); } catch { }
        _modChecks = null;
        try { _ultraChecks?.Cancel(); _ultraChecks?.Dispose(); } catch { }
        _ultraChecks = null;
        Helpers.DualSensePad.Shutdown();
        Helpers.XboxHidPad.Shutdown();
        SaveWindowState();
        AchievementWatcher.Stop();
        AchievementPopup.CloseAll();
        EpicWeb.Shutdown();
        FocusGuard.Stop();
        SettingsStore.Save();
        SettingsStore.Flush();
        _tray?.Dispose();
        _tray = null;
        _configTimer?.Stop();
        WebHost.Shutdown();
        Win32Host.Destroy();
        if (!App.SelfTesting) HybridLauncher.Core.Cloud.ConfigSync.PushAtExit(TimeSpan.FromSeconds(2.5));
        App.ExitForSure();
    }

    void EnsureTray()
    {
        if (_tray is not null) return;
        try { _tray = new Tray(AppInfo.Name, ShowFromTray, Quit); }
        catch (Exception ex) { Log.Error("Tray icon", ex); }
        UpdateTrayTip();
    }

    /// <summary>Takes the icon out of the notification area from any thread (UiRecovery, before a stopped copy ends).</summary>
    internal void DropTrayIcon() => _tray?.RemoveIcon();

    void UpdateTrayTip()
    {
        if (_tray is null) return;
        var running = GameSessions.Active().Select(AppState.Find).Where(g => g is not null).Select(g => g!.Title).ToList();
        _tray.Update(running.Count == 0 ? AppInfo.Name : $"{AppInfo.Name} · " + L.F("playing {0}", string.Join(", ", running)));
    }

    bool _cloudWaitStarted;

    /// <summary>
    /// Quitting while saves are still on their way to the cloud: the window goes away at once and Hybrid Launcher closes when they
    /// are there, three minutes at most. Quitting again meanwhile closes it at once.
    /// </summary>
    async Task QuitAfterCloudAsync()
    {
        _cloudWaitStarted = true;
        Log.Info("Quit: waiting for the saves still going to the cloud");
        WebHost.StopMedia();
        Win32Host.Hide();
        _hidden = true;
        await CloudSync.WaitForSendingAsync(TimeSpan.FromMinutes(3));
        Quit();
    }

    void HideToTray()
    {
        SaveWindowState();
        SettingsStore.Save();
        EnsureTray();
        // A trailer must not keep playing in a window nobody sees.
        WebHost.StopMedia();
        Win32Host.Hide();
        _hidden = true;
        SetPadTrayPaused(true);
        _configTimer?.Stop();
        MediaPolicy.SetWindowHidden(true);
    }

    /// <summary>Brings the window back (tray icon, a second start of Hybrid Launcher).</summary>
    public void ShowFromTray() => ShowFromTray(activate: true);

    /// <param name="activate">False when the app brings the window back by itself: it shows behind what is in front (a game in
    /// full screen keeps the focus) instead of taking the focus.</param>
    public void ShowFromTray(bool activate)
    {
        _hiddenForGame = false;
        try
        {
            bool wasHidden = _hidden;
            _hidden = false;
            if (activate) FocusGuard.Allow(4000);
            Win32Host.Show(maximized: _maximizeOnShow, activate);
            if (activate && Native.GetForegroundWindow() != Win32Host.Hwnd) ToFront(Win32Host.Hwnd);
            _maximizeOnShow = false;
            // Started in the notification area after an update: the new version's welcome when the window first opens.
            if (wasHidden && activate) MaybeShowWhatsNew();
            SetPadTrayPaused(false);
            MediaPolicy.SetWindowHidden(Win32Host.Minimized);
            if (wasHidden && Environment.TickCount64 - _lastConfigSyncTick >= 120_000)
                ScheduleConfigSync(TimeSpan.FromSeconds(5));
        }
        catch (Exception ex) { Log.Warn($"Show window: {ex.Message}"); }
    }

    /// <summary>The window is hidden in the notification area.</summary>
    internal bool IsHidden => _hidden;

    /// <summary>
    /// Quits for real (tray menu): the window closes, the icon goes, the app ends. Run after the tray's menu has returned (not
    /// from inside its window procedure), and the process is made to end even when something still holds it.
    /// </summary>
    public void Quit()
    {
        if (CloudSync.IsSending && !_cloudWaitStarted) { _ = QuitAfterCloudAsync(); return; }
        _quitting = true;
        DispatcherQueue.TryEnqueue(() =>
        {
            try { Closing(); }
            catch (Exception ex) { Log.Warn($"Quit: {ex.Message}"); }
            App.ExitForSure();
        });
    }

    void SaveWindowState()
    {
        if (_hidden || !Win32Host.Exists || Win32Host.Fullscreen) return;
        AppState.Settings.WindowMaximized = Win32Host.Maximized;
        if (Win32Host.NormalSize is { } size)
        {
            AppState.Settings.WindowWidth = size.Width;
            AppState.Settings.WindowHeight = size.Height;
        }
    }

    // ---------- while a game is played ----------

    /// <summary>
    /// A game started from Hybrid Launcher is up (its process found, not just asked to start): the window steps aside to the
    /// notification area, so it takes nothing from the game. When every game has closed it opens again on the page it was on.
    /// </summary>
    void HideWhilePlaying(string id)
    {
        try
        {
            if (_closed || _quitting) return;
            if (GameSessions.State(id) == GameRunState.Running && GameSessions.WasLaunched(id))
            {
                // The window's real state, not only the flag: a window shown some other way while the flag said hidden was left
                // on screen over the game.
                if (Win32Host.Visible) _hidden = _hiddenForGame = false;
                if (!AppState.Settings.HideWhilePlaying || _hidden || _hiddenForGame) return;
                Log.Info($"Window to the notification area while {id} runs");
                HideToTray();
                Helpers.MediaPolicy.EnterGameEfficiency();
                _hiddenForGame = true;
                _hiddenForGameAt = DateTime.UtcNow;
            }
            else if (_hiddenForGame && GameSessions.Active().Count == 0)
            {
                // A game gone within seconds of starting has often only restarted itself (a launcher exe, Steam's wrapper,
                // anti-cheat): the window waits a little, so it does not flash back between the two.
                if (DateTime.UtcNow - _hiddenForGameAt < TimeSpan.FromSeconds(12))
                {
                    var at = _hiddenForGameAt;
                    Log.Info("The game closed soon after starting: window back in 8 s unless it starts again");
                    Later.Run(DispatcherQueue, TimeSpan.FromSeconds(8), () =>
                    {
                        if (_closed || _quitting) return;
                        if (!_hiddenForGame || at != _hiddenForGameAt) { Log.Info("Window back after the game: already brought back or hidden again"); return; }
                        if (GameSessions.Active() is { Count: > 0 } active) { Log.Info($"Window back after the game: still waiting, {string.Join(", ", active)} running"); return; }
                        BackFromGame("The game closed soon after starting and did not come back");
                    });
                    return;
                }
                BackFromGame("Every game closed");
            }
        }
        catch (Exception ex) { Log.Warn($"Hide while playing: {ex.Message}"); }
    }

    /// <summary>
    /// The window back from the notification area after the last game closed, in front unless another app is. Checked again a
    /// moment later and brought forward once more if something took the front meanwhile.
    /// </summary>
    void BackFromGame(string why)
    {
        bool activate = NothingElseInFront();
        Log.Info($"{why}: window back from the notification area{(activate ? ", in front" : ", behind the app in front")}");
        if (activate) FocusGuard.Allow(4000);
        ShowFromTray(activate);
        if (!activate) return;
        Later.Run(DispatcherQueue, TimeSpan.FromMilliseconds(1200), () =>
        {
            if (_closed || _quitting || _hidden || GameSessions.Active().Count > 0) return;
            if (Native.GetForegroundWindow() == Win32Host.Hwnd || !NothingElseInFront()) return;
            Log.Info("Window back after the game: not in front, brought forward again");
            FocusGuard.Allow(2500);
            ShowFromTray(activate: true);
        });
    }

    /// <summary>
    /// After a game closed: true when nothing the user is busy with is in front (no window, the desktop or taskbar, a game
    /// launcher, Hybrid Launcher itself), so the window comes back in front, as a console's home screen does.
    /// </summary>
    static bool NothingElseInFront()
    {
        try
        {
            var hwnd = Native.GetForegroundWindow();
            if (hwnd == 0) return true;
            _ = Native.GetWindowThreadProcessId(hwnd, out uint pid);
            if (pid == 0 || pid == Environment.ProcessId) return true;
            using var p = System.Diagnostics.Process.GetProcessById((int)pid);
            var name = p.ProcessName.ToLowerInvariant();
            return name is "explorer" or "steam" or "steamwebhelper" or "epicgameslauncher" or "galaxyclient" or "galaxyclient helper"
                or "ubisoftconnect" or "upc" or "eadesktop" or "launcher" or "xboxpcapp" or "gamebar" or "shellexperiencehost"
                or "omniconsole" or "anyfse" or "shellhost" or "onexconsole"
                or "searchhost" or "startmenuexperiencehost" or "lockapp" or "applicationframehost";
        }
        catch { return true; }
    }

    // ---------- start ----------

    async Task StartAsync()
    {
        // Downloads: a finished install shows up as an installed game; the pane's badge counts the running ones.
        Downloads.IsInstalled = id => AppState.Find(id) is { Installing: false };
        Downloads.Finished = () => _ = AppState.RescanAsync();
        Downloads.Installed += id => _ = ShortcutAfterInstallAsync(id);
        Downloads.Watch();
        await AppState.RescanAsync();
        // The page of the last session, now that the games are known.
        if (_current.Name == "home")
        {
            var last = AppState.Settings.LastGameId;
            _current = last is not null && last != LibraryTag && AppState.FindAny(last) is not null ? new PageRoute("game", last) : new PageRoute("library");
            ShowRoute(_current);
        }
        // The taskbar button's right-click list: the games played last, each started through Hybrid Launcher.
        TaskbarJumpList.Update();
        // Every game is watched, however it is started: the list is a snapshot made here on the UI thread after each scan, so
        // the watcher's thread never touches the settings.
        List<(Game, GameSettings)> watched = [];
        void Snapshot() => watched = AppState.Games.Select(g => (g, AppState.Settings.For(g.Id))).ToList();
        Snapshot();
        AppState.GamesChanged += Snapshot;
        GameSessions.WatchAll(() => watched);
        // Cloud saves: a game that closes sends its changed saves (Play brings newer ones down first, in AppState.LaunchAsync).
        CloudSync.Start();
        // "Hybrid Config and Stats": event-driven sync (never a periodic 15-min tray timer). Runs on visible startup,
        // return from tray (debounced), settings changes while visible (20 s debounce), game exit, and app exit.
        if (!App.SelfTesting)
        {
            _configTimer = DispatcherQueue.CreateTimer();
            _configTimer.IsRepeating = false;
            _configTimer.Tick += (_, _) =>
            {
                if (_closed) return;
                if (!HybridLauncher.Core.Cloud.ConfigSync.On || !HybridLauncher.Core.Net.NetworkState.IsOnline) return;
                _lastConfigSyncTick = Environment.TickCount64;
                _ = Task.Run(() => HybridLauncher.Core.Cloud.ConfigSync.PushAsync(CancellationToken.None));
            };
            SettingsStore.Saved += () =>
            {
                if (!_closed && !_hidden && HybridLauncher.Core.Cloud.ConfigSync.On)
                    DispatcherQueue.TryEnqueue(() => ScheduleConfigSync(TimeSpan.FromSeconds(20)));
            };
            GameSessions.Ended += _ =>
            {
                if (!_closed && HybridLauncher.Core.Cloud.ConfigSync.On)
                    DispatcherQueue.TryEnqueue(() => ScheduleConfigSync(TimeSpan.FromSeconds(5)));
            };
            if (!_hidden) ScheduleConfigSync(TimeSpan.FromSeconds(60));
        }
        MaybeStartTour();
        InitInbox();
        // The app's own updates: a quiet look at GitHub a few seconds after start; a newer version asks once, and the pill
        // in the title bar stays until it is installed.
        _ = AppUpdater.CheckAtStartAsync();
        // New versions of the OptiScaler builds the user follows (each turned on in a game's OptiScaler tab).
        OptiFollowChanged();
        // Per-game mod notifications (ReShade, RenoDX, Luma, DXVK / VKD3D-Proton).
        ModFollowChanged();
        // Ultra+: the installed mods with a newer build (a notification when the user asked for one).
        UltraChecksChanged();
        if (SteamAccount.SignedIn) _ = Task.Delay(TimeSpan.FromSeconds(8)).ContinueWith(_ => FriendsFeed.LoadQuietly(), TaskScheduler.Default);
        // Every game's page data fetched ahead of the click, in the background (Helpers.WarmUp).
        WarmUp.Start(DispatcherQueue);
        // The cache stays within its budget; in the background, once things have settled.
        _ = Task.Delay(TimeSpan.FromSeconds(20)).ContinueWith(_ => CacheJanitor.RunAsync(), TaskScheduler.Default);
        // HDR Hybrid Launcher turned on for a game that closed while Hybrid Launcher was not running goes back off.
        try { GameSessions.RestoreLeftovers(AppState.Find); }
        catch (Exception ex) { Log.Warn($"Smart HDR restore: {ex.Message}"); }
    }

    /// <summary>A desktop shortcut (HybridLauncher.exe --launch id): starts the game once the library is known, the window stays as it is.</summary>
    public async void LaunchFromShortcut(string id)
    {
        try
        {
            if (AppState.Find(id) is null) await AppState.Scanned;
            var game = AppState.Find(id);
            if (game is null)
            {
                ShowFromTray();
                ShowError(L.T("Game not found"), L.T("The shortcut points to a game Hybrid Launcher no longer finds. Make a new shortcut from the game's page."));
                return;
            }
            if (GameSessions.IsActive(game.Id)) return;
            if (game.Installing)
            {
                ShowFromTray();
                OpenGame(game.Id);
                return;
            }
            await AppState.LaunchAsync(game);
        }
        catch (Exception ex)
        {
            ShowFromTray();
            ShowError(L.T("The game did not start"), ex.Message, ex);
        }
    }

    /// <summary>
    /// A game the app downloaded is installed: a desktop shortcut for it (Settings → Storage → Desktop shortcut for downloaded
    /// games). The rescan that lists the game runs first; a shortcut already there is left alone.
    /// </summary>
    async Task ShortcutAfterInstallAsync(string id)
    {
        var job = Downloads.Find(id);
        bool makeDesktop = job is { Direct: true } ? job.CreateDesktopShortcut : AppState.Settings.ShortcutOnInstall;
        bool makeStartMenu = job is { Direct: true } && job.CreateStartMenuShortcut;
        if (!makeDesktop && !makeStartMenu) return;
        try
        {
            await AppState.RescanAsync();
            if (AppState.Find(id) is not { NotInstalled: false, Installing: false } game) return;
            var settings = AppState.Settings.For(game.Id);
            if (makeDesktop && !Shortcuts.Exists(game))
            {
                await Shortcuts.CreateDesktopAsync(game, settings);
                Log.Info($"Desktop shortcut made for {game.Name}");
            }
            if (makeStartMenu)
            {
                await Shortcuts.CreateStartMenuAsync(game, settings);
                Log.Info($"Start Menu shortcut made for {game.Name}");
            }
            if (makeDesktop) ShowSuccess(L.F("{0} is installed. Its shortcut is on the desktop.", game.Title));
        }
        catch (Exception ex) { Log.Warn($"Shortcut after install: {ex.Message}"); }
    }

    // ---------- theme ----------

    /// <summary>The palette (Settings → Appearance) applied: the pages take its colours, the window its background.</summary>
    public void ApplyTheme(string theme)
    {
        // Hybrid Launcher is dark only (0.20): one look to get right, as Steam's.
        Palettes.Apply(Palettes.Get(AppState.Settings.Palette));
        ShellFeed.Changed();
    }

    // Kept alive: UISettings only raises ColorValuesChanged while the object lives.
    Windows.UI.ViewManagement.UISettings? _uiSettings;
    DispatcherQueueTimer? _coloursTimer;

    /// <summary>
    /// The Windows theme follows Windows: when the accent changes there, the theme is read again and applied. Windows raises the
    /// event several times per change, on a worker thread: it is gathered into one apply on the UI thread 400 ms after the last.
    /// </summary>
    void WatchWindowsColours()
    {
        try
        {
            _uiSettings = new Windows.UI.ViewManagement.UISettings();
            _uiSettings.ColorValuesChanged += (_, _) => DispatcherQueue.TryEnqueue(() =>
            {
                if (_closed) return;
                if (_coloursTimer is null)
                {
                    _coloursTimer = DispatcherQueue.CreateTimer();
                    _coloursTimer.Interval = TimeSpan.FromMilliseconds(400);
                    _coloursTimer.IsRepeating = false;
                    _coloursTimer.Tick += (_, _) =>
                    {
                        if (_closed) return;
                        var before = Palettes.Get("Windows").Accent;
                        Palettes.ForgetWindowsColours();
                        if (Palettes.Get(AppState.Settings.Palette).Key != "Windows" || Palettes.Get("Windows").Accent == before) return;
                        Log.Info("Windows accent changed: Windows theme applied again");
                        ApplyTheme(AppState.Settings.Theme);
                    };
                }
                _coloursTimer.Stop();
                _coloursTimer.Start();
            });
        }
        catch (Exception ex) { Log.Warn($"Windows colours: {ex.Message}"); }
    }

    /// <summary>
    /// A game's own picture changed (Edit artwork, 2.1): the library drops its cover, the list redraws its icon, and the game's
    /// page shows the new banner or logo.
    /// </summary>
    void OnArtChanged(string id, HybridLauncher.Core.Media.ArtKind kind)
    {
        if (!DispatcherQueue.HasThreadAccess) { DispatcherQueue.TryEnqueue(() => OnArtChanged(id, kind)); return; }
        try
        {
            switch (kind)
            {
                case HybridLauncher.Core.Media.ArtKind.Cover:
                    LibraryFeed.ForgetCover(id);
                    ProfileFeed.Changed();
                    break;
                case HybridLauncher.Core.Media.ArtKind.Icon:
                    ShellFeed.ForgetIcon(id);
                    break;
                default:
                    GameFeed.ForgetArt(id);
                    LibraryFeed.ForgetCover(id);
                    ProfileFeed.Changed();
                    break;
            }
        }
        catch (Exception ex) { Log.Warn($"Artwork change of {id}: {ex.Message}"); }
    }

    // ---------- notes at the foot of the window ----------

    /// <summary>
    /// An error in red, with the likely cause on a line of its own (read from <paramref name="error"/> when there is one, else from
    /// the text) and a Troubleshooting link to the guide's section for it.
    /// </summary>
    public void ShowError(string title, string message, Exception? error = null)
    {
        ErrorShown?.Invoke(title, message);
        var cause = error is null ? Troubleshoot.Cause(message) : Troubleshoot.Cause(error);
        var text = cause is null || message.Contains(cause, StringComparison.Ordinal) ? message : message + "\n" + cause;
        Toast("error", title, text, TimeSpan.FromSeconds(cause is null ? 12 : 16), Troubleshoot.Link(title, message));
    }

    /// <summary>Every error shown (title, message): the Auto tab keeps the ones of a step as that step's reason (2.0.0-rc.10).</summary>
    public event Action<string, string>? ErrorShown;

    public void ShowInfo(string message) => Toast("info", "", message, TimeSpan.FromSeconds(5));
    public void ShowSuccess(string message) => Toast("success", "", message, TimeSpan.FromSeconds(5));

    bool _offeredGitHub;

    /// <summary>GitHub's limit ran out and no GitHub account is signed in: once per run, a note with a Sign in button.</summary>
    void OfferGitHubSignIn(DateTime until)
    {
        if (GitHubAuth.SignedIn || !GitHubAuth.CanSignIn || _offeredGitHub) return;
        _offeredGitHub = true;
        Toast("warning", L.T("GitHub limit reached"),
            L.F("GitHub allows 60 requests an hour without sign-in, so version lists can't load until {0:HH:mm}. Sign in to GitHub to lift the limit.", until.ToLocalTime()),
            TimeSpan.FromSeconds(30), action: (L.T("Sign in to GitHub"), "github.signIn"));
    }

    /// <summary>A note at the foot of the window (the web shell's toast); <paramref name="action"/> is a button that runs a bridge command.</summary>
    void Toast(string severity, string title, string message, TimeSpan duration, string? help = null, (string Label, string Command)? action = null) =>
        DispatcherQueue.TryEnqueue(() => ShellFeed.PushToast(severity, title, message, (int)duration.TotalMilliseconds, help, action?.Label, action?.Command));
}
