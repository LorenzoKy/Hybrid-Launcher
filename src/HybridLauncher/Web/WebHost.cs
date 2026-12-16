using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Helpers;
using Microsoft.Web.WebView2.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The web pages' browser: one WebView2, made once and kept for the whole session, filling the app's window (Win32Host, 3.0).
/// Every page is a React page in it (src/HybridLauncher.Web, built into the app's "wwwroot" folder and served from
/// https://app.hl/). Going from one page to another, or back to one, only tells the page which route shows: nothing is loaded or
/// built again (the snappy rule "a return never rebuilds").
///
/// Messages both ways are JSON (WebBridge): the page calls commands ({ t: "call", id, cmd, args }) and gets a reply; the host
/// sends events ({ t: "event", name, data }). Pictures on this PC (covers, banners) come through https://hl.files/ (WebFiles),
/// so the page never sees a path.
/// </summary>
internal static class WebHost
{
    const string AppHost = "app.hl";
    public const string FilesHost = "hl.files";
    public const string CoversHost = "hl.covers";

    static CoreWebView2Environment? _env;
    static readonly TaskCompletionSource<CoreWebView2Environment> EnvReady = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>
    /// The app's browser environment (one data folder, one family of browser processes): the sign-in windows and Epic's store
    /// page share it with the pages. Throws when WebView2 could not start.
    /// </summary>
    public static Task<CoreWebView2Environment> EnvironmentAsync()
    {
        _ = WarmAsync();
        return EnvReady.Task;
    }
    static DispatcherQueue? _ui;
    static Task? _init;
    // The page said hello (its scripts run and it listens): events can go.
    static bool _ready;
    static readonly List<string> _queue = [];
    static bool _closed;
    static string _route = "";

    /// <summary>True while the window shows the pages (always, in 3.0, once the window exists).</summary>
    public static bool Showing => Win32Host.Exists;

    /// <summary>The page's browser.</summary>
    static CoreWebView2? Core => Win32Host.Controller?.CoreWebView2;

    public static string Route => _route;

    /// <summary>The web UI is on: always, since 3.0 (kept for the callers written when it was a choice).</summary>
    public static bool Enabled => true;

    /// <summary>Where the built pages are: the "wwwroot" folder next to the exe.</summary>
    static string WebFolder => Path.Combine(AppContext.BaseDirectory, "wwwroot");

    // Kept: its TextScaleFactorChanged only fires while someone holds it.
    static Windows.UI.ViewManagement.UISettings? _uiSettings;
    static string _lastScale = "";

    /// <summary>Called once by the main window, once its window exists: the browser starts loading the pages.</summary>
    public static void Start()
    {
        _ui = DispatcherQueue.Main;
        try
        {
            _uiSettings = new Windows.UI.ViewManagement.UISettings();
            _uiSettings.TextScaleFactorChanged += (_, _) => _ui?.TryEnqueue(ScaleChanged);
        }
        catch (Exception ex) { Log.Warn($"Web pages: text scale: {ex.Message}"); }
        UiScale.Changed += ScaleChanged;
        _ = WarmAsync();
    }

    /// <summary>
    /// What the page needs to match the XAML pages' size: the display scale, Interface size and Windows' text size, which
    /// WebView2 applies as a zoom of the whole page while WinUI grows text only (scale.ts undoes and redoes it).
    /// </summary>
    public static JsonObject Scale() => new()
    {
        ["raster"] = Win32Host.Scale,
        ["ui"] = UiScale.Factor,
        ["text"] = TextScale(),
    };

    internal static double TextScaleValue() => TextScale();

    static double TextScale()
    {
        try { return _uiSettings?.TextScaleFactor is > 0 and var t ? t : 1; }
        catch { return 1; }
    }

    /// <summary>The Win32 window moved to a screen with another scale.</summary>
    public static void ScaleChangedFromHost() => ScaleChanged();

    static void ScaleChanged()
    {
        var scale = Scale();
        var key = scale.ToJsonString(WebJson.Write);
        if (key == _lastScale) return;
        _lastScale = key;
        Log.Info($"Web pages: scale {key}");
        Post("scale", scale);
    }

    /// <summary>
    /// Makes the browser and loads the pages, unseen (idle time after the window's first frame, or the first web page asked
    /// for). The first visit then costs what a return does.
    /// </summary>
    public static Task WarmAsync() => _init ??= InitAsync();

