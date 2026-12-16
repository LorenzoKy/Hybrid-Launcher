using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Core.Ini;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The game page's Auto tab on the web ("auto" feed + "auto.*" commands): one-click setup plan (AutoSetup), facts chips,
/// per-mod pickers/switches, Install / Uninstall ticked / Uninstall all, live progress, and last run results.
/// </summary>
internal static class AutoFeed
{
    static string? _gameId;
    static bool _open;
    static CancellationTokenSource _cts = new();

    static AutoFacts? _facts;
    static AutoPlan? _plan;
    static AutoChoice _choice = new();
    static bool _details;
    static bool _dlss5Pending;
    static readonly HashSet<string> _remove = new(StringComparer.OrdinalIgnoreCase);

    static readonly List<(string Key, string Name)> _sources = [];
    static readonly Dictionary<string, List<OptiRelease>> _releases = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, string> _sourceErrors = new(StringComparer.OrdinalIgnoreCase);
    static OptiRelease? _optiRelease;

    static string? _modelVersion;
    static List<string> _rsVersions = [];
    static string? _rsVersion;

    static List<RenoDxMatch> _renoMatches = [];
    static List<RenoDxMod> _renoHits = [];
    static RenoDxMod? _renoDx;
    static string? _renoPick;

    static List<LumaMatch> _lumaMatches = [];
    static LumaMod? _luma;
    static string? _lumaPick;
    static List<LumaVersion> _lumaVersions = [];
    static LumaVersion? _lumaVersion;

    static UltraGame? _ultraGame;
    static List<UltraFile> _ultraFiles = [];
    static UltraFile? _ultraFile;

    static D3dVersion _d3d = D3dVersion.D3D11;
    static List<DxvkRelease> _dxvkReleases = [];
    static DxvkRelease? _dxvkRelease;

    static string _apiSource = "";
    static bool _hasWiki;
    static bool _running;
    static string _status = "";
    static double _progress = -1;
    static List<(string Id, string Name, bool Ok, string Text)> _results = [];

    static bool Is(string? id) => _gameId is not null && id is not null && id.Equals(_gameId, StringComparison.OrdinalIgnoreCase);
    static Game? G => _gameId is null ? null : AppState.Find(_gameId);
    static GameSettings? S => _gameId is null ? null : AppState.Settings.For(_gameId);
    static string? Target => G is { NotInstalled: false } g && S is { } s ? GameScanner.TargetDir(g, s) : null;

