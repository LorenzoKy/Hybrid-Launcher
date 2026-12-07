using System.Text.Json.Nodes;
using HybridLauncher.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The commands the web pages call (WebHost routes { t: "call", cmd, args } here). Each feed registers its own
/// ("library.…" in LibraryFeed, "dl.…" in DownloadsFeed). A command runs on the UI thread and returns JSON or nothing; what
/// it changes reaches the page as the feeds' next events, so a command never has to send the page's state back itself.
/// </summary>
internal static class WebBridge
{
    static readonly Dictionary<string, Func<JsonObject, Task<JsonNode?>>> Commands = new(StringComparer.Ordinal);

    public static void On(string cmd, Func<JsonObject, Task<JsonNode?>> run) => Commands[cmd] = run;

    public static void On(string cmd, Func<JsonObject, Task> run) => Commands[cmd] = async a => { await run(a); return null; };

    public static void On(string cmd, Action<JsonObject> run) => Commands[cmd] = a => { run(a); return Task.FromResult<JsonNode?>(null); };

    public static Task<JsonNode?> RunAsync(string cmd, JsonObject args)
    {
        WebFeeds.EnsureRegistered();
        return Commands.TryGetValue(cmd, out var run) ? run(args) : throw new InvalidOperationException($"Unknown web command {cmd}");
    }

    // ---------- reading arguments ----------

    public static string Str(JsonObject a, string key) => a[key] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    public static double Num(JsonObject a, string key) => a[key] is JsonValue v && v.TryGetValue<double>(out var d) ? d : 0;

    public static bool Bool(JsonObject a, string key) => a[key] is JsonValue v && v.TryGetValue<bool>(out var b) && b;

    /// <summary>
    /// Opens the page's own menu of a game (ContextMenu.tsx) at a point of the page: a right-click, the controller's menu button,
    /// the game page's "…" button. <paramref name="a"/> carries x and y (CSS pixels).
    /// </summary>
    public static void ShowMenu(string id, bool owned, JsonObject a) =>
        WebHost.Post("menu.open", new JsonObject { ["id"] = id, ["owned"] = owned, ["x"] = Num(a, "x"), ["y"] = Num(a, "y") });
}

/// <summary>
/// What the web pages show, kept current: each feed sends its page's state as events when something it shows changed, and
/// only while that page is the one shown (or once when it comes back). Changes coming in a burst are sent once, after them
/// (one turn of the UI thread, low priority).
/// </summary>
internal static class WebFeeds
{
    static bool _registered;
    static DispatcherQueue? _ui;

    public static void EnsureRegistered()
    {
        if (_registered) return;
        _registered = true;
        _ui = DispatcherQueue.GetForCurrentThread();
        ShellFeed.Register();
        BpSounds.Register();
        SysNotesFeed.Register();
        LibraryFeed.Register();
        AddGameFeed.Register();
        DownloadsFeed.Register();
        HardwareFeed.Register();
        ProfileFeed.Register();
        FriendsFeed.Register();
        SettingsFeed.Register();
        GameFeed.Register();
        GameCloud.Register();
        PropsFeed.Register();
        OptiFeed.Register();
        ModsFeed.Register();
        ModsHubFeed.Register();
        AutoFeed.Register();
        UltraFeed.Register();
        WebDialogs.Register();
        TourFeed.Register();
        LiveFeed.Register();
        WebTiming.Register();
        Helpers.GitHubSignIn.Register();
        FeatureFeed.Register();
        WebBridge.On("web.focus", a => Win32Host.NoteWebFocus(WebBridge.Bool(a, "hasFocus")));
        WebBridge.On("web.audio", a => Log.Info($"AudioContext: state={WebBridge.Str(a, "state")} sampleRate={WebBridge.Num(a, "sampleRate"):0}"));
        WebBridge.On("cloud.skipLaunch", _ => Helpers.CloudSync.SkipLaunchCheck());
        Helpers.ThemeRes.Applied += () => Later("theme", () => WebHost.Post("theme", WebTheme.Tokens()));
    }

    public static void Shown(string route)
    {
        EnsureRegistered();
        ShellFeed.Push();
        LiveFeed.Push();
        if (route == "library") LibraryFeed.Shown();
        else if (route == "downloads") DownloadsFeed.Shown();
        else if (route == "hardware") HardwareFeed.Shown();
        else if (route == "profile") ProfileFeed.Shown();
        else if (route == "settings") SettingsFeed.Shown();
    }

    public static void Hidden()
    {
        DownloadsFeed.Hidden();
    }

    /// <summary>The page <paramref name="route"/> is no longer the one shown (another page is): what only it needed rests.</summary>
    public static void Left(string route)
    {
        if (route == "downloads") DownloadsFeed.Hidden();
    }

