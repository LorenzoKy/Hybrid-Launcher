using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;
using Windows.UI;

namespace HybridLauncher;

/// <summary>One unlock to announce. <see cref="Store"/> picks the look when the look is "Match the game's store".</summary>
/// <param name="Completion">The game's platinum: its own achievement for unlocking all the others, shown in the platinum tier.</param>
/// <param name="GameId">The library game it belongs to, and <paramref name="AchievementKey"/> the achievement: the controller's
/// Home button pressed while it shows (or just after) opens that achievement in the game's Achievements tab.</param>
/// <param name="Progress">A progress pop-up ("5 / 10") instead of an unlock: the achievement moved on but is still locked.</param>
public sealed record Toast(string Name, string Description, string? IconUrl, string? Game, double? Percent = null, GameStore? Store = null, int? Points = null, string? Look = null, bool Completion = false, string? GameId = null, string? AchievementKey = null, string? Progress = null);

/// <summary>
/// The unlock toast: a small borderless window in a corner of the screen the game runs on, always on top, shown without taking
/// focus (so a game keeps it). One at a time; the rest wait in a queue.
///
/// 3.0: the toast is drawn by a web page (popup.tsx) in a see-through window of its own (<see cref="OverlayHost"/>), with the same
/// looks, sizes, motions and timings as the XAML toast it replaces, measured from the originals: the window never moves while the
/// toast is on screen, it covers the whole slide and the toast moves inside it on the page's frame clock (the display's own).
///
/// Looks (Settings → Achievements → Look): Hybrid, PlayStation, PlayStation 4 (white or black), Xbox, Steam, GOG, Epic, Minimal, or the game's own store.
/// The PlayStation looks take their background from Settings → Achievements → PlayStation background (the console's own by default).
/// Corner (or the original's own, "Native"), size, colours (Hybrid and Minimal), opacity, duration, sound and rarity line come from Settings → Achievements.
/// </summary>
public static class AchievementPopup
{
    static readonly Queue<Toast> Waiting = new();
    /// <summary>The toast on screen (null when none).</summary>
    static Shown? _current;

    /// <summary>Every look, for the self-test and Settings' samples.</summary>
    public static readonly string[] Looks = ["Hybrid", "PlayStation", "PlayStation4", "PlayStation4Black", "Xbox", "Steam", "Gog", "Epic", "Minimal"];

    public static void Show(string name, string description, string? iconUrl, string? game, double? percent = null, GameStore? store = null) =>
        Show(new Toast(name, description, iconUrl, game, percent, store));

    public static void Show(Toast toast)
    {
        // Out of Windows' efficiency mode from the unlock on, not only once the window is up: fetching the picture, building the
        // window and its first frames ran at EcoQoS on the slow cores while a game played (the late, halting start).
        MediaPolicy.KeepAwake(true);
        _ = Task.Delay(TimeSpan.FromSeconds(12)).ContinueWith(_ => MediaPolicy.KeepAwake(false), TaskScheduler.Default);
        int generation = _generation;
        _preparing = PrepareThenShow(_preparing, toast, generation);
    }

    /// <summary>Bumped when what is waiting is thrown away (a sample replacing it, all closed): pop-ups still being prepared are dropped.</summary>
    static int _generation;
    static Task _preparing = Task.CompletedTask;

    /// <summary>
    /// The picture is fetched (or taken from <see cref="Prefetch"/>) before the pop-up opens, in the order the unlocks came, so it
    /// is there from the first frame. It never waits long: without the picture in a moment it shows without it.
    /// </summary>
    static async Task PrepareThenShow(Task previous, Toast toast, int generation)
    {
        try { await previous; } catch { }
        if (generation != _generation) return;
        try
        {
            if (toast.IconUrl is { } url && !ReadyIcons.ContainsKey(url) && await DataUrlAsync(url) is { } picture)
            {
                if (ReadyIcons.Count > 24) ReadyIcons.Clear();
                ReadyIcons[url] = picture;
            }
            // The browser of the pop-up is started meanwhile (a first unlock of the session).
            await OverlayHost.Get().StartAsync();
        }
        catch (Exception ex) { Log.Warn($"Pop-up picture: {ex.Message}"); }
        if (generation != _generation) return;
        Waiting.Enqueue(toast);
        if (_current is null) ShowNext();
    }

    /// <summary>Pictures ready for the pop-ups (data URLs), by URL.</summary>
    static readonly Dictionary<string, string> ReadyIcons = [];
    /// <summary>Picture files fetched this session, by URL (<see cref="Prefetch"/>).</summary>
    static readonly Dictionary<string, byte[]> IconBytes = [];
    static readonly SemaphoreSlim Fetching = new(4);