    public static void Register()
    {
        WebBridge.On("auto.open", a => { Open(WebBridge.Str(a, "id")); return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("auto.close", _ => { _open = false; return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("auto.do", async a => { await DoAsync(a); return null; });
        GameJobs.Progress += job =>
        {
            if (!_running || _gameId is null || !job.GameId.Equals(_gameId, StringComparison.OrdinalIgnoreCase)) return;
            _progress = job.Fraction;
            Changed();
        };
    }

    public static void Changed() => WebFeeds.Later("auto", Push);

    static void Push()
    {
        if (!_open || _gameId is null || G is null) return;
        try { WebFeeds.Send("auto", Build()); }
        catch (Exception ex) { Log.Error("Auto tab feed", ex); }
    }

    static void Open(string id)
    {
        if (string.IsNullOrEmpty(id) || AppState.Find(id) is null) return;
        _open = true;
        if (!Is(id))
        {
            var oldCts = _cts;
            _cts = new();
            try { oldCts.Cancel(); oldCts.Dispose(); } catch { }
            _gameId = id;
            _facts = null;
            _plan = null;
            _choice = new();
            _remove.Clear();
            _dlss5Pending = false;
            _optiRelease = null;
            _rsVersion = null;
            _renoDx = null;
            _renoPick = null;
            _luma = null;
            _lumaPick = null;
            _lumaVersion = null;
            _ultraGame = null;
            _ultraFile = null;
            _dxvkRelease = null;
            _results = [];
        }
        _ = LoadAsync();
        Push();
    }

    static async Task LoadAsync()
    {
        if (G is not { } game || S is not { } settings) return;
        var ct = _cts.Token;
        var dir = Target;
        _ = ReadModelAsync();
        if (dir is null || !Directory.Exists(dir))
        {
            _facts = null;
            _plan = null;
            Changed();
            return;
        }
        try
        {
            await LoadSourcesAsync(ct);
            var exe = GameScanner.EffectiveExe(game, settings);
            var appId = game.SteamAppId;
            var apiTask = GraphicsApi.GetAsync(game, exe, appId, ct);
            var wikiTask = CompatWiki.GetEntryAsync(GameNames.LookupName(game), ct);
            var renoTask = SafeList(() => RenoDx.GetModsAsync(ct: ct));
            var lumaTask = SafeList(() => Luma.GetModsAsync(ct: ct));
            var buildsTask = SafeList(() => Luma.GetBuildsAsync(ct: ct));
            var reshadeTask = SafeList(() => ReShade.GetVersionsAsync(ct: ct));
            var ultraTask = SafeList(() => UltraPlus.GetGamesAsync(ct: ct));
            var ultraFilesTask = SafeList(() => UltraPlus.GetModFilesAsync(ct: ct));
            var patcherTask = SafePatcher(dir, ct);

            var local = await Task.Run(() =>
            {
                bool is64 = exe is null || RenoDx.Is64Bit(exe) != false;
                var rs = ReShade.Detect(dir);
                var opti = OptiDetector.Detect(dir);
                return (
                    Is64: is64,
                    Files: AutoSetup.ReadFolder(dir, settings),
                    Opti: opti,
                    ReShade: rs,
                    Limited: rs is not null && ModCheck.LimitedAddons(rs.Path),
                    RenoDx: RenoDx.Installed(dir).Count > 0,
                    Luma: settings.Luma is not null || Luma.Installed(dir).Count > 0,
                    Layer: Dxvk.Detect(dir).Count > 0,
                    Nr: opti is not null && settings.Install is { } m && DlssNr.NeededBy(m),
                    Hdr: HardwareInfo.AnyHdrOn(),
                    Engine: RenoDx.DetectEngine(game.InstallDir, exe),
                    Tier: Dlss5.Detect().Tier
                );
            }, ct);
            if (!Is(game.Id) || ct.IsCancellationRequested) return;

            var apis = await apiTask;
            var d3d = Dxvk.FromApis(apis.Apis);
            _d3d = d3d.Count > 0 ? d3d[0] : D3dVersion.D3D11;
            _apiSource = apis.Source;
            var lookup = GameNames.PlainOrClean(GameNames.LookupName(game));

            static T? Done<T>(Task<T> t) => t.IsCompletedSuccessfully ? t.Result : default;
            void Make(bool reading)
            {
                var wiki = Done(wikiTask);
                _hasWiki = wiki is not null;
                var renoMods = Done(renoTask) ?? [];
                var lumaMods = Done(lumaTask) ?? [];
                var builds = Done(buildsTask) ?? [];
                _rsVersions = Done(reshadeTask) ?? [];
                var ultraGames = Done(ultraTask) ?? [];
                var ultraFiles = Done(ultraFilesTask) ?? [];

                _renoMatches = RenoDx.Match(renoMods, lookup, local.Engine).Take(5).ToList();
                _renoHits = _renoMatches.Select(h => h.Mod).ToList();
                _renoDx = _renoHits.FirstOrDefault(m => m.Name == _renoPick) ?? _renoHits.FirstOrDefault();
                var renoSnap = _renoDx?.Snapshot(local.Is64);
                bool renoFits = renoSnap is not null && renoSnap.Is32Bit != local.Is64;

                _lumaMatches = Luma.Match(lumaMods, lookup, local.Engine).Take(5).ToList();
                _luma = settings.Luma is { } lm ? lumaMods.FirstOrDefault(m => m.Name == lm.Mod) : null;
                _luma ??= _lumaMatches.FirstOrDefault(h => h.Mod.Name == _lumaPick)?.Mod ?? _lumaMatches.FirstOrDefault()?.Mod;
                _lumaVersions = _luma is null ? [] : Luma.Versions(_luma, builds, !local.Is64);
                _lumaVersion = _lumaVersion is { } lv && _lumaVersions.Contains(lv) ? lv : _lumaVersions.FirstOrDefault(v => !v.Test) ?? _lumaVersions.FirstOrDefault();
                if (_rsVersion is null || !_rsVersions.Contains(_rsVersion)) _rsVersion = _rsVersions.FirstOrDefault();

                _ultraGame = UltraPlus.Match(ultraGames, game.Name, game.InstallDir, exe).FirstOrDefault()?.Game;
                _ultraFiles = _ultraGame is null ? [] : UltraPlus.Versions(_ultraGame, ultraFiles, game.Store == GameStore.Xbox, betas: true);
                _ultraFile = _ultraFile is { } uf && _ultraFiles.Contains(uf) ? uf : _ultraFiles.FirstOrDefault(v => !v.Beta) ?? _ultraFiles.FirstOrDefault();

                bool nvidia = settings.Setup.Nvidia ?? File.Exists(Path.Combine(Environment.SystemDirectory, "nvapi64.dll"));
                string? dlss5Now = settings.DlssNrAmdReShade is not null ? AutoSetup.AmdReShade
                    : settings.Install?.DlssNrAmd is not null ? AutoSetup.Amd
                    : local.Opti is not null && local.Nr ? AutoSetup.F5 : null;
                _facts = new AutoFacts
                {
                    Is64 = local.Is64,
                    Apis = apis.Apis,
                    Nvidia = nvidia,
                    Dlss5Tier = local.Tier,
                    Hdr = local.Hdr,
                    Files = local.Files,
                    OptiFile = local.Opti is { } o ? Path.GetFileName(o.DllPath) : null,
                    OptiIsDlssNr = local.Nr,
                    OptiSourceNow = settings.Install is { } im ? AutoSetup.SourceKey(im.Channel, im.Channel == OptiChannel.Custom ? im.AssetName : im.Source) : null,
                    ReShade = local.ReShade,
                    ReShadeLimited = local.Limited,
                    RenoDxInstalled = local.RenoDx,
                    LumaInstalled = local.Luma,
                    Layer = local.Layer,
                    Dlss5Now = dlss5Now,
                    WikiFilename = WikiName(wiki?.Get("Filename")?.Text),
                    WikiSpoofing = AutoSetup.SpoofingFromWiki(wiki?.Get("Settings")?.Text),
                    OptiPatcher = Done(patcherTask),
                    SpoofingSet = settings.Setup.SpoofingSet ? settings.Setup.Spoofing : null,
                    RenoDx = _renoDx is null ? null : new AutoCandidate(_renoDx.Name, _renoDx.Working, renoFits, _renoDx.Engine,
                        _renoMatches.FirstOrDefault(h => ReferenceEquals(h.Mod, _renoDx))?.Score == 70),
                    Luma = _luma is null ? null : new AutoCandidate(_luma.Name, _luma.Status == LumaStatus.Working, _lumaVersion is not null, _luma.Engine,
                        _lumaMatches.FirstOrDefault(h => ReferenceEquals(h.Mod, _luma))?.Score == 80),
                    UltraFits = _ultraGame is not null && _ultraFiles.Count > 0,
                    UltraInstalled = settings.UltraPlus is not null,
                    Reading = reading,
                };
                Replan();
            }
            Make(reading: true);
            await Task.WhenAll(wikiTask, patcherTask, renoTask, lumaTask, buildsTask, reshadeTask, ultraTask, ultraFilesTask);
            if (!Is(game.Id) || ct.IsCancellationRequested) return;
            Make(reading: false);
            _ = LoadDxvkAsync(ct);
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web Auto tab load: {ex.Message}"); }
    }

    static async Task<bool?> SafePatcher(string dir, CancellationToken ct)
    {
        try { return await OptiPatcherSupport.IsSupportedAsync(dir, ct); } catch { return null; }
    }

    static async Task<List<T>> SafeList<T>(Func<Task<List<T>>> read)
    {
        try { return await read(); } catch { return []; }
    }

    static async Task ReadModelAsync()
    {
        try
        {
            var mv = await Task.Run(() => File.Exists(DlssNr.StoredPath) ? DlssNr.Version(DlssNr.StoredPath) : "");
            if (mv != _modelVersion) { _modelVersion = mv; Replan(); }
        }
        catch { _modelVersion = ""; }
    }

    static async Task LoadSourcesAsync(CancellationToken ct)
    {
        _sources.Clear();
        _sources.Add((AutoSetup.Stable, L.T("Stable")));
        _sources.Add((AutoSetup.Nightly, L.T("Nightly")));
        foreach (var f in OptiForks.All(AppState.Settings)) _sources.Add(("fork:" + f.Repo, f.Name.Length > 0 ? f.Name : f.Repo));
        try
        {
            foreach (var c in await CustomBuilds.ScanAsync(AppState.Settings, ct))
            {
                var k = "custom:" + c.Name;
                _sources.Add((k, L.F("Imported: {0}", c.Name)));
                _releases[k] = [c.ToRelease()];
            }
        }
        catch { }
    }

    static async Task LoadDxvkAsync(CancellationToken ct)
    {
        var flavors = _d3d == D3dVersion.D3D12 ? new[] { DxvkFlavor.Vkd3d } : [DxvkFlavor.Dxvk, DxvkFlavor.GplAsync];
        var all = new List<DxvkRelease>();
        foreach (var fl in flavors) all.AddRange((await SafeList(() => Dxvk.GetReleasesAsync(fl, ct: ct))).Take(6));
        _dxvkReleases = all;
        _dxvkRelease ??= all.FirstOrDefault();
        Changed();
    }

    static void Replan()
    {
        if (_facts is null) return;
        _plan = AutoSetup.Plan(_facts, _choice);
        if (_plan["dlss5"] is not { State: AutoState.Install }) _dlss5Pending = false;
        if (_plan["opti"] is { } opti && Tickable(opti)) _ = EnsureReleasesAsync(_plan.OptiSource);
        Changed();
    }

    static async Task EnsureReleasesAsync(string key)
    {
        if (_releases.TryGetValue(key, out var existing))
        {
            _optiRelease ??= existing.FirstOrDefault();
            return;
        }
        try
        {
            var list = key == AutoSetup.Stable ? await OptiReleases.GetAsync(OptiChannel.Stable, ct: _cts.Token)
                : key == AutoSetup.Nightly ? await OptiReleases.GetAsync(OptiChannel.Nightly, ct: _cts.Token)
                : key.StartsWith("fork:", StringComparison.OrdinalIgnoreCase) ? await OptiReleases.GetForkAsync(key[5..], ct: _cts.Token)
                : [];
            _sourceErrors.Remove(key);
            _releases[key] = list;
            if (_plan?.OptiSource == key) _optiRelease = list.FirstOrDefault();
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            _sourceErrors[key] = ex.Message;
            _releases[key] = [];
        }
        Changed();
    }

    static string? WikiName(string? text)
    {
        if (string.IsNullOrWhiteSpace(text)) return null;
        var m = Regex.Match(text, @"[A-Za-z0-9_]+\.(dll|asi)", RegexOptions.IgnoreCase);
        return m.Success ? m.Value.ToLowerInvariant() : null;
    }

    static bool In(AutoItem i) => i.State is AutoState.Installed or AutoState.Update;
    static bool Tickable(AutoItem i) => i.State is AutoState.Install or AutoState.Update || i.State == AutoState.Installed && i.Replaceable;

    static JsonObject Build()
    {
        var g = G!;
        var dir = Target;
        if (dir is null || !Directory.Exists(dir))
            return new JsonObject { ["id"] = g.Id, ["missingDir"] = true };

        var facts = new JsonArray();
        if (_facts is { } f)
        {
            void Chip(string text, string? tip = null, string tone = "neutral") => facts.Add((JsonNode)new JsonObject { ["text"] = text, ["tip"] = tip, ["tone"] = tone });
            Chip(f.Is64 ? L.T("64-bit") : L.T("32-bit"));
            Chip(f.Apis.Count > 0 ? string.Join(" / ", f.Apis) : L.T("Graphics API not known"),
                _apiSource.Length > 0 ? L.F("Graphics API from {0}.", L.T(_apiSource)) : null);
            Chip(f.Nvidia ? L.T("Nvidia card") : L.T("AMD / Intel card"));
            Chip(L.F("DLSS 5: {0}", Dlss5.TierName(f.Dlss5Tier)));
            Chip(f.Hdr ? L.T("HDR on") : L.T("HDR off"), L.T("RenoDX and Luma are picked when Windows HDR is on."), f.Hdr ? "good" : "neutral");
            if (f.OptiFile is not null) Chip("OptiScaler: " + f.OptiFile, null, "accent");
            if (f.ReShade is { } rs) Chip($"ReShade {rs.Version}", null, "accent");
            if (_hasWiki) Chip(L.T("On the OptiScaler wiki"), null, "good");
            if (f.OptiPatcher == true) Chip(L.T("OptiPatcher works"), null, "good");
        }

        var items = new JsonArray();
        var notHere = new JsonArray();
        if (_plan is { } p && _facts is { } fc)
        {
            foreach (var i in p.Items.Where(x => x.State != AutoState.NotPossible).OrderBy(x => x.Id == "opti" ? 0 : 1))
            {
                bool inGame = In(i);
                bool checkedState = inGame && !i.Replaceable ? _remove.Contains(i.Id) : i.Selected || i.State is AutoState.Covered || (i.Id == "dlss5" && _dlss5Pending);
                var pill = i.State switch
                {
                    AutoState.Installed => (L.T("Installed"), "good"),
                    AutoState.Update => (L.T("Replace"), "partial"),
                    AutoState.Covered => (L.T("Comes with another pick"), "good"),
                    _ when i.Locked => (L.T("Needed"), "accent"),
                    _ when i.Recommended => (L.T("Recommended"), "accent"),
                    _ => ((string?)null, (string?)null),
                };
                var optObj = BuildItemOptions(i, p, fc);
                var settingsArr = new JsonArray();
                if (_details && i.Acts) foreach (var st in i.Settings) settingsArr.Add((JsonNode)JsonValue.Create(st)!);
                string? genEngine = i.Id switch { "renodx" when !fc.RenoDxInstalled => _renoDx?.Engine, "luma" when !fc.LumaInstalled => _luma?.Engine, _ => null };
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = i.Id,
                    ["name"] = i.Name,
                    ["state"] = i.State.ToString(),
                    ["inGame"] = inGame,
                    ["checked"] = checkedState,
                    ["canTick"] = (inGame || i.CanTick) && !_running,
                    ["locked"] = i.Locked,
                    ["replaceable"] = i.Replaceable,
                    ["why"] = i.Why,
                    ["pill"] = pill.Item1,
                    ["pillTone"] = pill.Item2,
                    ["generic"] = genEngine is null ? null : AutoSetup.EngineName(genEngine),
                    ["target"] = i.Id switch { "opti" => "opti/install", "ultra" => "ultra", "dxvk" => Dxvk.Section(_d3d == D3dVersion.D3D12), _ => "mods/" + i.Id },
                    ["matchNote"] = i.Id is "renodx" or "luma" ? L.F("Matched by name from the {0} list, so it may be wrong. Checking it in Mods → {0} first is recommended.", i.Name) : null,
                    ["settings"] = settingsArr,
                    ["options"] = optObj,
                });
            }
            foreach (var nh in p.Items.Where(x => x.State == AutoState.NotPossible))
                notHere.Add((JsonNode)new JsonObject { ["name"] = nh.Name, ["why"] = nh.Why });
        }

        var resolved = new JsonArray();
        if (_plan is { } pl) foreach (var r in pl.Resolved) resolved.Add((JsonNode)JsonValue.Create(r)!);

        var resArr = new JsonArray();
        foreach (var r in _results)
            resArr.Add((JsonNode)new JsonObject
            {
                ["id"] = r.Id, ["name"] = r.Name, ["ok"] = r.Ok, ["text"] = r.Text,
                ["target"] = r.Id switch { "opti" => "opti/install", "ultra" => "ultra", "dxvk" => Dxvk.Section(_d3d == D3dVersion.D3D12), _ => "mods/" + r.Id },
            });

        int installCount = _plan?.Items.Count(i => i.Acts) ?? 0;
        int replaceCount = _plan?.Items.Count(i => i.Acts && i.State == AutoState.Update) ?? 0;
        int installOnlyCount = installCount - replaceCount;
        int removeCount = _plan is null ? 0 : _remove.Count(id => _plan[id] is { } ii && In(ii) && !ii.Replaceable);
        bool busy = _running || GameJobs.Busy(g.Id);
        bool optiWaiting = _plan?["opti"] is { Acts: true } && _optiRelease is null;
        string goLabel = installCount == 0 ? L.T("Nothing to install")
            : installOnlyCount == 0 ? (replaceCount == 1 ? L.T("Replace 1 mod") : L.F("Replace {0} mods", replaceCount))
            : replaceCount == 0 ? (installOnlyCount == 1 ? L.T("Install 1 mod") : L.F("Install {0} mods", installOnlyCount))
            : L.F("Install {0} · Replace {1}", installOnlyCount, replaceCount);

        return new JsonObject
        {
            ["id"] = g.Id,
            ["missingDir"] = false,
            ["reading"] = _facts?.Reading ?? true,
            ["facts"] = facts,
            ["apiNote"] = _apiSource.Length > 0 ? L.F("Graphics API from {0}.", L.T(_apiSource)) : null,
            ["items"] = items,
            ["notHere"] = notHere,
            ["resolved"] = resolved,
            ["details"] = _details,
            ["custom"] = _choice.Custom,
            ["running"] = _running,
            ["busy"] = busy,
            ["progress"] = _progress,
            ["status"] = _running ? _status : _dlss5Pending ? L.T("DLSS 5 is ticked: select its method, or untick it.")
                : installCount == 0 && _plan is not null && removeCount == 0 ? L.T("Nothing is ticked. Tick a mod to install it, or one that is in to put another build in its place.")
                : optiWaiting ? L.T("Reading OptiScaler's builds…") : "",
            ["canGo"] = installCount > 0 && !busy && !optiWaiting && !_dlss5Pending,
            ["goLabel"] = goLabel,
            ["canUninstall"] = removeCount > 0 && !busy,
            ["uninstallLabel"] = removeCount <= 1 ? L.T("Uninstall") : L.F("Uninstall {0} mods", removeCount),
            ["results"] = resArr,
        };
    }

    static JsonObject? BuildItemOptions(AutoItem item, AutoPlan plan, AutoFacts f)
    {
        switch (item.Id)
        {
            case "opti" when Tickable(item):
                {
                    var srcs = new JsonArray();
                    foreach (var (key, name) in _sources)
                        if (plan.AllowsSource(key)) srcs.Add((JsonNode)new JsonObject { ["key"] = key, ["name"] = name });
                    var vers = new JsonArray();
                    if (_releases.TryGetValue(plan.OptiSource, out var list))
                        for (int i = 0; i < list.Count; i++)
                            vers.Add((JsonNode)new JsonObject { ["tag"] = list[i].Tag, ["label"] = list[i].Display + (i == 0 ? "  ·  " + L.T("newest") : "") });
                    var dlls = new JsonArray();
                    dlls.Add((JsonNode)new JsonObject { ["value"] = "", ["label"] = L.F("Auto ({0})", plan.OptiDll) });
                    foreach (var n in AutoSetup.OptiNameChoices(f, f.UltraInstalled || _choice.Ultra == true))
                        dlls.Add((JsonNode)new JsonObject { ["value"] = n, ["label"] = n });
                    return new JsonObject
                    {
                        ["sources"] = srcs,
                        ["source"] = plan.OptiSource,
                        ["versions"] = vers,
                        ["version"] = _optiRelease?.Tag ?? "",
                        ["error"] = _sourceErrors.GetValueOrDefault(plan.OptiSource),
                        ["dlls"] = item.State == AutoState.Install ? dlls : null,
                        ["dll"] = _choice.OptiDll ?? "",
                        ["fixedWhy"] = plan.OptiSourceWhy,
                    };
                }
            case "dlss5":
                {
                    var ways = new JsonArray();
                    if (item.State == AutoState.Install)
                    {
                        var list = AutoSetup.Dlss5Ways(f.Dlss5Tier).ToList();
                        if (f.OptiFile is not null) list.Remove(AutoSetup.AmdReShade);
                        foreach (var w in list) ways.Add((JsonNode)new JsonObject { ["id"] = w, ["name"] = AutoSetup.Dlss5Name(w) });
                    }
                    return new JsonObject
                    {
                        ["ways"] = item.State == AutoState.Install ? ways : null,
                        ["way"] = _dlss5Pending ? "" : plan.Dlss5,
                        ["pending"] = _dlss5Pending,
                        ["modelText"] = _modelVersion is null ? L.T("Reading…") : _modelVersion.Length > 0 ? $"{DlssNr.FileName} {_modelVersion}" : L.T("Not chosen yet"),
                        ["hasModel"] = !string.IsNullOrEmpty(_modelVersion),
                    };
                }
            case "reshade" when Tickable(item):
                {
                    var vers = new JsonArray();
                    foreach (var v in _rsVersions) vers.Add((JsonNode)JsonValue.Create(v)!);
                    return new JsonObject
                    {
                        ["addon"] = plan.ReShadeAddon,
                        ["addonLocked"] = plan.ReShadeAddonNeeded,
                        ["versions"] = vers,
                        ["version"] = _rsVersion ?? "",
                    };
                }
            case "renodx" when (item.Acts || item.State == AutoState.Install) && _renoHits.Count > 1:
                {
                    var arr = new JsonArray();
                    foreach (var m in _renoHits)
                    {
                        var tested = _renoMatches.FirstOrDefault(h => ReferenceEquals(h.Mod, m))?.Score == 70;
                        var gTag = m.Engine is null ? "" : "  ·  " + (tested ? L.T("GENERIC, tried with this game") : L.T("GENERIC, not made for this game"));
                        arr.Add((JsonNode)new JsonObject { ["name"] = m.Name, ["label"] = m.Name + gTag + (m.Working ? "" : "  ·  " + L.T("in progress")) });
                    }
                    return new JsonObject { ["mods"] = arr, ["mod"] = _renoDx?.Name ?? "" };
                }
            case "luma" when item.Acts || item.State == AutoState.Install:
                {
                    var mods = new JsonArray();
                    if (_lumaMatches.Count > 1 && S?.Luma is null)
                        foreach (var h in _lumaMatches)
                        {
                            var m = h.Mod;
                            var gTag = m.Engine is null ? "" : "  ·  " + (h.Score == 80 ? L.T("GENERIC, tried with this game") : L.T("GENERIC, not made for this game"));
                            mods.Add((JsonNode)new JsonObject { ["name"] = m.Name, ["label"] = m.Name + gTag + (m.Status == LumaStatus.Working ? "" : "  ·  " + L.T("in progress")) });
                        }
                    var vers = new JsonArray();
                    if (Tickable(item))
                        foreach (var v in _lumaVersions) vers.Add((JsonNode)new JsonObject { ["url"] = v.Url, ["label"] = v.Display });
                    return new JsonObject { ["mods"] = mods, ["mod"] = _luma?.Name ?? "", ["versions"] = vers, ["version"] = _lumaVersion?.Url ?? "" };
                }
            case "ultra" when Tickable(item) && _ultraFiles.Count > 0:
                {
                    var vers = new JsonArray();
                    foreach (var v in _ultraFiles)
                        vers.Add((JsonNode)new JsonObject { ["file"] = v.FileName, ["label"] = $"v{v.Version}  ·  {v.Published:d MMM yyyy}" + (v.Beta ? "  ·  " + L.T("beta") : "") });
                    return new JsonObject { ["versions"] = vers, ["version"] = _ultraFile?.FileName ?? "" };
                }
            case "dxvk" when Tickable(item):
                {
                    var rels = new JsonArray();
                    foreach (var r in _dxvkReleases)
                        rels.Add((JsonNode)new JsonObject { ["key"] = $"{r.Flavor}:{r.Version}", ["label"] = $"{Dxvk.Name(r.Flavor)} {r.Version}" });
                    return new JsonObject { ["releases"] = rels, ["release"] = _dxvkRelease is null ? "" : $"{_dxvkRelease.Flavor}:{_dxvkRelease.Version}" };
                }
        }
        return null;
    }

    static async Task DoAsync(JsonObject a)
    {
        if (G is not { } g || S is not { } s) return;
        var action = WebBridge.Str(a, "action");
        var id = WebBridge.Str(a, "id");
        switch (action)
        {
            case "tick":
                if (_plan?[id] is { } item)
                {
                    bool on = WebBridge.Bool(a, "on");
                    if (In(item) && !item.Replaceable) { if (on) _remove.Add(id); else _remove.Remove(id); Changed(); break; }
                    switch (id)
                    {
                        case "dlss5":
                            _dlss5Pending = on;
                            if (!on && _plan.Dlss5 is { } was && was != AutoSetup.Off) { _choice.Dlss5 = AutoSetup.Off; _choice.OptiSource = null; _optiRelease = null; }
                            break;
                        case "opti": _choice.Opti = on; break;
                        case "reshade": _choice.ReShade = on; break;
                        case "renodx": _choice.RenoDx = on; if (on) _choice.Luma = false; break;
                        case "luma": _choice.Luma = on; if (on) _choice.RenoDx = false; break;
                        case "ultra": _choice.Ultra = on; break;
                        case "dxvk": _choice.Dxvk = on; break;
                    }
                    Replan();
                }
                break;
            case "details":
                _details = !_details;
                Changed();
                break;
            case "reset":
                _choice = new();
                _remove.Clear();
                _dlss5Pending = false;
                _optiRelease = null;
                Replan();
                break;
            case "clear":
                _remove.Clear();
                _dlss5Pending = false;
                _choice.Opti = false;
                _choice.ReShade = false;
                _choice.RenoDx = false;
                _choice.Luma = false;
                _choice.Ultra = false;
                _choice.Dxvk = false;
                _choice.Dlss5 = AutoSetup.Off;
                _optiRelease = null;
                Replan();
                break;
            case "pickModel":
                if (await ModsFeed.AutoPickDlssNrAsync()) await ReadModelAsync();
                break;
            case "optiSource":
                _choice.OptiSource = WebBridge.Str(a, "value");
                _optiRelease = null;
                Replan();
                break;
            case "optiVersion":
                if (_plan is not null && _releases.TryGetValue(_plan.OptiSource, out var olist))
                    _optiRelease = olist.FirstOrDefault(r => r.Tag == WebBridge.Str(a, "value"));
                Changed();
                break;
            case "optiDll":
                var dv = WebBridge.Str(a, "value");
                _choice.OptiDll = string.IsNullOrEmpty(dv) ? null : dv;
                Replan();
                break;
            case "dlss5Way":
                _dlss5Pending = false;
                _choice.Dlss5 = WebBridge.Str(a, "value");
                _choice.OptiSource = null;
                _optiRelease = null;
                Replan();
                break;
            case "rsAddon":
                _choice.ReShadeAddon = WebBridge.Bool(a, "on");
                Replan();
                break;
            case "rsVersion": _rsVersion = WebBridge.Str(a, "value"); Changed(); break;
            case "renoMod": _renoPick = WebBridge.Str(a, "value"); await LoadAsync(); break;
            case "lumaMod": _lumaPick = WebBridge.Str(a, "value"); _lumaVersion = null; await LoadAsync(); break;
            case "lumaVersion": _lumaVersion = _lumaVersions.FirstOrDefault(v => v.Url == WebBridge.Str(a, "value")); Changed(); break;
            case "ultraVersion": _ultraFile = _ultraFiles.FirstOrDefault(v => v.FileName == WebBridge.Str(a, "value")); Changed(); break;
            case "dxvkRelease":
                var parts = WebBridge.Str(a, "value").Split(':', 2);
                if (parts.Length == 2 && Enum.TryParse<DxvkFlavor>(parts[0], out var fl))
                    _dxvkRelease = _dxvkReleases.FirstOrDefault(r => r.Flavor == fl && r.Version == parts[1]);
                Changed();
                break;
            case "uninstallOne":
                {
                    var name = WebBridge.Str(a, "name");
                    var (done, why) = await ModsFeed.AutoUninstallAsync(g.Id, id);
                    if (!done && why is not null) App.Window?.ShowInfo(L.F("{0}: {1}", name, why));
                    await LoadAsync();
                }
                break;
            case "uninstallTicked":
                if (_plan is not null)
                {
                    foreach (var it in _remove.Select(rid => _plan[rid]).Where(x => x is not null && In(x!)).ToList())
                    {
                        var (done, why) = await ModsFeed.AutoUninstallAsync(g.Id, it!.Id);
                        if (!done && why is not null) App.Window?.ShowInfo(L.F("{0}: {1}", it.Name, why));
                    }
                    await LoadAsync();
                }
                break;
            case "refresh":
                await LoadAsync();
                break;
            case "importFolder":
                if (await OptiSourceImport.ImportFolderAsync() is { } cf)
                {
                    var key = "custom:" + cf.Name;
                    _releases[key] = [cf.ToRelease()];
                    _sourceErrors.Remove(key);
                    await LoadSourcesAsync(_cts.Token);
                    _choice.Opti = true;
                    _choice.OptiSource = key;
                    _optiRelease = _releases[key].FirstOrDefault();
                    Replan();
                }
                break;
            case "importArchive":
                if (await OptiSourceImport.ImportArchiveAsync() is { } ca)
                {
                    var key = "custom:" + ca.Name;
                    _releases[key] = [ca.ToRelease()];
                    _sourceErrors.Remove(key);
                    await LoadSourcesAsync(_cts.Token);
                    _choice.Opti = true;
                    _choice.OptiSource = key;
                    _optiRelease = _releases[key].FirstOrDefault();
                    Replan();
                }
                break;
            case "addFork":
                if (await OptiFeed.AddForkDialogAsync(_cts.Token, applyToOpti: false) is { } repo)
                {
                    var key = "fork:" + repo;
                    var rels = await OptiReleases.GetForkAsync(repo, force: false, ct: _cts.Token);
                    _releases[key] = rels;
                    _sourceErrors.Remove(key);
                    await LoadSourcesAsync(_cts.Token);
                    _choice.Opti = true;
                    _choice.OptiSource = key;
                    _optiRelease = rels.FirstOrDefault();
                    Replan();
                }
                break;
            case "uninstallAll":
                _running = true; Changed();
                try { await ModsFeed.UninstallAllForGameAsync(g.Id); }
                finally { _running = false; await LoadAsync(); }
                break;
            case "run":
                await RunAsync(g, s);
                break;
        }
    }

    static async Task RunAsync(Game g, GameSettings settings)
    {
        if (_running || _plan is not { } plan || _facts is not { } f) return;
        var dir = Target;
        if (dir is null || GameJobs.InTheWay(g.Id, g.Title)) return;
        if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); return; }
        if (!OptiInstaller.CanWrite(dir))
        {
            App.Window?.ShowError(L.T("The game folder is protected"), L.T("Hybrid Launcher cannot write there without administrator rights. Install OptiScaler from its tab once to restart as administrator, then come back."));
            return;
        }

        var item = (string key) => plan[key]!;
        var optiRelease = _optiRelease;
        var steps = new List<(string Id, string Name, Func<Task<(bool Ok, string Text)>> Run)>();
        if (item("dxvk").Acts) steps.Add(("dxvk", "DXVK", () => InstallDxvkAsync(g, settings, dir)));
        if (plan.OptiRename is { } rename && item("ultra").Acts)
            steps.Add(("opti", L.T("OptiScaler's file name"), async () => await OptiFeed.AutoRenameAsync(g.Id, rename) ? (true, L.F("Now {0}", rename)) : (false, L.T("Not renamed"))));
        if (item("ultra").Acts) steps.Add(("ultra", "Ultra+", () => InstallUltraAsync(g, settings)));
        bool dlss5 = item("dlss5").Acts;
        if (dlss5 && plan.Dlss5 is AutoSetup.Amd or AutoSetup.AmdReShade)
            steps.Add(("dlss5", L.T("DLSS 5 package"), async () => await ModsFeed.AutoPrepareAmdAsync(g.Id) ? (true, L.T("DLSSNR-AMD prepared")) : (false, L.T("Not prepared: DLSS 5 is skipped"))));
        if (item("opti").Acts)
            steps.Add(("opti", "OptiScaler", async () =>
            {
                if (optiRelease is null) return (false, L.T("No build picked"));
                if (dlss5 && plan.Dlss5 == AutoSetup.F5) settings.Dlss5Method = Dlss5.F5;
                if (dlss5 && plan.Dlss5 == AutoSetup.Amd && DlssNrAmd.Stage() is not null) settings.Dlss5Method = Dlss5.Amd;
                bool ok = await InstallOptiAsync(g, settings, plan, dir, optiRelease);
                return ok ? (true, L.F("{0} in as {1}", settings.Install?.DisplayVersion ?? optiRelease.Tag, settings.Install?.DllName ?? plan.OptiDll)) : (false, L.T("Not installed (see the message above)"));
            }));
        if (dlss5)
            steps.Add(("dlss5", "DLSS 5", async () =>
            {
                switch (plan.Dlss5)
                {
                    case AutoSetup.F5:
                        if (settings.Install is not { } m || !DlssNr.NeededBy(m)) return (false, L.T("The F5 build is not in"));
                        await ModsFeed.AutoFinishF5Async(g.Id);
                        return (true, AutoSetup.Dlss5Name(plan.Dlss5));
                    case AutoSetup.Amd:
                        if (DlssNrAmd.Stage() is null) return (false, L.T("DLSSNR-AMD is not prepared"));
                        return settings.Install?.DlssNrAmd is not null || await ModsFeed.AutoPutAmdAsync(g.Id)
                            ? (true, AutoSetup.Dlss5Name(plan.Dlss5))
                            : (false, L.T("Not laid over OptiScaler (see the message above)"));
                    case AutoSetup.AmdReShade:
                        if (DlssNrAmd.Stage() is null) return (false, L.T("DLSSNR-AMD is not prepared"));
                        settings.Dlss5AmdWay = "reshade";
                        return await ModsFeed.AutoPutAmdReShadeAsync(g.Id)
                            ? (true, AutoSetup.Dlss5Name(plan.Dlss5))
                            : (false, L.T("Not put in (see the message above)"));
                }
                return (false, "");
            }));
        if (item("reshade").Acts)
            steps.Add(("reshade", "ReShade", async () =>
            {
                bool optiNow = OptiDetector.Detect(dir) is not null;
                if (plan.ReShadeThroughOpti && !optiNow) return (false, L.T("Skipped: it was to be loaded by OptiScaler, which did not go in"));
                return (true, await InstallReShadeAsync(g, settings, plan, f, dir));
            }));
        if (item("renodx").Acts) steps.Add(("renodx", "RenoDX", async () => (true, await InstallRenoDxAsync(g, settings, f, dir))));
        if (item("luma").Acts) steps.Add(("luma", "Luma", async () => (true, await InstallLumaAsync(g, settings, dir))));

        _running = true;
        _results = [];
        var results = new List<(string Id, string Name, bool Ok, string Text)>();
        try
        {
            int n = 0;
            foreach (var (stepId, name, run) in steps)
            {
                n++;
                _status = L.F("{0} of {1}: {2}…", n, steps.Count, name);
                _progress = -1;
                Changed();
                try
                {
                    var (ok, text) = await run();
                    results.Add((stepId, name, ok, text));
                }
                catch (OperationCanceledException) { results.Add((stepId, name, false, L.T("Cancelled"))); break; }
                catch (Exception ex) { Log.Error($"Web Auto tab: {name} failed", ex); results.Add((stepId, name, false, ex.Message)); }
            }
            SettingsStore.Save();
            int failed = results.Count(r => !r.Ok);
            if (failed == 0) App.Window?.ShowSuccess(L.F("Done: {0} set up in {1}.", string.Join(", ", results.Select(r => r.Name)), g.Title));
            else App.Window?.ShowError(L.T("Some mods did not go in"), string.Join("\n", results.Where(r => !r.Ok).Select(r => $"{r.Name}: {r.Text}")));
        }
        finally
        {
            _running = false;
            _status = "";
            _progress = -1;
            _results = results;
            _choice.Opti = _choice.ReShade = _choice.RenoDx = _choice.Luma = _choice.Ultra = _choice.Dxvk = null;
            _choice.Dlss5 = null;
            _choice.OptiDll = null;
            OptiFeed.Changed();
            GameFeed.RefreshMods(g.Id);
            await LoadAsync();
        }
    }

    static async Task<bool> InstallOptiAsync(Game g, GameSettings settings, AutoPlan plan, string dir, OptiRelease release)
    {
        if (plan.MoveReShadeFirst is { } from)
        {
            var src = Path.Combine(dir, from);
            var dest = Path.Combine(dir, ReShade.OptiDllName);
            if (File.Exists(src) && ReShade.IsReShade(src))
            {
                if (File.Exists(dest) && ReShade.IsReShade(dest)) File.Delete(dest);
                if (!File.Exists(dest))
                {
                    File.Move(src, dest);
                    settings.ReShade.RenamedFrom = from;
                    settings.ReShade.RestoredFromBackup = false;
                }
            }
        }
        if (plan.ReShadeThroughOpti || plan.MoveReShadeFirst is not null || ReShade.Detect(dir) is { LoadedByOpti: true })
            settings.IniOverrides[ReShade.IniKey] = "true";
        SettingsStore.Save();
        return await OptiFeed.AutoInstallAsync(g.Id, release, plan.OptiDll, plan.Spoofing);
    }

    static async Task<string> InstallReShadeAsync(Game g, GameSettings s, AutoPlan plan, AutoFacts f, string dir)
    {
        var job = GameJobs.TryStart(g.Id, g.Title, "reshade", "ReShade") ?? throw new InvalidOperationException(L.T("Another install is running in this game."));
        try
        {
            var version = await ReShade.InstallDirectAsync(dir, plan.ReShadeDll, plan.ReShadeAddon, f.Is64, new Progress<double>(p => GameJobs.Report(job, p)), job.Token, _rsVersion);
            s.ReShade.Placed = plan.ReShadeDll;
            s.ReShade.Addon = plan.ReShadeAddon;
            s.ReShade.InstallerVersion = version;
            s.ReShade.RenamedFrom = null;
            s.ReShade.RestoredFromBackup = false;
            if (plan.ReShadeThroughOpti)
            {
                s.IniOverrides[ReShade.IniKey] = "true";
                var ini = Path.Combine(dir, "OptiScaler.ini");
                if (File.Exists(ini)) { var doc = IniDocument.Load(ini); if (doc.Set(ReShade.IniKey, "true")) doc.Save(); }
            }
            SettingsStore.Save();
            return plan.ReShadeThroughOpti ? L.F("ReShade {0} in as {1}, loaded by OptiScaler", version, plan.ReShadeDll) : L.F("ReShade {0} in as {1}", version, plan.ReShadeDll);
        }
        finally { GameJobs.End(job); }
    }

    static async Task<string> InstallRenoDxAsync(Game g, GameSettings s, AutoFacts f, string dir)
    {
        var link = _renoDx?.Snapshot(f.Is64) ?? throw new InvalidOperationException(L.T("The RenoDX mod has no direct download."));
        var job = GameJobs.TryStart(g.Id, g.Title, "renodx", "RenoDX") ?? throw new InvalidOperationException(L.T("Another install is running in this game."));
        try
        {
            var path = await RenoDx.InstallSnapshotAsync(link, dir, new Progress<double>(p => GameJobs.Report(job, p)), job.Token);
            s.RenoDxFiles[Path.GetFileName(path)] = "snapshot " + DateTime.Now.ToString("d MMM yyyy");
            SettingsStore.Save();
            return L.F("{0} in", Path.GetFileName(path));
        }
        finally { GameJobs.End(job); }
    }

    static async Task<string> InstallLumaAsync(Game g, GameSettings s, string dir)
    {
        if (_luma is not { } mod || _lumaVersion is not { } version) throw new InvalidOperationException(L.T("No Luma build to install."));
        if (await ModBackups.DecideAsync("Luma", g.Title) is not { } backup) throw new OperationCanceledException();
        bool opti = File.Exists(Path.Combine(dir, "OptiScaler.ini"));
        var job = GameJobs.TryStart(g.Id, g.Title, "luma", "Luma") ?? throw new InvalidOperationException(L.T("Another install is running in this game."));
        try
        {
            var state = await Luma.InstallAsync(mod, version, dir, opti, s.Luma, new Progress<double>(p => GameJobs.Report(job, p)), job.Token, backup);
            s.Luma = state;
            if (opti) s.IniOverrides[ReShade.IniKey] = "true";
            SettingsStore.Save();
            return L.F("{0} in ({1})", mod.Name, version.Display);
        }
        finally { GameJobs.End(job); }
    }

    static async Task<(bool, string)> InstallUltraAsync(Game g, GameSettings s)
    {
        if (_ultraGame is not { } ultra || _ultraFile is not { } file) return (false, L.T("No Ultra+ build to install."));
        bool ok = await UltraPlusLibrary.InstallAsync(g, ultra, file, ownUe4ss: s.UltraPlus?.OwnUe4ss ?? false, null, _cts.Token);
        return ok ? (true, L.F("Ultra+ {0} in", file.Version)) : (false, L.T("Not installed (see the message above)"));
    }

    static async Task<(bool, string)> InstallDxvkAsync(Game g, GameSettings s, string dir)
    {
        if (_dxvkRelease is not { } rel) return (false, L.T("No release picked"));
        var ver = Dxvk.Handles(rel.Flavor, _d3d) ? _d3d : rel.Flavor == DxvkFlavor.Vkd3d ? D3dVersion.D3D12 : D3dVersion.D3D11;
        var files = Dxvk.Files(rel.Flavor, ver).Concat(Dxvk.NeedsDxgi(rel.Flavor) ? ["dxgi.dll"] : Array.Empty<string>()).ToList();
        if (Dxvk.Blockers(dir, files, s.Dxvk) is { Count: > 0 } blockers) return (false, L.F("{0} belongs to {1}", blockers[0].File, blockers[0].Owner));
        if (await ModBackups.DecideAsync(Dxvk.Name(rel.Flavor), g.Title) is not { } backup) throw new OperationCanceledException();
        DxvkRelease? dxgi = Dxvk.NeedsDxgi(rel.Flavor) ? (await SafeList(() => Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, ct: _cts.Token))).FirstOrDefault() : null;
        var job = GameJobs.TryStart(g.Id, g.Title, "dxvk", Dxvk.Name(rel.Flavor)) ?? throw new InvalidOperationException(L.T("Another install is running in this game."));
        try
        {
            s.Dxvk = await Dxvk.InstallAsync(rel, ver, dir, _facts!.Is64, s.Dxvk, dxgi, new Progress<double>(p => GameJobs.Report(job, p)), job.Token, backup);
            SettingsStore.Save();
            return (true, L.F("{0} {1} in", Dxvk.Name(rel.Flavor), rel.Version));
        }
        finally { GameJobs.End(job); }
    }
}