    /// <summary>The page is up (its hello): it gets the state of what it shows now.</summary>
    public static void HelloDone()
    {
        EnsureRegistered();
        ShellFeed.Push(force: true);
        LiveFeed.Push(force: true);
        LibraryFeed.Push(force: true);
        DownloadsFeed.Push(force: true);
    }

    static readonly HashSet<string> Waiting = [];

    /// <summary>Runs <paramref name="run"/> once after the current burst of changes (same key = once).</summary>
    public static void Later(string key, Action run)
    {
        var ui = _ui ??= DispatcherQueue.GetForCurrentThread();
        if (ui is null) return;
        lock (Waiting)
        {
            if (!Waiting.Add(key)) return;
        }
        if (!ui.TryEnqueue(DispatcherQueuePriority.Low, () =>
        {
            lock (Waiting) Waiting.Remove(key);
            try { run(); }
            catch (Exception ex) { Log.Error($"Web feed {key}", ex); }
        }))
        {
            lock (Waiting) Waiting.Remove(key);
        }
    }

    // What each event last sent: the same state is not sent again (the page would draw nothing new).
    static readonly Dictionary<string, int> LastSent = [];
    // The newest state asked for, per event: each is written on a pool thread, so an older one could finish after a newer
    // one and reach the page last (the page then showed the older state until the next change). Only the newest goes out.
    static readonly Dictionary<string, long> Newest = [];
    static long _sequence;
    // A forced send (the page said hello) that a newer one replaced: the newer one goes out even if it looks the same.
    static readonly HashSet<string> Forced = [];

    /// <summary>Sends an event built on the UI thread; turned into JSON off it, and only when it differs from the last one.</summary>
    public static void Send(string name, JsonNode data, bool force = false)
    {
        long seq;
        lock (LastSent)
        {
            Newest[name] = seq = ++_sequence;
            if (force) Forced.Add(name);
        }
        _ = Task.Run(() =>
        {
            try { SendNow(name, data, force, seq); }
            catch (Exception ex) { Log.Error($"Web feed {name} could not be written", ex); }
        });
    }

    static void SendNow(string name, JsonNode data, bool force, long seq)
    {
        var json = new JsonObject { ["t"] = "event", ["name"] = name, ["data"] = data }.ToJsonString(WebJson.Write);
        int hash = json.GetHashCode();
        lock (LastSent)
        {
            if (Newest.TryGetValue(name, out var newest) && newest != seq) return;
            force |= Forced.Remove(name);
            if (!force && LastSent.TryGetValue(name, out var last) && last == hash) return;
            LastSent[name] = hash;
            // Inside the lock: posts keep the order they were decided in.
            WebHost.Send(json);
        }
    }
}

/// <summary>
/// How quick the web pages are to show (the snappy pillar): from WebHost.Show to the page's first frame with the route
/// ("web.frame", the message's way both ways included), then the page's own count of the frames missed in the 1.5 s after it
/// ("web.shown"). Logged as "Web page …" lines, and kept for the self-test.
/// </summary>
internal static class WebTiming
{
    static readonly System.Diagnostics.Stopwatch Clock = new();
    static string _route = "";

    public record Shown(string Route, double FirstFrame, double PageFirstFrame, int Missed, double Jank, double Worst, double Frame);

    public static double? LastFirstFrame { get; private set; }
    public static Shown? Last { get; private set; }

    public static void Started(string route)
    {
        _route = route;
        LastFirstFrame = null;
        Last = null;
        Clock.Restart();
    }

    public static void Register()
    {
        WebBridge.On("web.frame", a =>
        {
            if (WebBridge.Str(a, "route") != _route || !Clock.IsRunning) return;
            LastFirstFrame = Clock.Elapsed.TotalMilliseconds;
        });
        // A stall the page caught itself (timing.ts watchStalls): a script of 250 ms or more, or 700 ms between two frames.
        WebBridge.On("web.stall", a => Log.Warn($"Web page stall {WebBridge.Num(a, "ms"):0} ms ({WebBridge.Str(a, "kind")}) on {WebBridge.Str(a, "route")} after {WebBridge.Str(a, "last")}, JS heap {WebBridge.Num(a, "heap"):0} MB"));
        WebBridge.On("web.shown", a =>
        {
            var route = WebBridge.Str(a, "route");
            if (route != _route) return;
            Last = new Shown(route, LastFirstFrame ?? -1, WebBridge.Num(a, "firstFrame"), (int)WebBridge.Num(a, "missed"), WebBridge.Num(a, "jank"), WebBridge.Num(a, "worst"), WebBridge.Num(a, "frame"));
            Log.Info($"Web page {route}: first frame {Last.FirstFrame:0} ms (page side {Last.PageFirstFrame:0} ms), then {Last.Missed} frames missed, jank {Last.Jank:0} ms, worst gap {Last.Worst:0} ms, frame {Last.Frame:0.0} ms");
        });
    }
}