    /// <summary>Fetches pictures ahead (a game's locked achievements when it starts), so its unlocks show their picture at once.</summary>
    public static void Prefetch(IEnumerable<string?> urls)
    {
        var list = urls.OfType<string>().Distinct().Take(400).ToList();
        if (list.Count == 0) return;
        _ = Task.Run(async () =>
        {
            foreach (var url in list)
            {
                await Fetching.WaitAsync();
                _ = Task.Run(async () =>
                {
                    try { using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(15)); await FetchAsync(url, cts.Token); }
                    catch { }
                    finally { Fetching.Release(); }
                });
            }
        });
    }

    static async Task<byte[]?> FetchAsync(string url, CancellationToken ct)
    {
        lock (IconBytes) if (IconBytes.TryGetValue(url, out var known)) return known;
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri)) return null;
        byte[]? data = null;
        if (uri.IsFile)
        {
            data = await File.ReadAllBytesAsync(uri.LocalPath, ct);
        }
        else if (uri.Scheme is "http" or "https")
        {
            if (HybridLauncher.Core.Media.MediaCache.TryCachedPath(url, "ach") is { } diskPath)
                data = await File.ReadAllBytesAsync(diskPath, ct);
            else if (await HybridLauncher.Core.Media.MediaCache.GetOrFetchAsync(url, "ach", ct) is { } fetchedPath)
                data = await File.ReadAllBytesAsync(fetchedPath, ct);
        }
        if (data is not { Length: > 0 }) return null;
        lock (IconBytes)
        {
            if (IconBytes.Count > 600) IconBytes.Clear();
            IconBytes[url] = data;
        }
        return data;
    }

    /// <summary>The picture as a data URL, or null when it is not there within a moment (the pop-up then shows without it).</summary>
    static async Task<string?> DataUrlAsync(string url)
    {
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(1.2));
        byte[]? data;
        try { data = await FetchAsync(url, cts.Token); }
        catch (Exception ex) { Log.Warn($"Pop-up picture {url}: {ex.Message}"); return null; }
        if (data is null) return null;
        string mime = data.Length > 3 && data[0] == 0x89 && data[1] == 0x50 ? "image/png"
            : data.Length > 2 && data[0] == 0xFF && data[1] == 0xD8 ? "image/jpeg"
            : data.Length > 3 && data[0] == 0x47 && data[1] == 0x49 ? "image/gif"
            : data.Length > 11 && data[8] == 0x57 && data[9] == 0x45 ? "image/webp"
            : "image/png";
        return $"data:{mime};base64,{Convert.ToBase64String(data)}";
    }

    /// <summary>The ready picture for <paramref name="url"/>, or the address itself when it is on the web (it then loads late).</summary>
    static string? Picture(string? url)
    {
        if (url is null) return null;
        if (ReadyIcons.TryGetValue(url, out var ready)) return ready;
        return Uri.TryCreate(url, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https" ? url : null;
    }

    static string SampleIcon => new Uri(Path.Combine(AppContext.BaseDirectory, "Assets", "AchievementSample.png")).AbsoluteUri;

    static Toast Sample => new("Perfect Blend", L.T("Saw what an unlock looks like. This one is only a test."), SampleIcon, "Game: The game", 12.4, null, 50);

    /// <summary>
    /// A sample with the current settings; replaces one that is showing, so changes can be compared quickly. The one replaced
    /// leaves with a quick fade of its own while the new one comes in, instead of vanishing from one frame to the next.
    /// </summary>
    public static void ShowTest(string? look = null) => ShowReplacing(Sample with { Look = look });

    /// <summary>The card looks' first line: an unlock, or the game's platinum.</summary>
    static string Headline(Toast t) => t.Progress is { } p ? L.F("ACHIEVEMENT PROGRESS {0}", p) : L.T(t.Completion ? "PLATINUM UNLOCKED" : "ACHIEVEMENT UNLOCKED");

    /// <summary>A pop-up is about to open (the unlock screenshot is taken around it). Raised on the UI thread.</summary>
    public static event Action<Toast>? Opening;

    /// <summary>
    /// A sample platinum (Settings with no game picked, self-test): a game's achievement for unlocking all the others, with the
    /// app's platinum emblem for its picture since there is no game to take one from.
    /// </summary>
    public static void ShowTestPlatinum(string? look = null) =>
        ShowReplacing(new Toast(L.T("Tireless"), L.T("Unlock every other achievement. This one is only a test."), null, "Game: The game", 4.1, null, 180, look, Completion: true));

    /// <summary>Shows <paramref name="toast"/> now, in place of what is on screen or waiting (samples and previews).</summary>
    public static void ShowReplacing(Toast toast)
    {
        Waiting.Clear();
        _generation++;
        _preparing = Task.CompletedTask;
        if (_current is { } shown)
        {
            _current = null;
            // The one replaced leaves in its own window while the new one comes in another.
            if (shown.Started) { shown.Leave(160); Leaving.Add(shown); }
            else Finish(shown, next: false);
        }
        Show(toast);
    }

    /// <summary>Toasts that were replaced and are fading out on their own.</summary>
    static readonly List<Shown> Leaving = [];

    public static void CloseAll()
    {
        Waiting.Clear();
        SoundPlayed.Clear();
        _holdTimer?.Stop();
        _generation++;
        _preparing = Task.CompletedTask;
        if (_current is { } shown) Finish(shown, next: false);
        foreach (var r in Leaving.ToArray()) Finish(r, next: false);
        Leaving.Clear();
        if (_placing is { } placing) { placing.Host.Close(); _placing = null; }
        _current = null;
        OverlayPool.CloseAll();
    }

    // ---------- placing it by hand ----------

    static Shown? _placing;
    static Action<double, double>? _placed;

    /// <summary>Self-test: a picture of the toast on screen, drawn by its page.</summary>
    internal static Task<bool> CaptureAsync(Stream stream) => _current?.Host.CaptureAsync(stream) ?? Task.FromResult(false);

    /// <summary>Self-test: the toast on screen has been uncovered (its first frames drawn) and is not cloaked.</summary>
    internal static bool OnScreen => _current is { Started: true } c && !c.Host.Cloaked;

    /// <summary>The window of the pop-up on screen, or null (self-test pictures and checks).</summary>
    internal static nint? CurrentHandle => _current?.Host.Hwnd is { } h && h != 0 ? h : null;

    /// <summary>Self-test: the pop-up on screen sits in <paramref name="look"/>'s corner (with "Native", where the original shows it).</summary>
    internal static void CheckNativeSpot(string look)
    {
        if (CurrentHandle is not { } hwnd || !GetWindowRect(hwnd, out var r)) throw new InvalidOperationException("no pop-up on screen");
        var o = AppState.Settings.Popup;
        string corner = CornerOf(o, look);
        var a = TargetDisplay(o).Work;
        double cx = (r.Left + r.Right) / 2.0 - a.Left, cy = (r.Top + r.Bottom) / 2.0 - a.Top;
        int width = a.Right - a.Left, height = a.Bottom - a.Top;
        string h = cx < width * 0.3 ? "Left" : cx > width * 0.7 ? "Right" : "Center";
        string v = cy < height / 2.0 ? "Top" : "Bottom";
        if (v + h != corner) throw new InvalidOperationException($"{look} is at {v}{h}, expected {corner}");
    }

    /// <summary>
    /// A sample to drag to the exact spot (Settings → Achievements → Position → Exactly where I put it); every time it is let go
    /// the spot is saved and <paramref name="placed"/> hears it (0..1 across and down the screen). Its Done button closes it.
    /// </summary>
    public static void Place(Action<double, double> placed)
    {
        _placed = placed;
        if (_placing is not null) { MovePlacement(); return; }
        _ = OpenAsync(Sample with { Description = L.T("Drag me to where unlocks should appear, then press Done."), Percent = null }, placing: true);
    }

    /// <summary>The sliders moved: the sample follows them.</summary>
    public static void MovePlacement()
    {
        if (_placing is not { } p || p.W <= 0) return;
        var o = AppState.Settings.Popup;
        var look = ResolveLook(o, null, null);
        var display = TargetDisplay(o);
        var (x, y) = Spot(o, CornerOf(o, look), display.Work, p.W, p.H, Margins(look, display.Scale));
        p.Host.Place(x, y, p.W, p.H);
    }

    /// <summary>Where the pop-up goes on <paramref name="area"/>: a corner with the look's margins, or the exact spot.</summary>
    static (int X, int Y) Spot(PopupSettings o, string corner, Rect area, int w, int h, (int X, int Y) margin)
    {
        int aw = area.Right - area.Left, ah = area.Bottom - area.Top;
        if (corner == "Custom")
            return (area.Left + (int)Math.Round(Math.Clamp(o.X, 0, 1) * Math.Max(0, aw - w)),
                    area.Top + (int)Math.Round(Math.Clamp(o.Y, 0, 1) * Math.Max(0, ah - h)));
        bool top = corner.StartsWith("Top", StringComparison.Ordinal);
        int x = corner.EndsWith("Center", StringComparison.Ordinal) ? area.Left + (aw - w) / 2
              : corner.EndsWith("Left", StringComparison.Ordinal) ? area.Left + margin.X
              : area.Left + aw - w - margin.X;
        return (x, top ? area.Top + margin.Y : area.Top + ah - h - margin.Y);
    }

    /// <summary>
    /// The corner to use: the one chosen, or for "Native" where the original shows it: PS5 top right, PS4 top left, Xbox bottom
    /// centre, Steam bottom right, GOG Galaxy and Epic top centre, Hybrid Launcher and Minimal bottom right.
    /// </summary>
    static string CornerOf(PopupSettings o, string look) => o.Corner != "Native" ? o.Corner : look switch
    {
        "PlayStation" => "TopRight",
        _ when IsPs4(look) => "TopLeft",
        "Xbox" => "BottomCenter",
        "Gog" or "Epic" => "TopCenter",
        _ => "BottomRight",
    };

    /// <summary>
    /// DIPs per pixel of the PlayStation templates (1080p frames). Those fill a TV seen from the couch: kept at the template's share
    /// of the screen they were twice the size of the other looks on a desk monitor (a 873 px plate on 1440p). The PS5
    /// plate at 0.85 is 557 DIPs wide (at 0.68 it read as too small next to the original), the PS4 bar at 0.68 is 492;
    /// everything in them keeps the original's proportions.
    /// </summary>
    static double PsUnit(string look) => look == "PlayStation" ? 0.85 : 0.68;

    /// <summary>The PS4 look, white or black ("PlayStation4Black", the console's dark notification theme).</summary>
    static bool IsPs4(string look) => look is "PlayStation4" or "PlayStation4Black";

    /// <summary>
    /// The distance from the screen edges, in pixels: the After Effects projects' own (PS5 80.125 from the side and 59.5 from the top,
    /// the PS4 bar flush with the side, 126 from the top, in template pixels at <see cref="PsUnit"/>), 20 DIPs for the other looks.
    /// </summary>
    static (int X, int Y) Margins(string look, double scale)
    {
        int Px(double templatePx) => (int)Math.Round(templatePx * PsUnit(look) * scale);
        return look switch
        {
            "PlayStation" => (Px(80.125), Px(59.5)),
            _ when IsPs4(look) => (0, Px(126)),
            _ => ((int)(20 * scale), (int)(20 * scale)),
        };
    }

    /// <summary>The last unlock shown that belongs to a library game, and when it left the screen (null while it is on screen).</summary>
    static Toast? _lastShown;
    static DateTime? _lastLeft;

    /// <summary>
    /// The unlock the Home button should open, as a console's trophy notice does: the one on screen, or the last one if it left
    /// less than <c>10 s</c> ago. Taken once: the pop-up on screen goes away and a second press is a plain Home press again.
    /// </summary>
    public static Toast? TakeRecent()
    {
        if (_lastShown is not { GameId: not null } t) return null;
        if (_lastLeft is { } left && DateTime.Now - left > TimeSpan.FromSeconds(10)) return null;
        _lastShown = null;
        _current?.Dismiss();
        return t;
    }

    /// <summary>
    /// 2.3-rc.6: a game in exclusive full screen (Direct3D's own mode, old games such as Shadow of Mordor) drops out of it as soon
    /// as any always-on-top window is drawn over it, even one that never takes the focus: it minimized or went to the desktop when
    /// an unlock showed. While Windows says such a game is in front the pop-up waits (its sound plays at once) and shows when the
    /// game leaves that mode (closed, alt-tabbed, minimized). Borderless and windowed games still get it on top as before.
    /// </summary>
    internal static bool? SelfTestExclusive = null;
    static DispatcherQueueTimer? _holdTimer;
    static readonly HashSet<Toast> SoundPlayed = new(ReferenceEqualityComparer.Instance);
    internal static int HeldCount => _holdTimer?.IsRunning == true ? Waiting.Count : 0;

    static bool ExclusiveFullScreen()
    {
        if (SelfTestExclusive is { } forced) return forced;
        try
        {
            if (SHQueryUserNotificationState(out int state) == 0 && state == 3) return true; // QUNS_RUNNING_D3D_FULL_SCREEN
            // A game learnt to drop out under a pop-up (Windows does not always report its mode), while it is the window in front.
            return ForegroundExe() is { } exe && AppState.Settings.Popup.HeldOver.Contains(exe, StringComparer.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    /// <summary>The exe file name of the window in front when it is another app's, else null.</summary>
    static string? ForegroundExe() => ExeOf(GetForegroundWindow());

    static string? ExeOf(nint hwnd)
    {
        if (hwnd == 0) return null;
        _ = GetWindowThreadProcessId(hwnd, out uint pid);
        if (pid == 0 || pid == (uint)Environment.ProcessId) return null;
        try { using var p = System.Diagnostics.Process.GetProcessById((int)pid); return p.ProcessName + ".exe"; }
        catch { return null; }
    }

    /// <summary>
    /// After a pop-up opens over a full-screen game: when that game is minimized or the desktop / Hybrid Launcher is in front a
    /// moment later, the pop-up knocked it out of full screen (the "took the focus" seen with Shadow of Mordor). The pop-up goes,
    /// the game is put back, and the game is remembered so its next pop-ups wait (<see cref="PopupSettings.HeldOver"/>).
    /// </summary>
    static void WatchGameAfterOpen(Shown shown, nint game)
    {
        if (game == 0 || !FocusGuard.FullScreen(game) || ExeOf(game) is not { } exe) return;
        _ = Task.Delay(1500).ContinueWith(_ => DispatcherQueue.Main.TryEnqueue(() =>
        {
            var fg = GetForegroundWindow();
            bool knocked = IsIconic(game) || (fg != game && (ExeOf(fg) is null || ClassOf(fg) is "Progman" or "WorkerW" or "Shell_TrayWnd"));
            if (!knocked) return;
            var held = AppState.Settings.Popup.HeldOver;
            if (!held.Contains(exe, StringComparer.OrdinalIgnoreCase)) { held.Add(exe); SettingsStore.Save(); }
            Log.Warn($"Pop-up knocked {exe} out of full screen: closed, game put back, its pop-ups now wait");
            Finish(shown);
            if (IsIconic(game)) ShowWindow(game, 9 /* SW_RESTORE */);
            SetForegroundWindow(game);
        }), TaskScheduler.Default);
    }

    static string ClassOf(nint hwnd)
    {
        var sb = new System.Text.StringBuilder(128);
        _ = GetClassName(hwnd, sb, sb.Capacity);
        return sb.ToString();
    }

    /// <summary>True when the next pop-up must wait for the game to leave exclusive full screen (checked again every second).</summary>
    static bool HoldForExclusiveGame()
    {
        if (Waiting.Count == 0 || !ExclusiveFullScreen()) { _holdTimer?.Stop(); return false; }
        foreach (var item in Waiting)
            if (SoundPlayed.Add(item))
            {
                Log.Info($"Pop-up held: a game is in exclusive full screen ({item.Name})");
                try { PlaySound(AppState.Settings.Popup, Tier(item).Name); } catch (Exception ex) { Log.Warn($"Pop-up sound: {ex.Message}"); }
            }
        if (_holdTimer is null)
        {
            _holdTimer = DispatcherQueue.Main.CreateTimer();
            _holdTimer.Interval = TimeSpan.FromSeconds(1);
            _holdTimer.Tick += (_, _) => { if (_current is null) ShowNext(); };
        }
        _holdTimer.Start();
        return true;
    }

    static void ShowNext()
    {
        if (HoldForExclusiveGame()) return;
        if (!Waiting.TryDequeue(out var item)) return;
        try { Opening?.Invoke(item); } catch (Exception ex) { Log.Warn($"Pop-up opening: {ex.Message}"); }
        bool quiet = SoundPlayed.Remove(item);
        if (quiet) Log.Info($"Pop-up shown after the game left exclusive full screen ({item.Name})");
        _ = OpenAsync(item, placing: false, quiet);
    }

    // ---------- looks ----------

    /// <summary>The look to draw: the one chosen, or for "Auto" the one of the game's store.</summary>
    static string ResolveLook(PopupSettings o, GameStore? store, string? toastLook)
    {
        var look = toastLook ?? o.Look;
        if (look == "Auto")
            return store switch { GameStore.Steam => "Steam", GameStore.Epic => "Epic", GameStore.Gog => "Gog", GameStore.Xbox => "Xbox", _ => "Hybrid" };
        return look is "Hybrid" or "PlayStation" or "PlayStation4" or "PlayStation4Black" or "Xbox" or "Steam" or "Gog" or "Epic" or "Minimal" ? look : "Hybrid";
    }

    /// <summary>Width in DIPs and where the toast slides in from (a unit vector towards the near screen edge; scaled by the look).</summary>
    /// <param name="OutSlide">How far back towards the edge it moves while leaving (0 = it only fades where it is, 1 = all the way back).</param>
    sealed record Motion(double Width, double MinHeight, double Dx, double Dy, int InMs, int OutMs, double OutSlide = 0.45, Timeline? Script = null);

    /// <summary>
    /// A motion taken from the original frame by frame (PlayStation): its own ease in and out, its own fades, and sizes in pixels of
    /// a 1080p screen. <paramref name="Inside"/>: the bar slides inside a window that stays put (the PS4 bar enters from beyond the
    /// screen edge, which a moving window would show on the next screen).
    /// </summary>
    sealed record Timeline(double[] In, double[] Out, int FadeInMs, int FadeOutDelayMs, int FadeOutMs, bool Inside, NameFade? Name = null, Pulse? Ring = null);

    /// <summary>The PS4 name line fading out <paramref name="BeforeMs"/> before the bar starts to leave, over <paramref name="Ms"/>, on <paramref name="Ease"/>.</summary>
    sealed record NameFade(int BeforeMs, int Ms, double[] Ease);

    /// <summary>The PS4 ring: opacity up to <paramref name="Peak"/> and back on straight lines, one round in <paramref name="PeriodMs"/>.</summary>
    sealed record Pulse(double Peak, int PeriodMs);

    // The two timelines are read from the After Effects projects (docs/ui-calibration.md, "PlayStation pop-ups"); the eases are the
    // keyframes' speed and influence turned into cubic-beziers.
    // PS5 (PS5 AC.aep, "achievement"): 39 px in from the side over 400 ms on (0.3333, 0, 0, 1), fading in on a straight line over
    // the first 200 ms; held; out 42 px over 367 ms on (0.1667, 0, 0, 1), fading on a straight line over 233 ms from 67 ms in.
    static readonly Timeline Ps5Script = new([0.3333, 0, 0, 1], [0.1667, 0, 0, 1], 200, 67, 233, false);
    // PS4 (ps4au.aep, "com1"): the opaque bar slides in from 761 px beyond its place in 542 ms, braking hard; 542 ms out to 733 px
    // beyond it, speeding up, no fade. The name fades out from 3.0 s to 3.54 s (1.45 s before the exit starts), the blue ring pulses.
    static readonly Timeline Ps4Script = new([0.0285, 0.2562, 0.1436, 0.9957], [0.9999, 0.0051, 0.9815, 0.8333], 0, 0, 0, true,
        new NameFade(1450, 542, [0.3333, 0, 0.6667, 1]), new Pulse(0.62, 4000));
    const double Ps5W = 654.75, Ps5H = 114, Ps4W = 723.63, Ps4H = 128, Ps4Pad = 56;

    static Motion MotionOf(string look, bool left, bool top, bool center)
    {
        var m = BaseMotion(look, left, top);
        // Centred: a sideways slide would cross the middle of the screen, so it comes from the near top or bottom edge instead.
        return center && m.Dx != 0 ? m with { Dx = 0, Dy = top ? -Math.Abs(m.Dx) : Math.Abs(m.Dx) } : m;
    }

    /// <summary>
    /// How each original moves. PS5: comes in from the side of its corner and goes back the same way. PS4: slides in from off the
    /// screen edge, then only fades where it is. Xbox: the picture pops in a little above the edge, the pill unrolls, then folds back
    /// and fades. Steam: rises from the bottom edge and sinks back. Epic and GOG: drop in from the top edge and fade.
    /// </summary>
    static Motion BaseMotion(string look, bool left, bool top) => look switch
    {
        // In 1080p pixels (Script): the PS5 plate, the PS4 bar with room for its shadow.
        "PlayStation" => new(Ps5W, Ps5H, left ? -39 : 39, 0, 400, 367, 42.0 / 39, Ps5Script),
        _ when IsPs4(look) => new(Ps4W + Ps4Pad, Ps4H + Ps4Pad, left ? -761 : 761, 0, 542, 542, 733.0 / 761, Ps4Script),
        "Xbox" => new(390, 80, 0, top ? -26 : 26, 1000, 520, 0.3),
        "Minimal" => new(330, 52, left ? -36 : 36, 0, 360, 260),
        "Epic" => new(400, 88, 0, top ? -40 : 40, 380, 280, 0.3),
        "Gog" => new(440, 96, 0, top ? -44 : 44, 420, 300, 0.3),
        "Steam" => new(440, 96, 0, top ? -70 : 70, 420, 320, 1),
        _ => new(440, 96, left ? -52 : 52, 0, 460, 320),
    };

    /// <summary>Platinum with a diamond's blue: an icy blue white (the card accent, the tier line).</summary>
    internal static readonly Color PlatinumColour = Color.FromArgb(255, 0xC6, 0xE4, 0xFF);

    /// <summary>
    /// The trophy tier: platinum only for the game's own platinum (its achievement for unlocking all the others); otherwise by
    /// rarity, the rarer the higher: bronze for 30% of players or more (or no percentage), silver from 10%, gold under 10%.
    /// </summary>
    static (string Name, Color Colour) Tier(Toast item) => item.Completion ? ("Platinum", PlatinumColour) : item.Percent switch
    {
        null => ("Bronze", Color.FromArgb(255, 0xCD, 0x7F, 0x4A)),
        >= 30 => ("Bronze", Color.FromArgb(255, 0xCD, 0x7F, 0x4A)),
        >= 10 => ("Silver", Color.FromArgb(255, 0xC6, 0xCB, 0xD4)),
        _ => ("Gold", Color.FromArgb(255, 0xFF, 0xD3, 0x4D)),
    };

    static string Hex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";

    /// <summary>What the page draws: the look, the toast, its colours, sizes and motion (popup.tsx draws it as the XAML toast was built).</summary>
    static JsonObject Spec(Toast item, string look, double size, double unit, PopupSettings o, bool left, Motion m, bool placing, double hold, int extraX, int extraY, double scale, bool inside)
    {
        o.LookColours.TryGetValue(look, out var colours);
        var accent = AccentColor(o);
        var (tier, tierColour) = Tier(item);
        var progressWord = item.Progress is { } progress ? progress : null;
        var foot = new List<string>();
        if (item.Game is { Length: > 0 } game) foot.Add(game);
        if (o.ShowRarity && item.Percent is { } pct) foot.Add(L.F("{0:0.#}% of players", pct) + (pct < 10 ? "  ·  " + L.T("rare") : ""));
        return new JsonObject
        {
            ["look"] = look,
            ["placing"] = placing,
            ["size"] = size,
            ["unit"] = unit,
            ["scale"] = scale,
            ["textScale"] = WebHost.TextScaleValue(),
            ["left"] = left,
            ["opacity"] = Math.Clamp(o.Opacity, 0.6, 1),
            ["accent"] = Hex(accent),
            ["platinum"] = Hex(PlatinumColour),
            ["background"] = TryParseHex(colours?.Background, out var bg) ? Hex(bg) : null,
            ["ink"] = TryParseHex(colours?.Text, out var tx) ? Hex(tx) : null,
            ["tier"] = tier,
            ["tierColour"] = Hex(tierColour),
            ["toast"] = new JsonObject
            {
                ["name"] = item.Name,
                ["description"] = item.Description,
                ["game"] = item.Game,
                ["percent"] = item.Percent,
                ["points"] = item.Points,
                ["completion"] = item.Completion,
                ["progress"] = progressWord,
                ["icon"] = Picture(item.IconUrl),
            },
            ["words"] = new JsonObject
            {
                ["headline"] = Headline(item),
                ["psSub"] = item.Progress is { } p1
                    ? L.AchF("Progress: {0}", HybridLauncher.Core.Achievements.AchievementLanguage.Culture, p1)
                    : L.AchT("Trophy earned!", HybridLauncher.Core.Achievements.AchievementLanguage.Culture),
                ["xbox"] = (item.Points is { } g ? g + "G  ·  " : "") + (item.Progress is { } p2 ? L.F("Achievement progress {0}", p2) : L.T(item.Completion ? "Platinum unlocked" : "Achievement unlocked")),
                ["minimal"] = item.Game is { Length: > 0 } mg ? mg : L.T("Achievement unlocked"),
                ["foot"] = string.Join("  ·  ", foot),
                ["done"] = L.T("Done"),
            },
            ["motion"] = new JsonObject
            {
                ["width"] = m.Width,
                ["minHeight"] = m.MinHeight,
                ["dx"] = m.Dx * unit,
                ["dy"] = m.Dy * unit,
                ["in"] = m.InMs,
                ["out"] = m.OutMs,
                ["outSlide"] = m.OutSlide,
                ["hold"] = hold * 1000,
                ["inside"] = inside,
                ["offsetX"] = m.Dx < 0 ? extraX / scale : 0,
                ["offsetY"] = m.Dy < 0 ? extraY / scale : 0,
                ["script"] = m.Script is { } s ? new JsonObject
                {
                    ["in"] = new JsonArray(s.In.Select(v => (JsonNode)v).ToArray()),
                    ["out"] = new JsonArray(s.Out.Select(v => (JsonNode)v).ToArray()),
                    ["fadeIn"] = s.FadeInMs,
                    ["fadeOutDelay"] = s.FadeOutDelayMs,
                    ["fadeOut"] = s.FadeOutMs,
                    ["slider"] = s.Inside,
                    ["nameFade"] = s.Name is { } nf ? new JsonObject
                    {
                        ["before"] = nf.BeforeMs,
                        ["ms"] = nf.Ms,
                        ["ease"] = new JsonArray(nf.Ease.Select(v => (JsonNode)v).ToArray()),
                    } : null,
                    ["pulse"] = s.Ring is { } ring ? new JsonObject { ["peak"] = ring.Peak, ["period"] = ring.PeriodMs } : null,
                } : null,
            },
        };
    }

    // ---------- window ----------

    /// <summary>A toast in its window, from its first frame to the end of its exit.</summary>
    sealed class Shown(OverlayHost host, Toast toast, bool placing)
    {
        public readonly OverlayHost Host = host;
        public readonly Toast Toast = toast;
        public readonly bool Placing = placing;
        public bool Started, Ended;
        public int W, H;
        /// <summary>Unhooks the toast from its window's events (the window serves the next toast).</summary>
        public Action? Detach;
        public void Dismiss() { if (Started && !Ended) Host.Post("dismiss", null); }
        public void Leave(int ms) => Host.Post("leave", new JsonObject { ["ms"] = ms });
    }

    static async Task OpenAsync(Toast item, bool placing, bool quiet = false)
    {
        var o = AppState.Settings.Popup;
        double size = o.Size == "Large" ? 1.3 : 1.0;
        string look = ResolveLook(o, item.Store, item.Look);
        double seconds = Math.Clamp(o.Seconds, 2, 15);
        string corner = CornerOf(o, look);
        bool left = corner == "Custom" ? o.X < 0.5 : corner.EndsWith("Left", StringComparison.Ordinal);
        bool top = corner == "Custom" ? o.Y < 0.5 : corner.StartsWith("Top", StringComparison.Ordinal);
        bool center = corner != "Custom" && corner.EndsWith("Center", StringComparison.Ordinal);
        var motion = MotionOf(look, left, top, center);
        var display = TargetDisplay(o);
        // The PlayStation looks are measured in pixels of their 1080p templates.
        double unit = motion.Script is null ? size : size * PsUnit(look);
        double scale = display.Scale;

        OverlayHost? host = null;
        try
        {
            host = placing ? OverlayPool.Placing() : OverlayPool.Acquire();
            await host.StartAsync();
        }
        catch (Exception ex)
        {
            Log.Warn($"Achievement pop-up failed: {ex.Message}");
            if (host is not null) OverlayPool.Drop(host);
            if (!placing) { _current = null; ShowNext(); }
            return;
        }
        host.Busy();
        var shown = new Shown(host, item, placing);
        if (placing) _placing = shown;
        else
        {
            _current = shown;
            if (item.GameId is not null) { _lastShown = item; _lastLeft = null; }
            FocusGuard.Note($"an achievement pop-up opening ({look})");
        }
        var game = GetForegroundWindow();

        // The window never moves while the toast is on screen: it covers the whole slide and the toast moves inside it, on the
        // page's frame clock. The PS4 bar already slides inside its own padded root.
        bool inside = !placing && motion.Script is not { Inside: true } && (motion.Dx != 0 || motion.Dy != 0);
        double reach = Math.Max(1, motion.OutSlide);
        int extraX = inside ? (int)Math.Ceiling(Math.Abs(motion.Dx) * unit * reach * scale) : 0;
        int extraY = inside ? (int)Math.Ceiling(Math.Abs(motion.Dy) * unit * reach * scale) : 0;
        var margins = Margins(look, scale);
        var area = display.Work;

        host.SetScale(scale);
        host.Placing = placing;
        void OnMessage(string name, JsonObject data)
        {
            try
            {
                switch (name)
                {
                    case "size":
                    {
                        // The toast laid out at its look's width; the height follows the text (a long name wraps instead of being cut).
                        // As the XAML toast: the window is the look's width (the cards and Minimal take exactly that width).
                        int w = (int)Math.Round(motion.Width * unit * scale);
                        int h = (int)Math.Ceiling(Math.Max(motion.MinHeight * unit, WebBridge.Num(data, "h")) * scale);
                        shown.W = w;
                        shown.H = h;
                        var (x, y) = Spot(o, corner, area, w, h, margins);
                        if (placing) host.Place(x, y, w, h);
                        else host.Place(motion.Dx < 0 ? x - extraX : x, motion.Dy < 0 ? y - extraY : y, w + extraX, h + extraY);
                        if (!placing && !quiet) PlaySound(o, Tier(item).Name);
                        host.Post("go", null);
                        break;
                    }
                    case "drawn":
                        // Uncovered in one DWM frame, once its first frames are drawn: never a frame of an empty or half-drawn window.
                        shown.Started = true;
                        host.Cloak(false);
                        if (!placing) WatchGameAfterOpen(shown, game);
                        break;
                    case "done":
                        Finish(shown);
                        break;
                    case "done-button":
                        _placing = null;
                        host.Message -= OnMessage;
                        host.Close();
                        break;
                }
            }
            catch (Exception ex) { Log.Warn($"Pop-up: {ex.Message}"); }
        }
        host.Message += OnMessage;
        void OnClick() { if (ReferenceEquals(_current, shown)) shown.Dismiss(); }
        host.Clicked += OnClick;
        void OnDrop(int px, int py)
        {
            if (!placing) return;
            var a = TargetDisplay(AppState.Settings.Popup).Work;
            int aw = a.Right - a.Left, ah = a.Bottom - a.Top;
            double fx = aw > shown.W ? (px - a.Left) / (double)(aw - shown.W) : 0;
            double fy = ah > shown.H ? (py - a.Top) / (double)(ah - shown.H) : 0;
            var s = AppState.Settings.Popup;
            s.Corner = "Custom";
            s.X = Math.Clamp(fx, 0, 1);
            s.Y = Math.Clamp(fy, 0, 1);
            SettingsStore.Save();
            _placed?.Invoke(s.X, s.Y);
        }
        host.Dropped += OnDrop;
        shown.Detach = () => { host.Message -= OnMessage; host.Clicked -= OnClick; host.Dropped -= OnDrop; };

        host.Post("show", Spec(item, look, size, unit, o, left, motion, placing, seconds, extraX, extraY, scale, inside));
        if (placing) return;
        // The last guard: whatever happened to the page's clock, it is gone shortly after its time.
        _ = Task.Delay(TimeSpan.FromSeconds(seconds + 3 + 2)).ContinueWith(_ => DispatcherQueue.Main.TryEnqueue(() => Finish(shown)), TaskScheduler.Default);
    }

    static void Finish(Shown shown, bool next = true)
    {
        if (shown.Ended) return;
        shown.Ended = true;
        shown.Detach?.Invoke();
        foreach (var l in Leaving.ToArray()) if (ReferenceEquals(l, shown)) Leaving.Remove(l);
        FocusGuard.Note("an achievement pop-up closing");
        // Gone from the screen in this DWM frame; the window rests for the next toast.
        shown.Host.Post("clear", null);
        OverlayPool.Release(shown.Host);
        if (ReferenceEquals(_current, shown))
        {
            _current = null;
            if (_lastShown is not null) _lastLeft ??= DateTime.Now;
        }
        if (next && _current is null) ShowNext();
    }

    /// <summary>The pop-up windows: one in use per toast on screen (two while one replaces the other), kept a while for the next.</summary>
    static class OverlayPool
    {
        static readonly List<OverlayHost> Free = [];
        static readonly List<OverlayHost> Used = [];
        static OverlayHost? _placingHost;

        public static OverlayHost Acquire()
        {
            var host = Free.FirstOrDefault(h => h.Exists) ?? (Used.Count == 0 ? OverlayHost.Get() : new OverlayHost());
            Free.Remove(host);
            Used.Add(host);
            return host;
        }

        public static OverlayHost Placing() => _placingHost = new OverlayHost();

        public static void Release(OverlayHost host)
        {
            host.Rest();
            Used.Remove(host);
            if (!Free.Contains(host)) Free.Add(host);
        }

        public static void Drop(OverlayHost host)
        {
            Used.Remove(host);
            Free.Remove(host);
            host.Close();
        }

        public static void CloseAll()
        {
            foreach (var h in Free.Concat(Used).ToList()) h.Close();
            Free.Clear();
            Used.Clear();
            _placingHost?.Close();
            _placingHost = null;
        }
    }

    /// <summary>A screen: its working area (pixels) and its scale.</summary>
    readonly record struct Display(Rect Work, double Scale);

    /// <summary>The display of the window in front (the game), or the main display.</summary>
    static Display TargetDisplay(PopupSettings o)
    {
        IntPtr monitor = IntPtr.Zero;
        try
        {
            if (o.Screen == "Game" && GetForegroundWindow() is var fg && fg != 0) monitor = MonitorFromWindow(fg, 1 /* PRIMARY */);
        }
        catch (Exception ex) { Log.Warn($"Pop-up display: {ex.Message}"); }
        if (monitor == IntPtr.Zero) monitor = MonitorFromPoint(new Point(0, 0), 1 /* PRIMARY */);
        var mi = new MonitorInfo { Size = Marshal.SizeOf<MonitorInfo>() };
        GetMonitorInfo(monitor, ref mi);
        double scale = GetDpiForMonitor(monitor, 0, out uint dpi, out _) == 0 && dpi > 0 ? dpi / 96.0 : 1;
        return new Display(mi.Work, scale);
    }

    // ---------- sound ----------

    /// <summary>
    /// The pop-up's sound: with "File", your .wav for the achievement's rarity tier (bronze, silver, gold, platinum), else your .wav
    /// for every achievement; otherwise (or when the file is gone) the Windows notification sound. No sounds ship with the app.
    /// </summary>
    static readonly bool MutedForTests = Environment.GetEnvironmentVariable("HL_MUTE_SOUNDS") == "1"
        && !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HL_DATA"));

    /// <param name="tier">Bronze, Silver, Gold or Platinum; <see cref="EveryTier"/> for the sound of every achievement (the
    /// fallback file alone, never a tier's).</param>
    static void PlaySound(PopupSettings o, string tier)
    {
        try
        {
            LastSound = null;
            if (o.Sound == "None") return;
            string? file = o.Sound != "File" ? null
                : tier == EveryTier ? (o.SoundFile is { Length: > 0 } all && File.Exists(all) ? all : null)
                : SoundFor(o, tier);
            file ??= WindowsNotificationSound();
            LastSound = file ?? "Notification.Default";
            // 2.3-rc.6: volume 0 is silence (the Windows sound by name used to play at the system's volume), and test runs on a
            // scratch data folder never play a sound (HL_MUTE_SOUNDS=1, set by the test scripts): what would play is still noted.
            if (o.Volume <= 0 || MutedForTests) return;
            if (file is not null) PlayAt(file, Math.Clamp(o.Volume, 0, 1));
            else _ = PlaySoundW("Notification.Default", 0, 0x00010000 /* ALIAS */ | 0x0001 /* ASYNC */ | 0x0002 /* NODEFAULT */);
        }
        catch (Exception ex) { Log.Warn($"Pop-up sound: {ex.Message}"); }
    }

    /// <summary>What the last pop-up sound played: a file, "Notification.Default" (the system sound by name), or null (none) (self-test).</summary>
    internal static string? LastSound { get; set; }

    /// <summary>Your .wav for <paramref name="tier"/> (or for every achievement) when it is still there, else null.</summary>
    public static string? SoundFor(PopupSettings o, string tier) =>
        o.TierSounds.GetValueOrDefault(tier) is { Length: > 0 } t && File.Exists(t) ? t
        : o.SoundFile is { Length: > 0 } f && File.Exists(f) ? f : null;

    /// <summary>Settings → Achievements → Sounds: the sound an achievement of <paramref name="tier"/> plays, at the chosen volume.</summary>
    public static void PlaySample(string tier = "Gold") => PlaySound(AppState.Settings.Popup, tier);

    /// <summary>Not a tier: the "Every achievement" sound in Settings → Sounds (it used to play gold's file when gold had one).</summary>
    public const string EveryTier = "Every";

    /// <summary>The file of Windows' notification sound (the current sound scheme), so it can be played at the chosen volume.</summary>
    static string? WindowsNotificationSound()
    {
        try
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(@"AppEvents\Schemes\Apps\.Default\Notification.Default\.Current");
            if (key?.GetValue(null) is string { Length: > 0 } v)
            {
                var path = Environment.ExpandEnvironmentVariables(v);
                if (!Path.IsPathRooted(path)) path = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Windows), "Media", path);
                if (File.Exists(path)) return path;
            }
        }
        catch (Exception ex) { Log.Warn($"Pop-up sound scheme: {ex.Message}"); }
        return null;
    }

    /// <summary>The sound playing now, pinned while Windows reads it.</summary>
    static GCHandle _playing;

    /// <summary>
    /// Plays a .wav at <paramref name="volume"/>: 16-bit PCM (the app's own sounds, Windows' sounds, most .wav files) is scaled in
    /// memory and played from there; anything else plays as it is.
    /// </summary>
    static void PlayAt(string file, double volume)
    {
        const uint Async = 0x0001, NoDefault = 0x0002, Memory = 0x0004, FileName = 0x00020000;
        if (volume <= 0) { LastSound = null; return; }
        var wav = File.ReadAllBytes(file);
        if (volume < 0.999 && Pcm16Data(wav) is var (start, length) && length > 0)
        {
            for (int i = start; i + 1 < start + length; i += 2)
            {
                int sample = (short)(wav[i] | wav[i + 1] << 8);
                sample = (int)Math.Round(sample * volume);
                wav[i] = (byte)sample;
                wav[i + 1] = (byte)(sample >> 8);
            }
        }
        else if (volume < 0.999)
        {
            _ = PlaySoundW(file, 0, FileName | Async | NoDefault);
            return;
        }
        var handle = GCHandle.Alloc(wav, GCHandleType.Pinned);
        _ = PlaySoundPtr(handle.AddrOfPinnedObject(), 0, Memory | Async | NoDefault);
        // The sound before it has stopped (a new one replaces it): its buffer can go.
        if (_playing.IsAllocated) _playing.Free();
        _playing = handle;
    }

    /// <summary>The .wav is 16-bit PCM, so the volume scales it in memory (self-test).</summary>
    internal static bool ScalesVolume(string file) => Pcm16Data(File.ReadAllBytes(file)) is { Length: > 0 };

    /// <summary>Where the samples of a 16-bit PCM .wav are (offset and length in bytes), or null for any other format.</summary>
    static (int Start, int Length)? Pcm16Data(byte[] wav)
    {
        if (wav.Length < 44 || BitConverter.ToUInt32(wav, 0) != 0x46464952 /* RIFF */ || BitConverter.ToUInt32(wav, 8) != 0x45564157 /* WAVE */) return null;
        bool pcm16 = false;
        for (int at = 12; at + 8 <= wav.Length;)
        {
            uint id = BitConverter.ToUInt32(wav, at);
            int size = BitConverter.ToInt32(wav, at + 4);
            if (size < 0) return null;
            int body = at + 8;
            if (id == 0x20746D66 /* "fmt " */ && body + 16 <= wav.Length)
            {
                ushort format = BitConverter.ToUInt16(wav, body), bits = BitConverter.ToUInt16(wav, body + 14);
                pcm16 = bits == 16 && (format == 1 || format == 0xFFFE && body + 40 <= wav.Length && wav[body + 24] == 1);
            }
            else if (id == 0x61746164 /* "data" */)
                return pcm16 ? (body, Math.Min(size, wav.Length - body)) : null;
            at = body + size + (size & 1);
        }
        return null;
    }

    // ---------- settings ----------

    /// <summary>Settings from before 1.4: the PlayStation looks' own background list becomes the shared background.</summary>
    public static void MoveOldSettings()
    {
        var o = AppState.Settings.Popup;
        if (o.PsBackground == "Original" && o.Background.Length == 0) return;
        var a = AccentColor(o);
        o.MovePsBackground($"#{a.R:X2}{a.G:X2}{a.B:X2}");
        // 1.4: one background per look instead of one shared by some of them.
        o.MoveSharedBackground();
        SettingsStore.Save();
    }

    /// <summary>The pop-up's colour: the colour theme's accent (or the Windows one), gold, Steam blue, or the user's own.</summary>
    static Color AccentColor(PopupSettings o)
    {
        switch (o.Style)
        {
            case "Gold": return Color.FromArgb(255, 0xF2, 0xC2, 0x3A);
            case "Steam": return Color.FromArgb(255, 0x66, 0xC0, 0xF4);
            case "Custom" when TryParseHex(o.CustomColor, out var c): return c;
        }
        if (Palettes.Get(AppState.Settings.Palette).Accent is { } accent) return accent;
        try { return new Windows.UI.ViewManagement.UISettings().GetColorValue(Windows.UI.ViewManagement.UIColorType.AccentLight2); }
        catch { return Color.FromArgb(255, 0x9A, 0x5C, 0xFF); }
    }

    public static bool TryParseHex(string? hex, out Color color)
    {
        color = default;
        hex = hex?.Trim().TrimStart('#');
        if (hex is not { Length: 6 } || !uint.TryParse(hex, System.Globalization.NumberStyles.HexNumber, null, out var v)) return false;
        color = Color.FromArgb(255, (byte)(v >> 16), (byte)(v >> 8), (byte)v);
        return true;
    }

    // ---------- Win32 ----------

    [StructLayout(LayoutKind.Sequential)] struct Point(int x, int y) { public int X = x, Y = y; }
    [StructLayout(LayoutKind.Sequential)] internal struct Rect { public int Left, Top, Right, Bottom; }
    [StructLayout(LayoutKind.Sequential)] struct MonitorInfo { public int Size; public Rect Monitor, Work; public uint Flags; }

    [DllImport("user32.dll")] static extern bool GetWindowRect(nint hwnd, out Rect rect);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] static extern IntPtr MonitorFromPoint(Point pt, uint flags);
    [DllImport("user32.dll")] static extern bool GetMonitorInfo(IntPtr monitor, ref MonitorInfo mi);
    [DllImport("shcore.dll")] static extern int GetDpiForMonitor(nint monitor, int type, out uint dpiX, out uint dpiY);
    [DllImport("user32.dll")] static extern nint GetForegroundWindow();
    [DllImport("shell32.dll")] static extern int SHQueryUserNotificationState(out int state);
    [DllImport("user32.dll")] static extern bool IsIconic(nint hwnd);
    [DllImport("user32.dll")] static extern bool ShowWindow(nint hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(nint hwnd);
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(nint hwnd, out uint pid);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern int GetClassName(nint hwnd, System.Text.StringBuilder name, int max);
    [DllImport("winmm.dll", CharSet = CharSet.Unicode)] static extern bool PlaySoundW(string sound, nint module, uint flags);
    [DllImport("winmm.dll", EntryPoint = "PlaySoundW")] static extern bool PlaySoundPtr(nint sound, nint module, uint flags);
}
