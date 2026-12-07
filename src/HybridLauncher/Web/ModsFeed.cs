using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The game page's Mods tab on the web ("mods" feed + "mods.*" commands): Installed mods table &amp; conflict check
/// (GamePage.Mods), RenoDX, Luma, ReShade, DLSS 5, DXVK, and VKD3D-Proton.
/// </summary>
internal static partial class ModsFeed
{
    static readonly string[] RemovalOrder = ["dlss5", "renodx", "luma", "reshade", "ultra", "dxvk", "vkd3d", "opti"];
    static readonly HashSet<string> WatchedKinds = new(StringComparer.OrdinalIgnoreCase) { ".dll", ".asi", ".ini", ".addon", ".addon32", ".addon64", "" };

    static string? _gameId;
    static bool _open;
    static CancellationTokenSource _cts = new();

    static FileSystemWatcher? _watcher;
    static System.Threading.Timer? _watchTimer;

    // Cached reads for the current game
    static string? _readDir;
    static List<ModFile> _files = [];
    static List<ModProblem> _problems = [];
    static DetectedOpti? _opti;
    static DetectedReShade? _reShade;
    static List<string> _renoDxInstalled = [];
    static List<string> _lumaInstalled = [];
    static List<DetectedLayer> _layers = [];
    static DateTime _checkedAt;
    static bool _reading;

    // Shared lists (cached for session)
    static List<RenoDxMod> _renoMods = [];
    static bool _renoLoaded, _renoFailed;
    static string? _renoEngine;
    static string? _renoGameId;
    static readonly HashSet<string> _renoManual = new(StringComparer.OrdinalIgnoreCase);

    static List<LumaMod> _lumaMods = [];
    static List<LumaBuild> _lumaBuilds = [];
    static bool _lumaLoaded, _lumaFailed;
    static readonly HashSet<string> _lumaManual = new(StringComparer.OrdinalIgnoreCase);

    static bool Is(string? id) => _gameId is not null && id is not null && id.Equals(_gameId, StringComparison.OrdinalIgnoreCase);
    static Game? G => _gameId is null ? null : AppState.Find(_gameId);
    static GameSettings? S => _gameId is null ? null : AppState.Settings.For(_gameId);
    static string? Target => G is { NotInstalled: false } g && S is { } s ? GameScanner.TargetDir(g, s) : null;