    static async Task InitAsync()
    {
        if (!File.Exists(Path.Combine(WebFolder, "index.html")))
        {
            Log.Warn($"Web pages: {WebFolder} has no index.html (the web build did not run)");
            return;
        }
        // Opaque dark base (#202020): prevents white startup flash and keeps DirectWrite ClearType LCD subpixel text sharp.
        // Achievement popups (OverlayHost) explicitly override their own controller to transparent.
        Environment.SetEnvironmentVariable("WEBVIEW2_DEFAULT_BACKGROUND_COLOR", "FF202020");
        try
        {
            var started = Environment.TickCount64;
            // The same browser data folder as the sign-in windows: one browser process family for the whole app.
            var options = new CoreWebView2EnvironmentOptions
            {
                // No pinch zoom or swipe navigation: these are app pages, not web pages.
                // The tiles' memory on the graphics card capped: two pages of a 4K window fit many times over, and the GPU
                // process otherwise sizes it from the card's own memory (hundreds of MB on a gaming card).
                // Colours as XAML draws them: XAML does not colour-manage, the browser maps sRGB to the display's profile, which
                // on a wide-gamut or HDR-calibrated screen washes covers and banners out next to the old pages.
                // Arguments set here replace WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS, so the variable's own (the test scripts'
                // DevTools port) are added on the end.
                AdditionalBrowserArguments = ("--autoplay-policy=no-user-gesture-required --disable-features=msSmartScreenProtection,OverscrollHistoryNavigation --disable-pinch --disable-gamepad --force-gpu-mem-available-mb=192 --force-color-profile=srgb "
                    + Environment.GetEnvironmentVariable("WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS")).Trim(),
            };
            var env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppInfo.DataRoot, "WebView2"), options);
            _env = env;
            EnvReady.TrySetResult(env);
            var core = await Win32Host.AttachAsync(env);
            using var __perf = UiPerf.Scope("WebHost.Init");
            var s = core.Settings;
            s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("HL_WEB_DEVTOOLS") == "1";
            s.AreDefaultContextMenusEnabled = false;
            s.IsZoomControlEnabled = false;
            s.IsPinchZoomEnabled = false;
            s.IsStatusBarEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsSwipeNavigationEnabled = false;
            s.IsGeneralAutofillEnabled = false;
            s.IsPasswordAutosaveEnabled = false;
            s.IsNonClientRegionSupportEnabled = true;
            core.SetVirtualHostNameToFolderMapping(AppHost, WebFolder, CoreWebView2HostResourceAccessKind.DenyCors);
            core.SetVirtualHostNameToFolderMapping(CoversHost, AppInfo.Ensure(Path.Combine(AppInfo.DataRoot, "covers")), CoreWebView2HostResourceAccessKind.Allow);
            core.AddWebResourceRequestedFilter($"https://{FilesHost}/*", CoreWebView2WebResourceContext.All);
            core.WebResourceRequested += (_, e) => WebFiles.Serve(env, e);
            core.WebMessageReceived += (_, e) => OnMessage(e);
            // Links to the web open in the user's browser, never in the app's.
            core.NewWindowRequested += (_, e) => { e.Handled = true; Ui.Open(e.Uri); };
            core.NavigationStarting += (_, e) =>
            {
                if (!e.Uri.StartsWith($"https://{AppHost}/", StringComparison.OrdinalIgnoreCase)) { e.Cancel = true; Ui.Open(e.Uri); }
            };
            core.ProcessFailed += (_, e) =>
            {
                Log.Warn($"Web pages: browser process failed ({e.ProcessFailedKind}, {e.Reason}); loading the pages again");
                _ready = false;
                if (e.ProcessFailedKind is CoreWebView2ProcessFailedKind.RenderProcessExited or CoreWebView2ProcessFailedKind.RenderProcessUnresponsive)
                    _ui?.TryEnqueue(() => { try { core.Reload(); } catch (Exception ex) { Log.Warn($"Web pages reload: {ex.Message}"); } });
            };
            var indexFile = Path.Combine(WebFolder, "index.html");
            var ver = File.Exists(indexFile) ? File.GetLastWriteTimeUtc(indexFile).Ticks : 0L;
            core.Navigate($"https://{AppHost}/index.html?v={ver}");
            Log.Info($"Web pages: browser ready in {Environment.TickCount64 - started} ms (WebView2 {env.BrowserVersionString})");
        }
        catch (Exception ex)
        {
            Log.Error("Web pages: WebView2 could not start", ex);
            EnvReady.TrySetException(ex);
            Helpers.StartupGuard.NoWebView(ex);
        }
    }

    /// <summary>The pages are made when the page loads (every route is drawn once unseen by the page itself, App.tsx).</summary>
    public static Task PrepareAsync() => WarmAsync();

    /// <summary>A web page becomes the page shown: the layer shows and the page is told which route.</summary>
    public static void Show(string route, JsonObject? args = null)
    {
        var left = _route;
        _route = route;
        WebTiming.Started(route);
        SetMemoryTarget(low: false);
        _ = WarmAsync();
        Post("route", new JsonObject { ["route"] = route, ["args"] = args });
        if (left.Length > 0 && left != route) WebFeeds.Left(left);
        WebFeeds.Shown(route);
        // Keyboard and controller go to the page at once.
        Win32Host.Focus();
    }

    /// <summary>Trailers and clips stop (the window went to the notification area, the app is closing).</summary>
    public static void StopMedia() => Post("media.stop", null);

    /// <summary>Sends an event to the page (kept until the page said hello). UI thread or not.</summary>
    public static void Post(string name, JsonNode? data)
    {
        string message;
        try { message = new JsonObject { ["t"] = "event", ["name"] = name, ["data"] = data }.ToJsonString(WebJson.Write); }
        catch (Exception ex) { Log.Error($"Web pages: event {name} could not be written", ex); return; }
        Send(message);
    }

    /// <summary>Sends a message already in JSON (built off the UI thread).</summary>
    public static void Send(string json)
    {
        if (_ui is null || _closed) return;
        if (!_ui.HasThreadAccess) { _ui.TryEnqueue(() => Send(json)); return; }
        if (!_ready || Core is null)
        {
            // Before the page is up the messages wait (a few: routes and the newest states).
            _queue.Add(json);
            if (_queue.Count > 64) _queue.RemoveAt(0);
            return;
        }
        try { Core!.PostWebMessageAsJson(json); }
        catch (Exception ex) { Log.Warn($"Web pages: post failed: {ex.Message}"); }
    }

    static async void OnMessage(CoreWebView2WebMessageReceivedEventArgs e)
    {
        try
        {
            var source = e.Source;
            if (string.IsNullOrEmpty(source) || !source.StartsWith($"https://{AppHost}/", StringComparison.OrdinalIgnoreCase)) return;
            JsonObject? message;
            try { message = JsonNode.Parse(e.WebMessageAsJson) as JsonObject; }
            catch (Exception ex) { Log.Warn($"Web pages: unreadable message: {ex.Message}"); return; }
            if (message is null) return;
            var cmd = (string?)message["cmd"] ?? "";
            int? id = message["id"] is JsonValue idv && idv.TryGetValue<int>(out var parsedId) ? parsedId : null;
            var args = message["args"] as JsonObject ?? [];
            // Files dropped on the page come with the message (postMessageWithAdditionalObjects): their paths go in args.files.
            try
            {
                if (e.AdditionalObjects is { Count: > 0 } extra)
                {
                    var files = new JsonArray();
                    foreach (var o in extra) if (o is CoreWebView2File f && !string.IsNullOrEmpty(f.Path)) files.Add((JsonNode)f.Path);
                    args["files"] = files;
                }
            }
            catch (Exception ex) { Log.Warn($"Web pages: dropped files unreadable: {ex.Message}"); }
            JsonNode? result = null;
            string? error = null;
            try
            {
                Task<JsonNode?>? pending = null;
                using (UiPerf.Scope("Web." + cmd))
                {
                    if (cmd == "hello")
                    {
                        result = Hello(args);
                        _ready = true;
                        var waiting = _queue.ToList();
                        _queue.Clear();
                        foreach (var m in waiting) Send(m);
                    }
                    else pending = WebBridge.RunAsync(cmd, args);
                }
                if (pending is not null) result = await pending;
            }
            catch (Exception ex)
            {
                error = ex.Message;
                Log.Error($"Web pages: {cmd} failed", ex);
            }
            if (id is null || _closed) return;
            // A feed may answer with a node it keeps (GameFeed's sections are read once per game): one still held by an earlier reply is
            // copied, and the reply lets go of it once written, else the next answer with it threw "The node already has a parent".
            if (result?.Parent is not null) result = result.DeepClone();
            var reply = new JsonObject { ["t"] = "reply", ["id"] = id, ["ok"] = error is null, ["data"] = result, ["error"] = error };
            try { Core?.PostWebMessageAsJson(reply.ToJsonString(WebJson.Write)); }
            catch (Exception ex) { Log.Warn($"Web pages: reply failed: {ex.Message}"); }
            finally { reply.Remove("data"); }
        }
        catch (Exception ex)
        {
            Log.Error("Web pages: unhandled message error", ex);
        }
    }

    /// <summary>True once the page said hello (its scripts run and it listens).</summary>
    public static bool Ready => _ready;

    /// <summary>The window closes: nothing more is sent, and the browser is closed with it.</summary>
    public static void Shutdown()
    {
        _closed = true;
    }

    static bool _memoryLow;

    internal static void SetMemoryTarget(bool low)
    {
        // Only when it changes: the browser reworks its memory every time the level is set, even to the one it has.
        if (low == _memoryLow) return;
        try
        {
            _memoryLow = low;
            if (Core is { } core)
                core.MemoryUsageTargetLevel = low ? CoreWebView2MemoryUsageTargetLevel.Low : CoreWebView2MemoryUsageTargetLevel.Normal;
        }
        catch (Exception ex) { Log.Warn($"Web pages: memory target: {ex.Message}"); }
    }

    /// <summary>The browser's own processes (browser, GPU, renderers), for the memory the web pages cost.</summary>
    public static IReadOnlyList<(int Pid, string Kind)> Processes()
    {
        var list = new List<(int, string)>();
        try
        {
            if (_env is null) return list;
            foreach (var p in _env.GetProcessInfos()) list.Add((p.ProcessId, p.Kind.ToString()));
        }
        catch (Exception ex) { Log.Warn($"Web pages: process list: {ex.Message}"); }
        return list;
    }

    /// <summary>Self-test: a picture of the page as shown (PNG), written to <paramref name="stream"/>; false when there is no page.</summary>
    public static async Task<bool> CaptureAsync(Stream stream)
    {
        if (Core is not { } core) return false;
        try { await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream); return true; }
        catch (Exception ex) { Log.Warn($"Web pages: capture failed: {ex.Message}"); return false; }
    }

    /// <summary>Self-test: runs a script in the page and returns its result as JSON (null when the page is not up).</summary>
    public static async Task<string?> EvalAsync(string script)
    {
        if (Core is not { } core) return null;
        try { return await core.ExecuteScriptAsync(script); }
        catch (Exception ex) { Log.Warn($"Web pages: script failed: {ex.Message}"); return null; }
    }

    /// <summary>The page's first call: its strings in the app's language, the theme, the launchers' marks and the route.</summary>
    static JsonNode Hello(JsonObject args)
    {
        Log.Info($"Web pages: hello at device pixel ratio {WebBridge.Num(args, "dpr")}, {WebBridge.Num(args, "width")} px wide; scale {Scale().ToJsonString(WebJson.Write)}");
        var strings = new JsonArray();
        if (args["strings"] is JsonArray keys)
            foreach (var k in keys) strings.Add((JsonNode)L.T((string?)k ?? ""));
        var marks = new JsonObject();
        foreach (var store in Enum.GetValues<GameStore>())
            if (StoreLogos.PathData(store) is { } d) marks[store.ToString()] = d;
        marks["PlayStation"] = StoreLogos.PlayStation;
        // The page is up: what it shows is sent next (it asked once its scripts ran, so nothing is lost).
        _ui?.TryEnqueue(DispatcherQueuePriority.Low, WebFeeds.HelloDone);
        return new JsonObject
        {
            ["strings"] = strings,
            ["theme"] = WebTheme.Tokens(),
            ["marks"] = marks,
            ["route"] = Showing ? _route : "",
            ["culture"] = System.Globalization.CultureInfo.CurrentUICulture.Name,
            ["scale"] = Scale(),
        };
    }
}