    public static void Register()
    {
        WebBridge.On("mods.open", a => { Open(WebBridge.Str(a, "id")); return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("mods.close", _ => { Close(); return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("mods.overview.do", async a => { await OverviewDoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg")); return null; });
        WebBridge.On("mods.reshade.do", async a => { await ReShadeDoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg"), WebBridge.Str(a, "extra")); return null; });
        WebBridge.On("mods.renodx.do", async a => { await RenoDxDoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg")); return null; });
        WebBridge.On("mods.renodx.features", a => RenoDxFeaturesAsync(WebBridge.Str(a, "name")));
        WebBridge.On("mods.luma.do", async a => { await LumaDoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg"), WebBridge.Str(a, "extra")); return null; });
        WebBridge.On("mods.dxvk.do", async a => { await DxvkDoAsync(a); return null; });
        WebBridge.On("mods.dlss5.do", async a => { await Dlss5DoAsync(a); return null; });

        GameJobs.Changed += id => { if (Is(id)) { RefreshAll(); Changed(); } };
        GameJobs.Progress += job => { if (Is(job.GameId)) Changed(); };
    }

    public static void Changed() => WebFeeds.Later("mods", Push);

    static void Push()
    {
        if (!_open || _gameId is null || G is null) return;
        try { WebFeeds.Send("mods", Build()); }
        catch (Exception ex) { Log.Error("Mods tab feed", ex); }
    }

    static void Open(string id)
    {
        if (string.IsNullOrEmpty(id) || AppState.Find(id) is null) return;
        _open = true;
        if (!Is(id))
        {
            _cts.Cancel();
            _cts = new();
            _gameId = id;
            _readDir = null;
            _files = [];
            _problems = [];
            _opti = null;
            _reShade = null;
            _renoDxInstalled = [];
            _lumaInstalled = [];
            _layers = [];
            _renoManual.Clear();
            _lumaManual.Clear();
            _renoEngine = null;
            _renoGameId = null;
            _reShadeFootprint = null;
            _reShadeFootprintDir = null;
            _amdApiRoute = null;
            _amdApiAsked = false;
            _dlss5Busy = null;
        }
        StartWatch(Target);
        RefreshAll();
        Push();
    }

    static void Close()
    {
        _open = false;
        StopWatch();
        lock (WatchLock)
        {
            _rsWatch?.Dispose();
            _rsWatch = null;
        }
    }

    static void RefreshAll()
    {
        var ct = _cts.Token;
        _ = ReadOverviewAsync(false, ct);
        _ = LoadReShadeVersionsAsync(ct);
        MeasureReShadeFootprint();
        _ = LoadRenoDxAsync(ct);
        _ = LoadLumaAsync(ct);
        _ = LoadDxvkAsync(ct);
        _ = LoadDlss5Async(ct);
    }

    // ---------- folder watcher ----------

    static readonly object WatchLock = new();

    static void StartWatch(string? dir)
    {
        if (dir is not null && _watcher?.Path.Equals(dir, StringComparison.OrdinalIgnoreCase) == true) return;
        StopWatch();
        if (dir is null || !Directory.Exists(dir)) return;
        try
        {
            var w = new FileSystemWatcher(dir)
            {
                IncludeSubdirectories = true,
                NotifyFilter = NotifyFilters.FileName | NotifyFilters.DirectoryName | NotifyFilters.LastWrite | NotifyFilters.Size,
                InternalBufferSize = 64 * 1024,
            };
            void Hit(string path)
            {
                if (!WatchedKinds.Contains(Path.GetExtension(path))) return;
                lock (WatchLock)
                {
                    if (_watcher is null) return;
                    _watchTimer ??= new System.Threading.Timer(_ => WebFeeds.Later("mods.watch", OnWatchSettled), null, Timeout.Infinite, Timeout.Infinite);
                    try { _watchTimer.Change(700, Timeout.Infinite); } catch { }
                }
            }
            w.Created += (_, e) => Hit(e.FullPath);
            w.Deleted += (_, e) => Hit(e.FullPath);
            w.Changed += (_, e) => Hit(e.FullPath);
            w.Renamed += (_, e) => { Hit(e.OldFullPath); Hit(e.FullPath); };
            w.Error += (_, _) => WebFeeds.Later("mods.watch", OnWatchSettled);
            lock (WatchLock) _watcher = w;
            w.EnableRaisingEvents = true;
        }
        catch (Exception ex) { Log.Warn($"Web mods watch {dir}: {ex.Message}"); }
    }

    static void StopWatch()
    {
        FileSystemWatcher? w;
        lock (WatchLock)
        {
            _watchTimer?.Dispose();
            _watchTimer = null;
            w = _watcher;
            _watcher = null;
        }
        if (w is not null)
        {
            try { w.EnableRaisingEvents = false; w.Dispose(); } catch { }
        }
    }

    static void OnWatchSettled()
    {
        if (!_open || _gameId is not { } id) return;
        GameFeed.RefreshMods(id);
        OptiFeed.Changed();
        RefreshAll();
    }

    // ---------- overview & rows ----------

    sealed record ModRowData(string Key, string Name, string Tint, string Section, string Version, string Loaded,
        bool ByHybrid, List<ModFile> Files, List<ModProblem> Problems, Func<Task>? Uninstall, string? NoUninstall);

    static async Task ReadOverviewAsync(bool told, CancellationToken ct)
    {
        var g = G;
        var s = S;
        var dir = Target;
        if (g is null || s is null || dir is null)
        {
            _readDir = null;
            Changed();
            return;
        }
        _reading = true;
        if (_readDir is null) Changed();
        try
        {
            var tuple = await Task.Run(() => (
                Files: ModFiles.Map(s, dir),
                Problems: ModCheck.Run(s, dir),
                Opti: OptiDetector.Detect(dir),
                ReShade: Core.Mods.ReShade.Detect(dir),
                RenoDx: RenoDx.Installed(dir),
                Luma: Luma.Installed(dir),
                Layers: Dxvk.Detect(dir)
            ), ct);
            if (ct.IsCancellationRequested || !Is(g.Id)) return;
            _readDir = dir;
            _files = tuple.Files;
            _problems = tuple.Problems;
            _opti = tuple.Opti;
            _reShade = tuple.ReShade;
            _renoDxInstalled = tuple.RenoDx;
            _lumaInstalled = tuple.Luma;
            _layers = tuple.Layers;
            _checkedAt = DateTime.Now;
            if (told)
            {
                var open = _problems.Where(p => !s.DismissedModProblems.Contains(p.Id)).ToList();
                if (open.Count == 0) App.Window?.ShowSuccess(L.T("No conflicts: every mod in this folder can load."));
                else App.Window?.ShowInfo(open.Count == 1 ? L.T("1 problem found: see the list under the table.") : L.F("{0} problems found: see the list under the table.", open.Count));
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web mods overview: {ex.Message}"); }
        finally { _reading = false; Changed(); }
    }

    static List<ModRowData> BuildModRows()
    {
        if (G is null || S is not { } s || _readDir is null) return [];
        var rows = new List<ModRowData>();
        List<ModFile> FilesOf(Func<ModFile, bool> pick) => _files.Where(pick).ToList();
        List<ModProblem> ProblemsOf(params string[] sections) => _problems
            .Where(p => !s.DismissedModProblems.Contains(p.Id) && p.Tab is { } t && sections.Any(x => t.StartsWith(x, StringComparison.OrdinalIgnoreCase))).ToList();
        static bool In(ModFile f, string sec) => f.Tab?.StartsWith(sec, StringComparison.OrdinalIgnoreCase) == true;

        if (_opti is { } opti)
        {
            var m = s.Install;
            bool mine = m is not null && !OptiDetector.ReplacedSince(m);
            string version = mine && OptiText.TagNumber(m!) is { } tag ? "v" + tag : CustomBuilds.Brief(opti.Version);
            if (mine && m!.Channel == OptiChannel.Fork) version += "  ·  " + OptiUpdates.Name(OptiUpdates.Key(OptiChannel.Fork, m.Source), AppState.Settings);
            else if (mine && m!.Channel == OptiChannel.Nightly && !CustomBuilds.IsDev(opti.Version)) version += "  ·  " + L.T("nightly");
            rows.Add(new ModRowData("opti", "OptiScaler", "#B38BFF", "opti/install", version,
                L.F("as {0}, loaded by Windows", opti.FileName), m is not null, FilesOf(f => In(f, "opti/")), ProblemsOf("opti/"),
                m is null ? null : () => OptiFeed.UninstallForGameAsync(G.Id),
                L.T("Not installed by Hybrid Launcher: its files have no record to be taken out by. Install OptiScaler here to manage it.")));
        }
        if (_reShade is { } rs)
        {
            var main = _files.FirstOrDefault(f => f.File.Equals(rs.FileName, StringComparison.OrdinalIgnoreCase));
            rows.Add(new ModRowData("reshade", main?.What ?? "ReShade", "#FFA04D", "mods/reshade", rs.Version,
                rs.LoadedByOpti ? main?.How ?? L.T("OptiScaler loads it") : L.F("as {0}, loaded by Windows", rs.FileName),
                main?.ByHybrid == true || s.ReShade.RenamedFrom is not null, FilesOf(f => In(f, "mods/reshade")), ProblemsOf("mods/reshade"),
                RemoveReShadeAsync, null));
        }
        if (_renoDxInstalled.Count > 0)
        {
            var files = FilesOf(f => In(f, "mods/renodx"));
            rows.Add(new ModRowData("renodx", "RenoDX", "#6CB8FF", "mods/renodx",
                files.Count == 1 && files[0].Version.Length > 0 ? files[0].Version : string.Join(", ", _renoDxInstalled.Select(Path.GetFileNameWithoutExtension)),
                files.FirstOrDefault()?.How ?? L.T("ReShade loads it"), _renoDxInstalled.Any(f => s.RenoDxFiles.ContainsKey(Path.GetFileName(f))),
                files, ProblemsOf("mods/renodx"), RemoveAllRenoDxAsync, null));
        }
        var luma = s.Luma;
        if (luma is not null || _lumaInstalled.Count > 0)
        {
            var files = FilesOf(f => In(f, "mods/luma"));
            rows.Add(new ModRowData("luma", luma?.Mod is { Length: > 0 } mod ? mod : "Luma", "#FF6B8A", "mods/luma",
                luma?.Release ?? "", files.FirstOrDefault()?.How ?? L.T("ReShade loads it"), luma is not null,
                files, ProblemsOf("mods/luma"), luma is not null ? UninstallLumaAsync : null,
                L.T("Not installed by Hybrid Launcher: remove its files from the game folder by hand.")));
        }
        if (s.Install is { } im && (im.DlssNrAmd is not null || DlssNr.NeededBy(im)))
        {
            var (tier, _) = Dlss5.Detect();
            bool amd = im.DlssNrAmd is not null;
            rows.Add(new ModRowData("dlss5", amd ? "DLSSNR-AMD" : "DLSS 5 (F5 Multipass)", "#76B900", "mods/dlss5",
                amd ? im.DlssNrAmd!.Tag : im.DisplayVersion,
                amd ? L.T("OptiScaler loads it (plugin)") : MethodName(Dlss5.F5, tier), true, [], ProblemsOf("mods/dlss5"),
                amd ? TakeOutAmdAsync : null,
                L.T("F5 Multipass is OptiScaler itself (a fork): uninstall OptiScaler, or install the official build, to take it out.")));
        }
        if (s.DlssNrAmdReShade is { } rsi)
            rows.Add(new ModRowData("dlss5rs", "DLSSNR-AMD", "#76B900", "mods/dlss5", rsi.Tag,
                L.T("ReShade loads it (add-on)"), true, [], ProblemsOf("mods/dlss5"), TakeOutAmdReShadeAsync, null));

        bool vk = _layers.Any(l => l.Layer == "VKD3D-Proton");
        foreach (bool vkd3d in new[] { false, true })
        {
            var state = s.Dxvk is { } d && (d.Flavor == DxvkFlavor.Vkd3d) == vkd3d ? d : null;
            var section = Dxvk.Section(vkd3d);
            var layers = vkd3d ? (vk ? _layers : []) : _layers.Where(l => l.Layer == "DXVK" && !(vk && l.File == "dxgi.dll")).ToList();
            if (state is null && layers.Count == 0) continue;
            string name = state is not null ? Dxvk.Name(state.Flavor) : vkd3d ? "VKD3D-Proton" : "DXVK";
            rows.Add(new ModRowData(vkd3d ? "vkd3d" : "dxvk", name, vkd3d ? "#B84AE8" : "#E84A5F", section,
                state is not null ? state.Version + "  ·  " + Dxvk.Name(state.Api) : "",
                L.F("as {0}, loaded by Windows", string.Join(", ", layers.Select(l => l.File))), state is not null,
                FilesOf(f => In(f, section)), ProblemsOf(section),
                state is not null ? () => UninstallDxvkAsync(vkd3d) : null,
                L.T("Not installed by Hybrid Launcher: nothing was backed up, so its files are left for you to remove by hand.")));
        }
        if (s.UltraPlus is { } ultra && Directory.Exists(ultra.Root))
        {
            var files = FilesOf(f => In(f, "ultra"));
            rows.Add(new ModRowData("ultra", "Ultra+", "#4FD6B0", "ultra",
                "v" + ultra.Version + (ultra.Beta ? "  ·  " + L.T("beta") : ""),
                files.FirstOrDefault(f => f.Role == ModFileRole.Proxy) is { } p ? L.F("as {0}, loaded by Windows", p.File) : L.T("Loaded by the game's engine"),
                true, files, ProblemsOf("ultra"), UninstallUltraAsync, null));
        }
        foreach (var f in _files.Where(IsOtherMod))
            rows.Add(new ModRowData("other:" + f.File, f.What, "#9A9AA8", "", f.Version, L.F("as {0}, loaded by Windows", f.File), false,
                [f], [], null, L.T("Not managed by Hybrid Launcher: remove the file by hand if you do not want it.")));
        return rows;
    }

    static bool IsOtherMod(ModFile f) => f.Role == ModFileRole.Proxy && f.Tab is null && !f.What.Contains("Microsoft", StringComparison.OrdinalIgnoreCase);

    static async Task UninstallUltraAsync()
    {
        if (G is not { } g) return;
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.T("Uninstall Ultra+?"), L.T("Removes Ultra+ from this game and puts back the files it replaced."), L.T("Uninstall"), danger: true))
            return;
        UltraPlusLibrary.Unattended = ModState.UninstallingAll;
        try { await UltraPlusLibrary.UninstallAsync(g); }
        finally { UltraPlusLibrary.Unattended = false; }
        await ReadOverviewAsync(false, _cts.Token);
        GameFeed.RefreshMods(g.Id);
    }

    internal static async Task<(bool Done, string? Why)> AutoUninstallAsync(string gameId, string id)
    {
        if (!Is(gameId)) Open(gameId);
        if (G is not { } game || Target is not { }) return (false, null);
        if (GameJobs.InTheWay(game.Id, game.Title)) return (false, null);
        await ReadOverviewAsync(false, _cts.Token);
        if (!Is(game.Id)) return (false, null);
        var row = BuildModRows().FirstOrDefault(r => r.Key.Equals(id, StringComparison.OrdinalIgnoreCase)
            || (id == "dxvk" && r.Key == "vkd3d") || (id == "dlss5" && r.Key == "dlss5rs"));
        if (row is null) return (false, L.T("It is not in the game folder any more."));
        if (row.Uninstall is null) return (false, row.NoUninstall ?? L.T("Uninstall it from its section"));
        await row.Uninstall();
        await ReadOverviewAsync(false, _cts.Token);
        GameFeed.RefreshMods(game.Id);
        OptiFeed.Changed();
        return (true, null);
    }

    internal static async Task UninstallAllForGameAsync(string gameId)
    {
        if (!Is(gameId)) Open(gameId);
        if (G is { } g && S is { } s) await UninstallAllAsync(g, s);
    }

    static async Task OverviewDoAsync(string action, string arg)
    {
        if (G is not { } g || S is not { } s) return;
        switch (action)
        {
            case "check":
                await ReadOverviewAsync(true, _cts.Token);
                break;
            case "openFolder":
                if (Target is { } dir) Shell.Open(dir);
                break;
            case "uninstallAll":
                await UninstallAllAsync(g, s);
                break;
            case "uninstallRow":
                {
                    var row = BuildModRows().FirstOrDefault(r => r.Key == arg);
                    if (row?.Uninstall is { } run) await run();
                    await ReadOverviewAsync(false, _cts.Token);
                    GameFeed.RefreshMods(g.Id);
                }
                break;
            case "fixProblem":
                {
                    var p = _problems.FirstOrDefault(x => x.Id == arg);
                    var target = Target;
                    if (p is null || target is null) break;
                    switch (p.Fix)
                    {
                        case ModFix.OpenTab when p.Tab is { } tab:
                            GameFeed.ShowTab(tab);
                            break;
                        case ModFix.ReinstallOpti:
                            GameFeed.ShowTab("opti/install");
                            await OptiFeed.ReinstallForGameAsync(g.Id);
                            break;
                        case ModFix.StopOptiLoadingReShade:
                            ModCheck.StopOptiLoadingReShade(s, target);
                            SettingsStore.Save();
                            App.Window?.ShowSuccess(L.T("OptiScaler no longer loads ReShade in this game."));
                            await ReadOverviewAsync(false, _cts.Token);
                            OptiFeed.Changed();
                            GameFeed.RefreshMods(g.Id);
                            break;
                    }
                }
                break;
            case "ignoreProblem":
                s.DismissedModProblems.Add(arg);
                SettingsStore.Save();
                Changed();
                GameFeed.RefreshMods(g.Id);
                break;
            case "showIgnored":
                s.DismissedModProblems.Clear();
                SettingsStore.Save();
                Changed();
                GameFeed.RefreshMods(g.Id);
                break;
        }
    }

    static async Task UninstallAllAsync(Game g, GameSettings s)
    {
        if (GameJobs.InTheWay(g.Id, g.Title)) return;
        if (GameSessions.IsActive(g.Id)) { App.Window?.ShowInfo(L.F("Close {0} first: its files are in use.", g.Title)); return; }
        await ReadOverviewAsync(false, _cts.Token);
        var all = BuildModRows();
        var mine = all.Where(r => r.ByHybrid && r.Uninstall is not null)
            .OrderBy(r => Array.IndexOf(RemovalOrder, r.Key) is var i and >= 0 ? i : RemovalOrder.Length).ToList();
        var others = all.Where(r => !mine.Contains(r)).Select(r => r.Name).Distinct().ToList();
        if (mine.Count == 0)
        {
            App.Window?.ShowInfo(others.Count > 0
                ? L.T("No mod here was installed by Hybrid Launcher: the ones in the folder were put in another way, so they stay.")
                : L.T("No mods in this game: it runs as it shipped."));
            return;
        }
        var names = string.Join(", ", mine.Select(r => r.Name).Distinct());
        var message = L.F("Takes out {0} and puts back every game file they replaced.", names)
            + (others.Count > 0 ? "\n\n" + L.F("Left as they are (not installed by Hybrid Launcher): {0}.", string.Join(", ", others)) : "");
        if (!await WebDialogs.ConfirmAsync(mine.Count == 1 ? L.T("Uninstall 1 mod?") : L.F("Uninstall {0} mods?", mine.Count), message, L.T("Uninstall all"), danger: true))
            return;
        var failed = new List<string>();
        ModState.UninstallingAll = true;
        try
        {
            foreach (var row in mine)
            {
                if (!Is(g.Id)) break;
                try { await row.Uninstall!(); }
                catch (Exception ex) { Log.Warn($"Web UninstallAll {row.Name}: {ex.Message}"); failed.Add(row.Name); }
            }
        }
        finally { ModState.UninstallingAll = false; }
        await ReadOverviewAsync(false, _cts.Token);
        var after = BuildModRows().Where(r => r.ByHybrid && r.Uninstall is not null).Select(r => r.Name).ToList();
        foreach (var n in after) if (!failed.Contains(n)) failed.Add(n);
        GameFeed.RefreshMods(g.Id);
        OptiFeed.Changed();
        if (failed.Count == 0) App.Window?.ShowSuccess(L.T("Every mod Hybrid Launcher installed is out, and the game's files are back."));
        else App.Window?.ShowError(L.T("Uninstall all"), L.F("Still in the game: {0}. Uninstall it from its section.", string.Join(", ", failed)));
    }

    // ---------- RenoDX ----------

    static async Task LoadRenoDxAsync(CancellationToken ct)
    {
        if (G is not { } g || S is not { } s) return;
        try
        {
            if (!_renoLoaded)
            {
                _renoMods = await RenoDx.GetModsAsync(ct: ct);
                _renoLoaded = true;
                _renoFailed = _renoMods.Count == 0;
            }
            if (!Is(g.Id) || ct.IsCancellationRequested) return;
            if (_renoGameId != g.Id)
            {
                var exe = GameScanner.EffectiveExe(g, s);
                _renoEngine = await Task.Run(() => RenoDx.DetectEngine(g.InstallDir, exe), ct);
                _renoGameId = g.Id;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { _renoFailed = true; Log.Warn($"Web RenoDX load: {ex.Message}"); }
        Changed();
    }

    static async Task<JsonNode?> RenoDxFeaturesAsync(string modName)
    {
        var mod = _renoMods.FirstOrDefault(m => m.Name == modName);
        if (mod is null) return null;
        RenoDxFeatures? f = null;
        try { f = await RenoDx.GetFeaturesAsync(mod, _cts.Token); }
        catch (Exception ex) { Log.Warn($"Web RenoDX features: {ex.Message}"); }
        if (f is null || f.Count == 0) return new JsonObject { ["empty"] = true };
        var sections = new JsonArray();
        foreach (var (sec, list) in f.Sections)
        {
            var items = new JsonArray();
            foreach (var x in list)
            {
                var tip = (x.Tooltip ?? "") + (x.Choices.Count > 0 ? (x.Tooltip is null ? "" : "\n") + L.T("Choices") + ": " + string.Join(", ", x.Choices) : "");
                items.Add((JsonNode)new JsonObject
                {
                    ["label"] = x.Choices.Count > 1 ? $"{x.Label}  ·  {x.Choices.Count}" : x.Label,
                    ["tip"] = tip.Length > 0 ? tip : null,
                });
            }
            sections.Add((JsonNode)new JsonObject { ["name"] = L.T(sec).ToUpperInvariant(), ["items"] = items });
        }
        return new JsonObject
        {
            ["empty"] = false,
            ["summary"] = L.N(f.Count, "{0} setting in ReShade's Add-ons tab (Home in game)", "{0} settings in ReShade's Add-ons tab (Home in game)")
                + (f.Updated is { } u ? "  ·  " + L.F("source updated {0:d MMM yyyy}", u) : "") + "  ·  " + L.T("snapshot version"),
            ["sourceUrl"] = f.SourceUrl,
            ["sections"] = sections,
        };
    }

    static JsonObject BuildRenoDx(Game g, GameSettings s, string? dir, bool busy)
    {
        bool? optiLoads = dir is null ? null : Core.Mods.ReShade.OptiLoadsReShade(dir);
        bool optiHere = dir is not null && File.Exists(Path.Combine(dir, "OptiScaler.ini"));
        var checks = new JsonArray();
        checks.Add((JsonNode)new JsonObject
        {
            ["ok"] = _reShade is not null && (!optiHere || optiLoads == true),
            ["title"] = _reShade is not null ? L.F("ReShade {0} is installed", _reShade.Version) : L.T("Needs ReShade with full add-on support"),
            ["detail"] = _reShade is null ? L.T("Install ReShade with Full add-on support in its section first.")
                : optiHere && optiLoads != true ? L.T("OptiScaler is in this folder too: click Load ReShade through OptiScaler in the ReShade section.")
                : L.T("RenoDX loads automatically when ReShade starts."),
            ["action"] = _reShade is null || (optiHere && optiLoads != true) ? "openReShadeAddon" : null,
            ["actionLabel"] = L.T("Open ReShade section"),
        });

        var exe = GameScanner.EffectiveExe(g, s);
        bool want64 = exe is null || RenoDx.Is64Bit(exe) != false;
        var rawHits = _renoMods.Count == 0 ? [] : RenoDx.Match(_renoMods, GameNames.PlainOrClean(GameNames.LookupName(g)), _renoEngine).Take(5).ToList();
        var shown = new List<RenoDxMatch>();
        foreach (var manualName in _renoManual)
            if (_renoMods.FirstOrDefault(m => m.Name == manualName) is { } mm && rawHits.All(h => h.Mod.Name != mm.Name))
                shown.Add(new RenoDxMatch(mm, L.T("Picked from the list"), 0));
        int hidden = 0;
        foreach (var h in rawHits)
        {
            if (s.HiddenModCards.Contains("renodx:" + h.Mod.Name)) hidden++;
            else shown.Add(h);
        }

        var cards = new JsonArray();
        foreach (var h in shown)
        {
            var m = h.Mod;
            var snap = m.Snapshot(want64);
            cards.Add((JsonNode)new JsonObject
            {
                ["name"] = m.Name,
                ["working"] = m.Working,
                ["status"] = m.Working ? L.T("Working") : L.T("In progress"),
                ["engine"] = m.Engine,
                ["engineTip"] = m.Engine is { } eng ? L.F("Made for every {0} game, not for this one: it may not work here or may not be needed.", AutoSetup.EngineName(eng)) : null,
                ["reason"] = h.Reason + (m.Maintainer.Length > 0 ? "  ·  " + L.F("by {0}", m.Maintainer) : ""),
                ["note"] = m.Note,
                ["snapLabel"] = snap is null ? null : L.F("Install snapshot ({0}-bit)", snap.Is32Bit ? "32" : "64"),
                ["nexus"] = m.Nexus?.Url,
                ["discord"] = m.Discord?.Url,
                ["hasFeatures"] = m.SourceDir is not null,
            });
        }
        var installed = new JsonArray();
        if (dir is not null)
            foreach (var f in RenoDx.Installed(dir))
            {
                var fn = Path.GetFileName(f);
                var from = s.RenoDxFiles.TryGetValue(fn, out var src) ? src : "";
                installed.Add((JsonNode)new JsonObject
                {
                    ["path"] = f,
                    ["name"] = fn,
                    ["detail"] = (from.Length > 0 ? from + "  ·  " : "") + DiskUsage.Format(new FileInfo(f).Length),
                });
            }
        var catalog = new JsonArray();
        foreach (var m in _renoMods) catalog.Add((JsonNode)JsonValue.Create(m.Name)!);

        return new JsonObject
        {
            ["loaded"] = _renoLoaded,
            ["failed"] = _renoFailed,
            ["wikiUrl"] = RenoDx.WikiPage,
            ["engine"] = _renoEngine,
            ["checks"] = checks,
            ["cards"] = cards,
            ["hidden"] = hidden,
            ["installed"] = installed,
            ["catalog"] = catalog,
            ["busy"] = busy,
            ["notify"] = new JsonObject
            {
                ["on"] = s.ModNotify.RenoDx,
                ["text"] = L.F("A Windows notification when a newer RenoDX snapshot comes out, for {0} only.", g.Title),
            },
        };
    }

    static async Task RenoDxDoAsync(string action, string arg)
    {
        if (G is not { } g || S is not { } s) return;
        switch (action)
        {
            case "notify":
                await ModUpdates.SetFollowedAsync(AppState.Settings, g, ModUpdates.RenoDxKind, arg == "on", CancellationToken.None);
                SettingsStore.Save();
                App.Window?.ModFollowChanged();
                Changed();
                break;
            case "openWiki": GameLauncher.OpenUri(RenoDx.WikiPage); break;
            case "openUrl": if (arg.Length > 0) GameLauncher.OpenUri(arg); break;
            case "openNexus":
                if (arg.Length > 0)
                {
                    GameLauncher.OpenUri(arg);
                    App.Window?.ShowInfo(L.T("Download it on Nexus Mods (Manual download), then click Install a downloaded file…"));
                }
                break;
            case "hideCard":
                s.HiddenModCards.Add("renodx:" + arg);
                SettingsStore.Save();
                Changed();
                break;
            case "unhideAll":
                s.HiddenModCards.RemoveWhere(k => k.StartsWith("renodx:", StringComparison.OrdinalIgnoreCase));
                SettingsStore.Save();
                Changed();
                break;
            case "pickMod":
                s.HiddenModCards.Remove("renodx:" + arg);
                _renoManual.Add(arg);
                Changed();
                break;
            case "installSnap":
                {
                    if (GameJobs.Busy(g.Id)) break;
                    var dir = Target;
                    if (dir is null) { App.Window?.ShowError(L.T("No game exe"), L.T("Pick the game exe first (the gear beside Play → Change game exe).")); break; }
                    if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var mod = _renoMods.FirstOrDefault(m => m.Name == arg);
                    var exe = GameScanner.EffectiveExe(g, s);
                    bool want64 = exe is null || RenoDx.Is64Bit(exe) != false;
                    if (mod?.Snapshot(want64) is not { } snap) break;
                    var job = GameJobs.TryStart(g.Id, g.Title, "renodx", "RenoDX");
                    if (job is null) break;
                    Changed();
                    try
                    {
                        var path = await RenoDx.InstallSnapshotAsync(snap, dir, new Progress<double>(p => GameJobs.Report(job, p)), job.Token);
                        s.RenoDxFiles[Path.GetFileName(path)] = "snapshot " + DateTime.Now.ToString("d MMM yyyy");
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(L.F("{0} installed. Start the game and press Home for its settings.", Path.GetFileName(path)));
                    }
                    catch (OperationCanceledException) { }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not install the mod"), ex.Message, ex); }
                    finally { GameJobs.End(job); RefreshAll(); GameFeed.RefreshMods(g.Id); }
                }
                break;
            case "installFile":
                {
                    if (GameJobs.Busy(g.Id)) break;
                    var dir = Target;
                    if (dir is null) { App.Window?.ShowError(L.T("No game exe"), L.T("Pick the game exe first (the gear beside Play → Change game exe).")); break; }
                    var file = await Pickers.PickFileAsync(App.Window, ".addon64", ".addon32", ".zip", ".7z", ".rar");
                    if (file is null) break;
                    if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var job = GameJobs.TryStart(g.Id, g.Title, "renodx", "RenoDX");
                    if (job is null) break;
                    try
                    {
                        var added = await RenoDx.InstallFromFileAsync(file, dir, job.Token);
                        foreach (var a in added) s.RenoDxFiles[a] = Path.GetFileName(file);
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(L.F("Installed {0}.", string.Join(", ", added)));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not install the file"), ex.Message, ex); }
                    finally { GameJobs.End(job); RefreshAll(); GameFeed.RefreshMods(g.Id); }
                }
                break;
            case "removeFile":
                if (Target is { } rd && File.Exists(arg))
                {
                    if (OptiInstaller.RunningGameProcess(rd) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var fn = Path.GetFileName(arg);
                    if (!await WebDialogs.ConfirmAsync(L.F("Remove {0}?", fn), L.F("Deletes {0} from {1}.", fn, rd), L.T("Remove"), danger: true)) break;
                    try { File.Delete(arg); s.RenoDxFiles.Remove(fn); SettingsStore.Save(); }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not remove the file"), ex.Message, ex); }
                    RefreshAll();
                    GameFeed.RefreshMods(g.Id);
                }
                break;
        }
    }

    static async Task RemoveAllRenoDxAsync()
    {
        if (S is not { } s || Target is not { } dir) return;
        var files = RenoDx.Installed(dir);
        if (files.Count == 0) return;
        if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); return; }
        var names = string.Join(", ", files.Select(Path.GetFileName));
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.T("Remove RenoDX from this game?"), L.F("Deletes {0} from\n{1}", names, dir), L.T("Remove"), danger: true))
            return;
        try
        {
            foreach (var f in files) { File.Delete(f); s.RenoDxFiles.Remove(Path.GetFileName(f)); }
            SettingsStore.Save();
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not remove the files"), ex.Message, ex); }
        RefreshAll();
        if (G is { } g) GameFeed.RefreshMods(g.Id);
    }

    // ---------- Luma ----------

    static async Task LoadLumaAsync(CancellationToken ct)
    {
        if (G is not { } g) return;
        try
        {
            if (!_lumaLoaded)
            {
                var modsTask = Luma.GetModsAsync(ct: ct);
                var buildsTask = Luma.GetBuildsAsync(ct: ct);
                await Task.WhenAll(modsTask, buildsTask);
                _lumaMods = modsTask.Result;
                _lumaBuilds = buildsTask.Result;
                _lumaLoaded = true;
                _lumaFailed = _lumaMods.Count == 0;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { _lumaFailed = true; Log.Warn($"Web Luma load: {ex.Message}"); }
        Changed();
    }

    static JsonObject BuildLuma(Game g, GameSettings s, string? dir, bool busy)
    {
        var checks = new JsonArray();
        if (dir is null)
            checks.Add((JsonNode)new JsonObject { ["ok"] = false, ["title"] = L.T("No game folder"), ["detail"] = L.T("Pick the game exe first (the gear beside Play → Change game exe).") });
        else
        {
            var luma = s.Luma;
            var files = Luma.Installed(dir);
            bool opti = File.Exists(Path.Combine(dir, "OptiScaler.ini"));
            checks.Add((JsonNode)new JsonObject
            {
                ["ok"] = luma is not null || files.Count > 0,
                ["title"] = luma is not null ? L.F("{0} is installed ({1}, {2})", luma.Mod, luma.Asset.Replace(".zip", ""), luma.Release.Replace("latest-", "build "))
                    : files.Count > 0 ? L.T("Luma files are in the folder (not installed by Hybrid Launcher)")
                    : L.T("Luma is not installed in this game"),
                ["detail"] = luma is not null ? L.F("{0} files, installed {1:d MMM yyyy, HH:mm}", luma.Files.Count, luma.InstalledAt) : null,
            });
            checks.Add((JsonNode)new JsonObject
            {
                ["ok"] = true,
                ["title"] = opti ? L.T("OptiScaler is here: Luma's ReShade goes in as ReShade64.dll and OptiScaler loads it") : L.T("No OptiScaler here: Luma's ReShade loads as dxgi.dll"),
                ["detail"] = opti ? L.T("Pick one upscaler: Luma's own DLSS, or OptiScaler's (then leave Luma's off in its settings).") : null,
            });
        }

        var exe = GameScanner.EffectiveExe(g, s);
        bool want32 = exe is not null && RenoDx.Is64Bit(exe) == false;
        var rawHits = _lumaMods.Count == 0 ? [] : Luma.Match(_lumaMods, GameNames.PlainOrClean(GameNames.LookupName(g)), _renoEngine).Take(5).ToList();
        var shown = new List<LumaMatch>();
        foreach (var mn in _lumaManual)
            if (_lumaMods.FirstOrDefault(m => m.Name == mn) is { } mm && rawHits.All(h => h.Mod.Name != mm.Name))
                shown.Add(new LumaMatch(mm, L.T("Picked from the list"), 0));
        int hidden = 0;
        foreach (var h in rawHits)
        {
            if (s.HiddenModCards.Contains("luma:" + h.Mod.Name)) hidden++;
            else shown.Add(h);
        }

        var cards = new JsonArray();
        foreach (var h in shown)
        {
            var m = h.Mod;
            var versions = Luma.Versions(m, _lumaBuilds, want32);
            var vArr = new JsonArray();
            for (int i = 0; i < versions.Count; i++)
            {
                var v = versions[i];
                var hint = v.Test ? L.T("Test build: newer fixes, less tested. Go back to the stable one if something breaks.")
                    : i == 0 ? L.F("Recommended: the newest stable build{0}.", want32 ? " " + L.T("(32-bit, like the game)") : "")
                    : L.T("An older build: for when a newer one misbehaves in this game.");
                vArr.Add((JsonNode)new JsonObject
                {
                    ["url"] = v.Url,
                    ["label"] = v.Display + $"  ·  {DiskUsage.Format(v.Size)}",
                    ["hint"] = hint,
                });
            }
            var featArr = new JsonArray();
            foreach (var f in m.Features) featArr.Add((JsonNode)JsonValue.Create(f)!);
            bool mine = s.Luma?.Mod == m.Name;
            cards.Add((JsonNode)new JsonObject
            {
                ["name"] = m.Name,
                ["status"] = m.Status switch { LumaStatus.Working => L.T("Working"), LumaStatus.InProgress => L.T("In progress"), _ => L.T("Planned") },
                ["tone"] = m.Status switch { LumaStatus.Working => "good", LumaStatus.InProgress => "partial", _ => "unknown" },
                ["moreComing"] = m.MoreComing,
                ["engine"] = m.Engine,
                ["reason"] = h.Reason + (m.Author.Length > 0 ? "  ·  " + L.F("by {0}", m.Author) : ""),
                ["notes"] = m.Notes,
                ["features"] = featArr,
                ["testedNote"] = m.Engine is not null && m.Tested.Count > 0 ? L.F("Tested with {0} Unreal Engine games; games that need it start with -dx11.", m.Tested.Count) : null,
                ["versions"] = vArr,
                ["mine"] = mine,
                ["installLabel"] = mine ? L.T("Reinstall / change version") : s.Luma is not null ? L.T("Install (replaces the other Luma mod)") : L.T("Install"),
                ["nexus"] = m.Nexus?.Url,
                ["otherLabel"] = m.Other?.Kind,
                ["otherUrl"] = m.Other?.Url,
            });
        }
        var catalog = new JsonArray();
        foreach (var m in _lumaMods) catalog.Add((JsonNode)JsonValue.Create(m.Name)!);
        var lumaCompact = _lumaLoaded && !_lumaFailed && shown.Count == 0 && hidden == 0 && s.Luma is null && (dir is null || Luma.Installed(dir).Count == 0)
            ? L.F("No Luma mod is listed for {0} yet.", g.Title)
            : null;
        string? lumaUpdate = null;
        if (s.Luma is { } ls && shown.FirstOrDefault(h => h.Mod.Name == ls.Mod) is { } lm)
        {
            var lv = Luma.Versions(lm.Mod, _lumaBuilds, want32).FirstOrDefault(v => !v.Test);
            if (lv is not null && ModUpdates.IsLumaNewer(ls.Release, lv.Build.Tag))
                lumaUpdate = lv.Build.Tag.Replace("latest-", "build ");
        }

        return new JsonObject
        {
            ["loaded"] = _lumaLoaded,
            ["failed"] = _lumaFailed,
            ["wikiUrl"] = Luma.WikiPage,
            ["compactReason"] = lumaCompact,
            ["checks"] = checks,
            ["cards"] = cards,
            ["hidden"] = hidden,
            ["catalog"] = catalog,
            ["busy"] = busy,
            ["updateAvailable"] = lumaUpdate,
            ["notify"] = new JsonObject
            {
                ["on"] = s.ModNotify.Luma,
                ["text"] = L.F("A Windows notification when a new Luma build comes out for {0}.", g.Title),
            },
        };
    }

    static async Task LumaDoAsync(string action, string arg, string extra)
    {
        if (G is not { } g || S is not { } s) return;
        switch (action)
        {
            case "notify":
                await ModUpdates.SetFollowedAsync(AppState.Settings, g, ModUpdates.LumaKind, arg == "on", CancellationToken.None);
                SettingsStore.Save();
                App.Window?.ModFollowChanged();
                Changed();
                break;
            case "hideCard":
                s.HiddenModCards.Add("luma:" + arg);
                SettingsStore.Save();
                Changed();
                break;
            case "unhideAll":
                s.HiddenModCards.RemoveWhere(k => k.StartsWith("luma:", StringComparison.OrdinalIgnoreCase));
                SettingsStore.Save();
                Changed();
                break;
            case "pickMod":
                s.HiddenModCards.Remove("luma:" + arg);
                _lumaManual.Add(arg);
                Changed();
                break;
            case "install":
                {
                    if (GameJobs.Busy(g.Id)) break;
                    var dir = Target;
                    if (dir is null) { App.Window?.ShowError(L.T("No game exe"), L.T("Pick the game exe first (the gear beside Play → Change game exe).")); break; }
                    if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var mod = _lumaMods.FirstOrDefault(m => m.Name == arg);
                    var exe = GameScanner.EffectiveExe(g, s);
                    bool want32 = exe is not null && RenoDx.Is64Bit(exe) == false;
                    var ver = mod is null ? null : Luma.Versions(mod, _lumaBuilds, want32).FirstOrDefault(v => v.Url == extra);
                    if (mod is null || ver is null) break;
                    bool opti = File.Exists(Path.Combine(dir, "OptiScaler.ini"));
                    if (await ModBackups.DecideAsync("Luma", g.Title) is not { } backup) break;
                    var reshade = Core.Mods.ReShade.Detect(dir);
                    if (reshade is not null && s.Luma is null && !await WebDialogs.ConfirmAsync(L.T("ReShade is already in this game"),
                            backup
                                ? L.F("Luma brings its own ReShade with add-on support and replaces {0} (Hybrid Launcher keeps a backup and puts it back when you uninstall Luma). Your ReShade presets and shaders stay.", reshade.FileName)
                                : L.F("Luma brings its own ReShade with add-on support and replaces {0}, without a backup (as chosen in Settings → Features). Your ReShade presets and shaders stay.", reshade.FileName),
                            L.T("Install Luma")))
                        break;
                    var job = GameJobs.TryStart(g.Id, g.Title, "luma", "Luma");
                    if (job is null) break;
                    Changed();
                    try
                    {
                        var state = await Luma.InstallAsync(mod, ver, dir, opti, s.Luma, new Progress<double>(p => GameJobs.Report(job, p)), job.Token, backup);
                        s.Luma = state;
                        if (opti) s.IniOverrides["Plugins/LoadReshade"] = "true";
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(L.F("{0} installed. Start the game and press Home for Luma's settings.", mod.Name));
                        OptiFeed.Changed();
                    }
                    catch (OperationCanceledException) { }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not install Luma"), ex.Message, ex); }
                    finally { GameJobs.End(job); RefreshAll(); GameFeed.RefreshMods(g.Id); }
                }
                break;
            case "uninstall":
                await UninstallLumaAsync();
                RefreshAll();
                GameFeed.RefreshMods(g.Id);
                break;
        }
    }

    static async Task UninstallLumaAsync()
    {
        if (G is not { } g || S is not { } s) return;
        var state = s.Luma;
        var dir = Target;
        if (state is null || dir is null || GameJobs.Busy(g.Id)) return;
        if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); return; }
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.F("Uninstall {0}?", state.Mod),
                L.F("Removes the {0} files Luma added and puts back the {1} file(s) it replaced.", state.Files.Count, state.Backups.Count), L.T("Uninstall"), danger: true))
            return;
        var job = GameJobs.TryStart(g.Id, g.Title, "luma", "Luma");
        if (job is null) return;
        try
        {
            var problems = await Task.Run(() => Luma.Uninstall(state, dir));
            s.Luma = null;
            if (state.ThroughOpti && !File.Exists(Path.Combine(dir, Core.Mods.ReShade.OptiDllName))) s.IniOverrides.Remove("Plugins/LoadReshade");
            SettingsStore.Save();
            if (problems.Count > 0) App.Window?.ShowError(L.T("Luma removed, with problems"), string.Join("\n", problems));
            else App.Window?.ShowSuccess(L.F("{0} removed and the folder put back as it was.", state.Mod));
            OptiFeed.Changed();
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not uninstall Luma"), ex.Message, ex); }
        finally { GameJobs.End(job); }
    }

    // ---------- payload ----------

    static JsonObject Build()
    {
        var g = G!;
        var s = S!;
        var dir = Target;
        bool busy = GameJobs.Busy(g.Id);
        var job = GameJobs.For(g.Id);

        var rows = _readDir is null ? [] : BuildModRows();
        var openProblems = _problems.Where(p => !s.DismissedModProblems.Contains(p.Id)).ToList();

        var modArr = new JsonArray();
        foreach (var r in rows)
        {
            bool broken = r.Problems.Count > 0 || r.Files.Any(f => f.Problem);
            var filesArr = new JsonArray();
            foreach (var f in r.Files)
                filesArr.Add((JsonNode)new JsonObject { ["file"] = f.File, ["what"] = f.What, ["version"] = f.Version, ["how"] = f.How, ["problem"] = f.Problem });
            modArr.Add((JsonNode)new JsonObject
            {
                ["key"] = r.Key,
                ["name"] = r.Name,
                ["tint"] = r.Tint,
                ["section"] = r.Section,
                ["version"] = r.Version,
                ["loaded"] = r.Loaded,
                ["byHybrid"] = r.ByHybrid,
                ["problemCount"] = r.Problems.Count,
                ["broken"] = broken,
                ["statusText"] = r.Problems.Count > 1 ? L.F("{0} problems", r.Problems.Count) : broken ? L.T("Problem") : L.T("OK"),
                ["canUninstall"] = r.Uninstall is not null && !busy,
                ["noUninstallTip"] = r.Uninstall is not null ? L.F("Uninstall {0}", r.Name) : r.NoUninstall ?? L.T("Uninstall it from its section"),
                ["files"] = filesArr,
            });
        }

        var probArr = new JsonArray();
        foreach (var p in openProblems)
            probArr.Add((JsonNode)new JsonObject
            {
                ["id"] = p.Id,
                ["title"] = p.Title,
                ["detail"] = p.Detail,
                ["fix"] = p.Fix != ModFix.None && p.FixLabel is { } lbl ? lbl : null,
            });

        var otherArr = new JsonArray();
        if (_readDir is not null)
            foreach (var f in _files.Where(f => f.Tab is null && !IsOtherMod(f)))
                otherArr.Add((JsonNode)new JsonObject { ["file"] = f.File, ["what"] = f.What, ["version"] = f.Version, ["how"] = f.How });

        string subtitle = _readDir is null
            ? _reading ? L.T("Reading the game folder…") : g.NotInstalled ? L.F("{0} is not installed: its mods show here once it is.", g.Title) : L.T("Pick the game exe first (the gear beside Play → Change game exe).")
            : rows.Count == 0 ? L.T("No mods in this game: it runs as it shipped.")
            : string.Join("  ·  ", new[]
            {
                rows.Count == 1 ? L.T("1 mod") : L.F("{0} mods", rows.Count),
                _files.Count == 1 ? L.T("1 file") : L.F("{0} files", _files.Count),
                openProblems.Count == 0 ? L.T("no conflicts") : openProblems.Count == 1 ? L.T("1 problem") : L.F("{0} problems", openProblems.Count),
            });

        return new JsonObject
        {
            ["id"] = g.Id,
            ["dir"] = dir,
            ["reading"] = _reading,
            ["subtitle"] = subtitle,
            ["checkedAt"] = _checkedAt == default ? "" : L.F("Checked at {0:HH:mm}", _checkedAt),
            ["canUninstallAll"] = rows.Any(r => r.ByHybrid && r.Uninstall is not null) && !busy,
            ["ignoredCount"] = _problems.Count - openProblems.Count,
            ["rows"] = modArr,
            ["problems"] = probArr,
            ["otherFiles"] = otherArr,
            ["job"] = job is null ? null : new JsonObject { ["kind"] = job.Kind, ["what"] = job.What, ["stage"] = job.Stage, ["fraction"] = job.Fraction },
            ["reshade"] = BuildReShade(g, s, dir, busy),
            ["renodx"] = BuildRenoDx(g, s, dir, busy),
            ["luma"] = BuildLuma(g, s, dir, busy),
            ["dxvk"] = BuildDxvk(g, s, dir, false, busy),
            ["vkd3d"] = BuildDxvk(g, s, dir, true, busy),
            ["dlss5"] = BuildDlss5(g, s, dir, busy),
        };
    }
}
