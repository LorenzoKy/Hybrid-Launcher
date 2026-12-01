using System.Globalization;
using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>DXVK / VKD3D-Proton and DLSS 5 sections of the Mods tab on the web.</summary>
internal static partial class ModsFeed
{
    // ---------- DXVK & VKD3D-Proton ----------

    static readonly Dictionary<DxvkFlavor, List<DxvkRelease>> _dxvkReleases = [];
    static bool _dxvkLoaded;
    static string? _dxvkApiGameId;
    static List<D3dVersion> _dxvkApis = [];
    static string _dxvkApiSource = "";
    static string _dxvkApiDisplay = "";
    static bool _dxvkApiKnown;
    static DxvkFlavor _dxvkFlavor = DxvkFlavor.Dxvk;
    static D3dVersion _dxvkApi = D3dVersion.D3D11;
    static string? _dxvkVersion;
    static string? _vkVersion;

    static async Task LoadDxvkAsync(CancellationToken ct)
    {
        if (G is not { } g || S is not { } s) return;
        try
        {
            if (_dxvkApiGameId != g.Id)
            {
                var exe = GameScanner.EffectiveExe(g, s);
                var info = await GraphicsApi.GetAsync(g, exe, g.SteamAppId, ct);
                if (ct.IsCancellationRequested || !Is(g.Id)) return;
                _dxvkApis = Dxvk.FromApis(info.Apis);
                _dxvkApiSource = info.Source;
                _dxvkApiDisplay = info.Display;
                _dxvkApiKnown = info.IsKnown;
                _dxvkApiGameId = g.Id;
                _dxvkApi = _dxvkApis.FirstOrDefault(a => Dxvk.Handles(_dxvkFlavor, a));
                if (_dxvkApi == default) _dxvkApi = D3dVersion.D3D11;
            }
            if (!_dxvkLoaded)
            {
                var tasks = Enum.GetValues<DxvkFlavor>().Select(async f => (f, await Dxvk.GetReleasesAsync(f, ct: ct)));
                foreach (var (f, list) in await Task.WhenAll(tasks)) _dxvkReleases[f] = list;
                _dxvkLoaded = true;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web DXVK load: {ex.Message}"); }
        Changed();
    }

    static List<DetectedLayer> FoundLayers(string dir, bool vkd3d)
    {
        var all = _layers.Count > 0 ? _layers : Dxvk.Detect(dir);
        bool vk = all.Any(l => l.Layer == "VKD3D-Proton");
        return vkd3d ? (vk ? all : []) : all.Where(l => l.Layer == "DXVK" && !(vk && l.File == "dxgi.dll")).ToList();
    }

    static JsonObject BuildDxvk(Game g, GameSettings s, string? dir, bool vkd3d, bool busy)
    {
        bool Mine(DxvkFlavor f) => (f == DxvkFlavor.Vkd3d) == vkd3d;
        var mine = s.Dxvk is { } st && Mine(st.Flavor) ? st : null;
        var found = dir is null ? [] : FoundLayers(dir, vkd3d);
        var checks = new JsonArray();
        if (dir is null)
            checks.Add((JsonNode)new JsonObject { ["ok"] = false, ["title"] = g.NotInstalled ? L.F("{0} is not installed: the layers can go in once it is.", g.Title) : L.T("Pick the game exe first (the gear beside Play → Change game exe).") });
        else
        {
            if (mine is null && s.Dxvk is { } other)
                checks.Add((JsonNode)new JsonObject { ["ok"] = null, ["title"] = L.F("{0} {1} is installed in this game", Dxvk.Name(other.Flavor), other.Version), ["detail"] = L.F("A game holds one layer at a time: installing {0} replaces it.", vkd3d ? "VKD3D-Proton" : "DXVK") });
            if (mine is not null)
            {
                var changed = Dxvk.Changed(mine, dir);
                checks.Add((JsonNode)new JsonObject
                {
                    ["ok"] = changed.Count == 0,
                    ["title"] = L.F("{0} {1} is installed for {2}", Dxvk.Name(mine.Flavor), mine.Version, Dxvk.Name(mine.Api)),
                    ["detail"] = changed.Count == 0
                        ? L.F("{0}, {1}-bit, installed {2:d MMM yyyy, HH:mm}", string.Join(", ", mine.Files.Keys), mine.Is64 ? 64 : 32, mine.InstalledAt)
                        : L.F("Changed since: {0}. Install it again to put them back.", string.Join(", ", changed)),
                });
            }
            else if (found.Count > 0)
                checks.Add((JsonNode)new JsonObject { ["ok"] = null, ["title"] = L.F("{0} files are in the folder (not installed by Hybrid Launcher)", string.Join(" + ", found.Select(f => f.Layer).Distinct())), ["detail"] = string.Join(", ", found.Select(f => f.File)) });
            else if (s.Dxvk is null)
                checks.Add((JsonNode)new JsonObject { ["ok"] = null, ["title"] = vkd3d ? L.T("No VKD3D-Proton in this game: it runs on Windows' Direct3D 12") : L.T("No DXVK in this game: it runs on Windows' Direct3D") });

            var opti = _opti ?? OptiDetector.Detect(dir);
            if (opti is not null)
                checks.Add((JsonNode)new JsonObject
                {
                    ["ok"] = !opti.FileName.Equals("dxgi.dll", StringComparison.OrdinalIgnoreCase) && !opti.FileName.Equals("d3d12.dll", StringComparison.OrdinalIgnoreCase),
                    ["title"] = L.F("OptiScaler is here as {0}", opti.FileName),
                    ["detail"] = L.T("OptiScaler's upscalers work with the game's own Direct3D: through DXVK most of them have nothing to hook. Use one or the other in a game."),
                });
        }

        var flavor = vkd3d ? DxvkFlavor.Vkd3d : _dxvkFlavor;
        var flavorsArr = new JsonArray();
        foreach (var f in Enum.GetValues<DxvkFlavor>().Where(Mine))
            flavorsArr.Add((JsonNode)new JsonObject { ["id"] = f.ToString(), ["name"] = Dxvk.Name(f) });

        var apisArr = new JsonArray();
        var allowedApis = Enum.GetValues<D3dVersion>().Where(v => Dxvk.Handles(flavor, v)).ToList();
        var pickedApi = allowedApis.Contains(_dxvkApi) ? _dxvkApi : (mine?.Api is { } ma && allowedApis.Contains(ma) ? ma : allowedApis.FirstOrDefault());
        foreach (var v in allowedApis)
            apisArr.Add((JsonNode)new JsonObject
            {
                ["id"] = v.ToString(),
                ["name"] = _dxvkApis.Contains(v) ? Dxvk.Name(v) + " (" + L.T("detected") + ")" : Dxvk.Name(v),
            });

        var rels = _dxvkReleases.GetValueOrDefault(flavor) ?? [];
        var relArr = new JsonArray();
        // DxvkView: the newest 12, each as "version  ·  date" (Release.Display).
        foreach (var r in rels.Take(12))
            relArr.Add((JsonNode)new JsonObject { ["version"] = r.Version, ["label"] = r.Display });
        var pickedVer = vkd3d ? _vkVersion : _dxvkVersion;
        if (pickedVer is null || !rels.Any(r => r.Version == pickedVer)) pickedVer = rels.FirstOrDefault()?.Version ?? "";

        var hintParts = new List<string>();
        var files = vkd3d ? Dxvk.Files(flavor, D3dVersion.D3D12) : Dxvk.Files(flavor, pickedApi);
        var dlls = string.Join(", ", Dxvk.NeedsDxgi(flavor) ? files.Append("dxgi.dll") : files);
        hintParts.Add(L.F("Puts {0} next to the game exe.", dlls));
        if (!vkd3d && _dxvkApis.Contains(pickedApi) && _dxvkApiSource.Length > 0) hintParts.Add(L.F("Direct3D version from {0}.", L.T(_dxvkApiSource)));
        if (flavor == DxvkFlavor.GplAsync) hintParts.Add(L.T("Async goes on in dxvk.conf. Avoid it in online games with anti-cheat."));

        JsonObject? options = null;
        if (dir is not null && (mine is not null || found.Count > 0))
        {
            var asyncVal = Dxvk.GetConf(dir, "dxvk.enableAsync");
            var hdrVal = Dxvk.GetConf(dir, "dxgi.enableHDR");
            int.TryParse(Dxvk.GetConf(dir, "dxgi.maxFrameRate") ?? Dxvk.GetConf(dir, "d3d9.maxFrameRate"), out var fps);
            options = new JsonObject
            {
                ["showAsync"] = mine?.Flavor == DxvkFlavor.GplAsync,
                ["async"] = asyncVal is null || asyncVal.Equals("true", StringComparison.OrdinalIgnoreCase),
                ["hdr"] = hdrVal is not null && hdrVal.Equals("true", StringComparison.OrdinalIgnoreCase),
                ["fps"] = fps,
            };
        }

        bool fits = _dxvkApis.Any(v => vkd3d ? v == D3dVersion.D3D12 : v != D3dVersion.D3D12);
        string? compactReason = null;
        if (_dxvkApiGameId == g.Id && _dxvkApiKnown && !fits && mine is null && found.Count == 0)
        {
            compactReason = _dxvkApis.Count == 0
                ? L.F("{0} draws with {1}: DXVK and VKD3D-Proton are for Direct3D games.", g.Title, _dxvkApiDisplay)
                : vkd3d
                    ? L.F("{0} draws with {1}: VKD3D-Proton is for Direct3D 12 games.", g.Title, _dxvkApiDisplay)
                    : L.F("{0} draws with {1}: DXVK is for Direct3D 8 to 11 games.", g.Title, _dxvkApiDisplay);
        }

        var tips = new JsonArray();
        string[] tipLines = vkd3d
            ? [
                "• VKD3D-Proton is made for Linux; on Windows it is mostly for testing, or for a Direct3D 12 game whose own renderer misbehaves on this card.",
                "• It needs DXVK's dxgi.dll, which goes in with it. A game holds one layer at a time: VKD3D-Proton replaces DXVK, and the other way round.",
                "• OptiScaler and ReShade (as dxgi.dll, d3d12.dll…) cannot share those file names: Hybrid Launcher does not replace them. ReShade can hook Vulkan instead (pick Vulkan in its installer).",
                "• Uninstall puts back every file the layer replaced, and removes a dxvk.conf Hybrid Launcher made.",
            ]
            : [
                "• On Windows these layers help older games most: Direct3D 9 games that stutter or run slowly on AMD and Intel cards, and games whose Direct3D renderer has bugs. A game that already runs well rarely gains.",
                "• DXVK-gplasync compiles shaders in the background, so the first time an effect shows the frame does not wait for it. Use it in single-player games: its async mode is something anti-cheat systems can object to.",
                "• OptiScaler and ReShade (as dxgi.dll, d3d11.dll…) cannot share those file names with DXVK: Hybrid Launcher does not replace them. ReShade can hook Vulkan instead (pick Vulkan in its installer).",
                "• Uninstall puts back every file the layer replaced, and removes a dxvk.conf Hybrid Launcher made.",
            ];
        foreach (var line in tipLines) tips.Add((JsonNode)JsonValue.Create(L.T(line))!);

        var updateAvailable = mine is not null && rels.Count > 0 && ModUpdates.IsDxvkNewer(mine.Version, rels[0].Version) ? rels[0].Version : null;
        return new JsonObject
        {
            ["github"] = Dxvk.Page(flavor),
            ["compactReason"] = compactReason,
            ["tips"] = tips,
            ["checks"] = checks,
            ["flavors"] = flavorsArr,
            ["flavor"] = flavor.ToString(),
            ["apis"] = apisArr,
            ["api"] = pickedApi.ToString(),
            ["releases"] = relArr,
            ["version"] = pickedVer,
            ["hint"] = string.Join(" ", hintParts),
            ["canInstall"] = !busy && dir is not null && rels.Count > 0,
            ["canUninstall"] = !busy && dir is not null && mine is not null,
            ["installedSame"] = mine is not null,
            ["options"] = options,
            ["updateAvailable"] = updateAvailable,
            ["notify"] = new JsonObject
            {
                ["on"] = s.ModNotify.Dxvk,
                ["text"] = L.F("A Windows notification when a new {0} version comes out, for {1} only.", Dxvk.Name(flavor), g.Title),
            },
        };
    }

    static async Task DxvkDoAsync(JsonObject a)
    {
        if (G is not { } g || S is not { } s) return;
        bool vkd3d = WebBridge.Bool(a, "vkd3d");
        var action = WebBridge.Str(a, "action");
        var dir = Target;
        switch (action)
        {
            case "notify":
                await ModUpdates.SetFollowedAsync(AppState.Settings, g, ModUpdates.DxvkKind, WebBridge.Str(a, "value") == "on", CancellationToken.None);
                SettingsStore.Save();
                App.Window?.ModFollowChanged();
                Changed();
                break;
            case "setFlavor":
                if (Enum.TryParse<DxvkFlavor>(WebBridge.Str(a, "value"), out var fl))
                {
                    _dxvkFlavor = fl;
                    if (!Dxvk.Handles(fl, _dxvkApi)) _dxvkApi = D3dVersion.D3D11;
                    Changed();
                }
                break;
            case "setApi":
                if (Enum.TryParse<D3dVersion>(WebBridge.Str(a, "value"), out var api)) { _dxvkApi = api; Changed(); }
                break;
            case "setVersion":
                if (vkd3d) _vkVersion = WebBridge.Str(a, "value"); else _dxvkVersion = WebBridge.Str(a, "value");
                Changed();
                break;
            case "openConf":
                if (dir is not null)
                {
                    var conf = Path.Combine(dir, Dxvk.ConfName);
                    if (!File.Exists(conf)) App.Window?.ShowInfo(L.T("There is no dxvk.conf in the game folder yet: the switches above make one."));
                    else GameLauncher.OpenWith(conf);
                }
                break;
            case "confSet":
                if (dir is not null)
                {
                    var key = WebBridge.Str(a, "key");
                    var val = WebBridge.Str(a, "value");
                    try
                    {
                        bool existed = File.Exists(Path.Combine(dir, Dxvk.ConfName));
                        if (key == "fps")
                        {
                            var fv = int.TryParse(val, out var n) && n > 0 ? n.ToString(CultureInfo.InvariantCulture) : null;
                            Dxvk.SetConf(dir, "dxgi.maxFrameRate", fv);
                            Dxvk.SetConf(dir, "d3d9.maxFrameRate", fv);
                        }
                        else Dxvk.SetConf(dir, key, val);
                        if (!existed && s.Dxvk is { } d) d.ConfCreated = true;
                        SettingsStore.Save();
                        App.Window?.ShowInfo(L.T("Saved in dxvk.conf. It applies the next time the game starts."));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not change dxvk.conf"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "install":
                {
                    if (GameJobs.Busy(g.Id) || dir is null) break;
                    if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var flavor = vkd3d ? DxvkFlavor.Vkd3d : _dxvkFlavor;
                    var rels = _dxvkReleases.GetValueOrDefault(flavor) ?? [];
                    var ver = vkd3d ? _vkVersion : _dxvkVersion;
                    var rel = rels.FirstOrDefault(r => r.Version == ver) ?? rels.FirstOrDefault();
                    if (rel is null) break;
                    var chosenApi = vkd3d ? D3dVersion.D3D12 : _dxvkApi;
                    var files = Dxvk.Files(flavor, chosenApi).Concat(Dxvk.NeedsDxgi(flavor) ? ["dxgi.dll"] : Array.Empty<string>()).ToList();
                    var blockers = Dxvk.Blockers(dir, files, s.Dxvk);
                    if (blockers.Count > 0)
                    {
                        var text = string.Join("\n\n", blockers.Select(b => b.Owner switch
                        {
                            "OptiScaler" => L.F("{0} is OptiScaler here. DXVK needs that name for itself, and OptiScaler's upscalers need the game's own Direct3D anyway. Take OptiScaler out (or install it under another dll name) before DXVK.", b.File),
                            "ReShade" => L.F("{0} is ReShade here. With DXVK, ReShade has to hook Vulkan instead: run ReShade's installer again, pick Vulkan, then install DXVK.", b.File),
                            _ => L.F("{0} belongs to {1}. Take it out first, or the game would lose it.", b.File, b.Owner),
                        }));
                        var owner = blockers[0].Owner;
                        if (owner is "OptiScaler" or "ReShade")
                        {
                            if (await WebDialogs.ConfirmAsync(L.T("These files belong to another mod"), text, owner == "OptiScaler" ? L.T("Open OptiScaler") : L.T("Open ReShade")))
                                GameFeed.ShowTab(owner == "OptiScaler" ? "opti/install" : "mods/reshade");
                        }
                        else App.Window?.ShowError(L.T("These files belong to another mod"), text);
                        break;
                    }
                    if (await ModBackups.DecideAsync(Dxvk.Name(flavor), g.Title) is not { } backup) break;
                    var exe = GameScanner.EffectiveExe(g, s);
                    bool is64 = exe is null || RenoDx.Is64Bit(exe) != false;
                    DxvkRelease? dxgi = Dxvk.NeedsDxgi(flavor) && _dxvkReleases.TryGetValue(DxvkFlavor.Dxvk, out var dx) ? dx.FirstOrDefault() : null;
                    var job = GameJobs.TryStart(g.Id, g.Title, "dxvk", Dxvk.Name(flavor));
                    if (job is null) break;
                    Changed();
                    try
                    {
                        var state = await Dxvk.InstallAsync(rel, chosenApi, dir, is64, s.Dxvk, dxgi, new Progress<double>(p => GameJobs.Report(job, p)), job.Token, backup);
                        s.Dxvk = state;
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(L.F("{0} {1} installed in {2}. It runs the next time the game starts.", Dxvk.Name(flavor), rel.Version, g.Title));
                    }
                    catch (OperationCanceledException) { }
                    catch (Exception ex) { App.Window?.ShowError(L.F("Could not install {0}", Dxvk.Name(flavor)), ex.Message, ex); }
                    finally { GameJobs.End(job); RefreshAll(); GameFeed.RefreshMods(g.Id); OptiFeed.Changed(); }
                }
                break;
            case "uninstall":
                await UninstallDxvkAsync(vkd3d);
                RefreshAll();
                GameFeed.RefreshMods(g.Id);
                OptiFeed.Changed();
                break;
        }
    }

    static async Task UninstallDxvkAsync(bool vkd3d)
    {
        if (G is not { } g || S is not { } s) return;
        var dir = Target;
        var mine = s.Dxvk is { } d && (d.Flavor == DxvkFlavor.Vkd3d) == vkd3d ? d : null;
        if (mine is null || dir is null || GameJobs.Busy(g.Id)) return;
        if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); return; }
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.F("Uninstall {0}?", Dxvk.Name(mine.Flavor)),
                L.F("Removes {0} and puts back the {1} file(s) it replaced. The game runs on Windows' Direct3D again.", string.Join(", ", mine.Files.Keys), mine.Backups.Count), L.T("Uninstall"), danger: true))
            return;
        var job = GameJobs.TryStart(g.Id, g.Title, "dxvk", Dxvk.Name(mine.Flavor));
        if (job is null) return;
        try
        {
            var problems = await Task.Run(() => Dxvk.Uninstall(mine, dir));
            s.Dxvk = null;
            SettingsStore.Save();
            if (problems.Count > 0) App.Window?.ShowError(L.F("{0} removed, with problems", Dxvk.Name(mine.Flavor)), string.Join("\n", problems));
            else App.Window?.ShowSuccess(L.F("{0} removed and the folder put back as it was.", Dxvk.Name(mine.Flavor)));
        }
        catch (Exception ex) { App.Window?.ShowError(L.F("Could not uninstall {0}", Dxvk.Name(mine.Flavor)), ex.Message, ex); }
        finally { GameJobs.End(job); }
    }

    // ---------- DLSS 5 ----------

    static string? _dlss5Busy;
    static string? _amdApiRoute;
    static bool _amdApiAsked;

    static async Task LoadDlss5Async(CancellationToken ct)
    {
        if (G is not { } g || S is not { } s) return;
        await Task.Run(() => { try { if (File.Exists(DlssNr.StoredPath)) Dlss5.HashOf(DlssNr.StoredPath); } catch { } }, ct);
        if (!_amdApiAsked && g is { NotInstalled: false })
        {
            _amdApiAsked = true;
            try
            {
                var api = await GraphicsApi.GetAsync(g, GameScanner.EffectiveExe(g, s), g.SteamAppId, ct);
                if (api.IsKnown) { _amdApiRoute = DlssNrAmd.RouteFor(api.Apis); Changed(); }
            }
            catch { }
        }
        Changed();
    }

    static string? CurrentDlss5Method(GameSettings s)
    {
        var m = s.Install;
        if (m?.DlssNrAmd is not null || s.DlssNrAmdReShade is not null) return Dlss5.Amd;
        if (m is not null && DlssNr.NeededBy(m)) return Dlss5.F5;
        return s.Dlss5Method;
    }

    static string MethodName(string method, Dlss5Gpu tier) => method == Dlss5.Amd ? "DLSSNR-AMD"
        : tier == Dlss5Gpu.NvidiaRtx ? L.T("F5 Multipass with NVIDIA NGX") : L.T("F5 Multipass with the vendor-neutral port");

    static string AmdRoute(GameSettings s) => s.DlssNrAmdReShade?.Route ?? s.Dlss5AmdRoute ?? _amdApiRoute ?? "reshade-feeder";
    static bool AmdReShadeWay(GameSettings s) => s.DlssNrAmdReShade is not null || s.Install?.DlssNrAmd is null && s.Dlss5AmdWay == "reshade";

    static string RouteName(string route) => route switch
    {
        "reshade-feeder-dx9" => L.T("DirectX 9 through DXVK"),
        "reshade-feeder-vulkan" => L.T("Vulkan"),
        _ => L.T("DirectX 10, 11 or 12"),
    };

    static string Dlss5Summary(GameSettings s, Dlss5Gpu tier, GpuInfo? gpu)
    {
        var m = s.Install;
        if (m?.DlssNrAmd is { } amd) return L.F("On: DLSSNR-AMD {0}, network {1}. In game, End opens NR Control.", amd.Tag, DlssNrAmd.GetAt(m.TargetDir, "Network", "Model") ?? amd.Network);
        if (s.DlssNrAmdReShade is { } rs) return L.F("On: DLSSNR-AMD {0} through ReShade, network {1}. In game, Home opens ReShade; NR is on its Add-ons page.", rs.Tag, DlssNrAmd.GetAt(rs.TargetDir, "Network", "Model") ?? rs.Network);
        if (m is not null && DlssNr.NeededBy(m))
        {
            if (!m.Files.ContainsKey(DlssNr.FileName)) return L.F("This game has F5 ({0}), but not NVIDIA's {1} yet: Set up DLSS 5 → Model file.", m.DisplayVersion, DlssNr.FileName);
            return L.F("On: F5 {0} through {1}. In game, Insert opens OptiScaler's menu.", m.DisplayVersion, DlssNr.Backend(m) == "port" ? L.T("the vendor-neutral port") : "NVIDIA NGX");
        }
        if (s.Dlss5Method == Dlss5.Amd) return L.T("DLSSNR-AMD chosen, not in this game yet.");
        return L.F("Off. On {0} the way to go is {1}.", gpu?.Name ?? L.T("this PC's card"), MethodName(Dlss5.Recommended(tier), tier));
    }

    sealed record PartInfo(string Title, string Detail, bool Done, string? Action, string? ActId, bool Stops = false);

    static List<PartInfo> BuildParts(GameSettings s, string method, Dlss5Gpu tier, GpuInfo? gpu, string? dir, out string inGame)
    {
        var m = s.Install;
        var stored = File.Exists(DlssNr.StoredPath) ? DlssNr.StoredPath : null;
        var parts = new List<PartInfo>();
        var modelProblem = Dlss5.ModelProblem(stored, method, tier, gpu);
        parts.Add(new(L.T("Model file"), modelProblem ?? Dlss5.Describe(stored!), modelProblem is null, stored is null ? L.T("Pick the model file…") : L.T("Change the model file…"), "pickModel"));

        if (method == Dlss5.Amd && AmdReShadeWay(s))
        {
            var rstage = DlssNrAmd.Stage();
            bool files = DlssNrAmd.StageHasReShade();
            parts.Add(new(L.T("Package"), rstage is null ? L.T("Downloaded and prepared from your model file, once for every game.")
                    : files ? L.F("{0}: {1}", rstage.Tag, string.Join(", ", rstage.Networks)) : L.T("Prepared before the ReShade way existed: prepare it again to get ReShade's files."),
                files, rstage is null ? L.T("Prepare") : L.T("Prepare again"), "prepareAmd"));
            var why = dir is null ? L.T("The game folder was not found.") : DlssNrAmd.CannotGoIntoReShade(s, dir);
            bool free = why is null || s.DlssNrAmdReShade is not null;
            parts.Add(new(L.T("Game folder"), free ? L.T("Free for the ReShade way, which brings its own ReShade.") : why!, free, null, null));
            parts.Add(new(L.T("In this game"), s.DlssNrAmdReShade is { } rs ? L.F("{0}, {1}, network {2}", rs.Tag, RouteName(rs.Route), DlssNrAmd.GetAt(rs.TargetDir, "Network", "Model") ?? rs.Network)
                    : L.F("Goes in through ReShade ({0}).", RouteName(AmdRoute(s))),
                s.DlssNrAmdReShade is not null, L.T("Put in this game"), "putAmdReShade"));
            inGame = L.T("In game: Home opens ReShade; NR's settings are on its Add-ons page. The first start compiles for about a minute.");
        }
        else if (method == Dlss5.Amd)
        {
            var stage = DlssNrAmd.Stage();
            parts.Add(new(L.T("Package"), stage is null ? L.T("Downloaded and prepared from your model file, once for every game.") : L.F("{0}: {1}", stage.Tag, string.Join(", ", stage.Networks)),
                stage is not null, L.T("Prepare"), "prepareAmd"));
            bool optiOk = m is not null && (m.DlssNrAmd is not null || DlssNrAmd.CannotGoInto(m) is null);
            string? there = null;
            try { if (m is not null && OptiDetector.Detect(m.TargetDir) is { } found) there = OptiText.ShortVersion(found.Version); } catch { }
            parts.Add(new("OptiScaler", m is null ? L.T("Not in this game: the latest nightly loads plugins.") : optiOk ? L.F("{0}, loads plugins", there ?? m.DisplayVersion) : DlssNrAmd.CannotGoInto(m)!,
                optiOk, L.T("Show nightly builds"), "showNightly", Stops: true));
            parts.Add(new(L.T("In this game"), m?.DlssNrAmd is { } info ? L.F("{0}, network {1}", info.Tag, DlssNrAmd.GetAt(m!.TargetDir, "Network", "Model") ?? info.Network) : L.T("Laid over this game's OptiScaler."),
                m?.DlssNrAmd is not null, L.T("Put in this game"), "putAmd"));
            inGame = L.T("In game: turn on DLSS, FSR or XeSS in the game's settings. End opens NR Control; the first start compiles for about a minute.");
        }
        else
        {
            bool f5 = m is not null && DlssNr.NeededBy(m);
            parts.Add(new(L.T("F5 build"), f5 ? m!.DisplayVersion : m is null ? L.T("Not in this game: install janblade's F5 Multipass from the OptiScaler tab.") : L.F("OptiScaler {0} is not F5: the F5 build replaces it.", m.DisplayVersion),
                f5, L.T("Show F5 builds"), "showF5", Stops: true));
            bool modelIn = m is not null && m.Files.ContainsKey(DlssNr.FileName);
            parts.Add(new(L.T("Model in this game"), modelIn ? L.T("Beside OptiScaler.") : L.T("Copied beside OptiScaler (uninstalling takes it out)."),
                modelIn, L.T("Put in this game"), "modelInGameOn"));
            if (tier != Dlss5Gpu.NvidiaRtx)
            {
                bool port = m is not null && DlssNr.Backend(m) == "port";
                parts.Add(new(L.T("Vendor-neutral port"), port ? L.T("In the game folder, with nr_port.ini.") : L.T("From the same release, extracted into the game folder."),
                    port, L.T("Put in this game"), "backendAuto", Stops: true));
            }
            inGame = L.T("In game: turn on DLSS, FSR or XeSS in the game's settings. Insert opens OptiScaler's menu: turn on Neural Rendering there, its status line names the backend.");
        }
        return parts;
    }

    static JsonObject BuildDlss5(Game g, GameSettings s, string? dir, bool busy)
    {
        var (tier, gpu) = Dlss5.Detect();
        var current = CurrentDlss5Method(s);
        var methods = Dlss5.MethodsFor(tier);
        var activeMethod = current ?? Dlss5.Recommended(tier);
        var m = s.Install;
        var stored = File.Exists(DlssNr.StoredPath) ? DlssNr.StoredPath : null;

        // GPU & driver
        string gpuTone = tier switch { Dlss5Gpu.NvidiaRtx or Dlss5Gpu.AmdRdna4 => "good", Dlss5Gpu.AmdRdna3 => "partial", _ => "unknown" };
        JsonObject? driver = null;
        if (gpu is not null && tier is Dlss5Gpu.NvidiaRtx or Dlss5Gpu.AmdRdna4 or Dlss5Gpu.AmdRdna3)
        {
            var ok = Dlss5.DriverOk(tier, gpu);
            string need = tier == Dlss5Gpu.NvidiaRtx ? L.F("DLSS 5 needs {0} or newer.", $"{Dlss5.NvidiaMinimum:0.00}") : L.F("DLSSNR-AMD needs AMD Software {0}.{1} or newer.", Dlss5.AdrenalinMinimum.Year, Dlss5.AdrenalinMinimum.Month);
            string have = tier == Dlss5Gpu.NvidiaRtx ? (Dlss5.NvidiaDriver(gpu) is { } v ? $"{v:0.00}" : gpu.DriverVersion)
                : Dlss5.AdrenalinVersion(gpu) is { } a ? $"AMD Software {a.Year}.{a.Month}" : gpu.DriverVersion;
            driver = new JsonObject { ["text"] = $"{have}. {need}", ["label"] = ok switch { true => L.T("New enough"), false => L.T("Too old"), _ => L.T("Unknown") }, ["tone"] = ok switch { true => "good", false => "bad", _ => "unknown" } };
        }

        // Methods
        var methodsArr = new JsonArray();
        for (int i = 0; i < methods.Count; i++)
        {
            var md = methods[i];
            string desc = md == Dlss5.Amd
                ? L.T("mochizuki0323's port runs NVIDIA's network natively on Radeon through Vulkan, as a plugin of the official OptiScaler. RX 9000 runs all four networks; RX 7000 and Radeon 700M / 800M are experimental, with two. Hybrid Launcher makes its weights once from your model file.")
                : tier == Dlss5Gpu.NvidiaRtx
                    ? L.T("janblade's OptiScaler fork with NVIDIA's NGX: the reference way on RTX 20 to 50, with F5Low frame generation as an option. It needs the 310.8 model file.")
                    : L.T("janblade's OptiScaler fork with its vendor-neutral port: the model runs with DirectX 12 compute on any card. Its author tested it on NVIDIA only. It needs the 310.9 model file, or it runs the large network slowly.");
            methodsArr.Add((JsonNode)new JsonObject
            {
                ["id"] = md,
                ["name"] = MethodName(md, tier),
                ["desc"] = desc,
                ["recommended"] = i == 0,
                ["chosen"] = current == md,
                ["tab"] = md == Dlss5.Amd ? "amd" : "f5",
            });
        }

        JsonObject SetupCard(string method)
        {
            var parts = BuildParts(s, method, tier, gpu, dir, out var inGame);
            int done = parts.Count(p => p.Done);
            var next = parts.FirstOrDefault(p => !p.Done);
            bool ready = next is null;
            bool chain = next?.ActId is not null && !next.Stops && parts.Count(p => !p.Done && p.ActId is not null) > 1;
            var pArr = new JsonArray();
            foreach (var p in parts)
                pArr.Add((JsonNode)new JsonObject { ["title"] = p.Title, ["detail"] = p.Detail, ["done"] = p.Done, ["next"] = ReferenceEquals(p, next) });
            return new JsonObject
            {
                ["method"] = method,
                ["ready"] = ready,
                ["done"] = done,
                ["total"] = parts.Count,
                ["title"] = ready ? L.F("{0} is set up in this game", MethodName(method, tier)) : L.F("{0}: {1} of {2} ready", MethodName(method, tier), done, parts.Count),
                ["sub"] = ready ? inGame : L.F("Next: {0}. {1}", next!.Title, next.Detail),
                ["actionLabel"] = next?.ActId is not null ? (chain ? L.T("Set up") : next.Action ?? L.T("Set up")) : null,
                ["actionDirect"] = next?.ActId is { Length: > 0 } aid && (next.Stops || !chain) ? aid : null,
                ["parts"] = pArr,
            };
        }

        // Model fits
        var fitsArr = new JsonArray();
        foreach (var md in methods)
        {
            var prob = Dlss5.ModelProblem(stored, md, tier, gpu);
            fitsArr.Add((JsonNode)new JsonObject { ["name"] = MethodName(md, tier), ["detail"] = prob ?? L.T("This file works."), ["ok"] = prob is null });
        }

        // AMD page state
        var stage = DlssNrAmd.Stage();
        bool reshadeWay = AmdReShadeWay(s);
        string? amdIniDir = reshadeWay ? s.DlssNrAmdReShade?.TargetDir : (m?.DlssNrAmd is not null ? m.TargetDir : null);
        JsonObject? amdSettings = null;
        if (amdIniDir is not null)
        {
            var networks = (stage?.Networks ?? [.. DlssNrAmd.AllNetworks]).Where(n => tier != Dlss5Gpu.AmdRdna3 || n is "CC_SMALL_FP8" or "CC_SILVER_AARDWOLD").ToList();
            var netArr = new JsonArray();
            foreach (var n in networks) netArr.Add((JsonNode)JsonValue.Create(n)!);
            var netNow = DlssNrAmd.GetAt(amdIniDir, "Network", "Model") ?? "";
            int.TryParse(DlssNrAmd.GetAt(amdIniDir, "Network", "OptimizedLayers"), out var optLv);
            amdSettings = new JsonObject
            {
                ["networks"] = netArr,
                ["network"] = netNow,
                ["optimizedLayers"] = netNow == "CC_SILVER_AARDWOLD_OPTIMIZED" ? optLv : null,
                ["style"] = DlssNrAmd.GetAt(amdIniDir, "RenoDX", "Enabled") == "0" ? 1 : 0,
                ["memoryGuard"] = DlssNrAmd.GetAt(amdIniDir, "Network", "Memory Guard") == "1",
                ["hudMode"] = DlssNrAmd.GetAt(amdIniDir, "HudFix", "Mode"),
                ["preprocess"] = DlssNrAmd.GetAt(amdIniDir, "Preprocess", "Enabled") == "1",
            };
        }
        var routesArr = new JsonArray();
        foreach (var r in DlssNrAmd.ReShadeRoutes) routesArr.Add((JsonNode)new JsonObject { ["id"] = r, ["name"] = RouteName(r) });

        // F5 page state
        JsonObject? f5Ini = null;
        if (m is not null && DlssNr.NeededBy(m) && Path.Combine(m.TargetDir, "OptiScaler.ini") is var iniPath && DlssNrAmd.IniGet(iniPath, "DlssNr", "Enabled") is { } f5Enabled)
        {
            f5Ini = new JsonObject
            {
                ["enabled"] = f5Enabled.Equals("true", StringComparison.OrdinalIgnoreCase),
                ["passes"] = DlssNrAmd.IniGet(iniPath, "DlssNr", "Passes"),
                ["workingScale"] = DlssNrAmd.IniGet(iniPath, "DlssNr", "WorkingScale"),
                ["finishedPicture"] = DlssNrAmd.IniGet(iniPath, "DlssNr", "FinishedPicture") is { } fp ? fp.Equals("true", StringComparison.OrdinalIgnoreCase) : null,
            };
        }

        // Logs
        var logsArr = new JsonArray();
        if (m is not null)
            foreach (var (file, what) in new[]
            {
                ("dlssnr-amd.log", L.T("DLSSNR-AMD: the network, the driver's machine code, what NR Control waits for.")),
                ("nr_port.log", L.T("F5's vendor-neutral port: \"network: main\" means the model file is older than 310.9 and runs slowly.")),
                ("OptiScaler.log", L.T("OptiScaler (turned on in its settings).")),
            })
            {
                var lp = Path.Combine(m.TargetDir, file);
                bool ex = File.Exists(lp);
                string detail = what;
                if (ex && file == "nr_port.log")
                    try { if (File.ReadAllText(lp).Contains("network: main", StringComparison.OrdinalIgnoreCase)) detail += " " + L.T("It says so now: pick the 310.9 model file."); } catch { }
                logsArr.Add((JsonNode)new JsonObject { ["file"] = file, ["exists"] = ex, ["detail"] = ex ? detail : L.T("Not written yet.") + " " + detail });
            }

        return new JsonObject
        {
            ["hasAmdTab"] = methods.Contains(Dlss5.Amd) || m?.DlssNrAmd is not null || s.DlssNrAmdReShade is not null,
            ["busy"] = _dlss5Busy,
            ["locked"] = busy || _dlss5Busy is not null,
            ["summary"] = Dlss5Summary(s, tier, gpu),
            ["activePill"] = current is { } cm ? MethodName(cm, tier) : L.T("Off"),
            ["activeOn"] = current is not null,
            ["setupOverview"] = SetupCard(activeMethod),
            ["setupAmd"] = SetupCard(Dlss5.Amd),
            ["setupF5"] = SetupCard(Dlss5.F5),
            ["gpuName"] = gpu?.Name ?? L.T("Not found"),
            ["gpuTier"] = Dlss5.TierName(tier),
            ["gpuTone"] = gpuTone,
            ["driver"] = driver,
            ["methods"] = methodsArr,
            ["noAmdNote"] = tier is Dlss5Gpu.AmdOlder or Dlss5Gpu.Intel or Dlss5Gpu.Unknown,
            ["model"] = new JsonObject
            {
                ["stored"] = stored is not null,
                ["detail"] = stored is null ? L.T("None picked yet.") : L.F("{0}, {1}", Dlss5.Describe(stored), HardwareInfo.FormatBytes((ulong)new FileInfo(stored).Length)),
                ["fits"] = fitsArr,
                ["rtxNote"] = tier == Dlss5Gpu.NvidiaRtx,
                ["globalOn"] = AppState.Settings.UseDlssNr,
                ["gameOn"] = s.DlssNrChoice ?? AppState.Settings.UseDlssNr,
            },
            ["amd"] = new JsonObject
            {
                ["way"] = reshadeWay ? "reshade" : "opti",
                ["installedOpti"] = m?.DlssNrAmd is not null,
                ["installedReShade"] = s.DlssNrAmdReShade is not null,
                ["stageTag"] = stage?.Tag,
                ["stageNetworks"] = stage is null ? null : string.Join(", ", stage.Networks),
                ["stageHasReShade"] = DlssNrAmd.StageHasReShade(),
                ["rsTitle"] = s.DlssNrAmdReShade is { } rsi ? L.F("In this game: {0}", rsi.Tag) : null,
                ["rsDetail"] = s.DlssNrAmdReShade is { } rsd ? L.F("Through ReShade, {0}. Taking it out puts back the game's own files of the same names.", RouteName(rsd.Route)) : null,
                ["routes"] = routesArr,
                ["route"] = AmdRoute(s),
                ["optiBlocked"] = m?.DlssNrAmd is null && m is not null ? DlssNrAmd.CannotGoInto(m) : null,
                ["optiTitle"] = m?.DlssNrAmd is { } ai ? L.F("In this game: {0}", ai.Tag) : null,
                ["optiDetail"] = m is null ? L.T("Install OptiScaler first.") : m.DlssNrAmd is not null ? L.T("Runs with OptiScaler. Taking it out puts OptiScaler's plugins folder back.") : null,
                ["canPutReShade"] = stage is not null && DlssNrAmd.StageHasReShade() && (s.DlssNrAmdReShade is not null || dir is not null && DlssNrAmd.CannotGoIntoReShade(s, dir) is null),
                ["canPutOpti"] = stage is not null && m is not null && (m.DlssNrAmd is not null || DlssNrAmd.CannotGoInto(m) is null),
                ["settings"] = amdSettings,
            },
            ["f5"] = new JsonObject
            {
                ["hasAmd"] = m?.DlssNrAmd is not null,
                ["rtx"] = tier == Dlss5Gpu.NvidiaRtx,
                ["backend"] = AppState.Settings.DlssNrBackend switch { "ngx" => "ngx", "port" => "port", _ => "auto" },
                ["backendNow"] = m is not null && DlssNr.Backend(m) is { } b ? (b == "port" ? L.T("This game has the vendor-neutral port now.") : L.T("This game uses NGX now.")) : L.T("Applies at the next install."),
                ["f5Low"] = AppState.Settings.F5LowUpdate,
                ["ini"] = f5Ini,
            },
            ["logs"] = logsArr,
            ["targetDir"] = m?.TargetDir,
        };
    }

    static async Task Dlss5DoAsync(JsonObject a)
    {
        if (G is not { } g || S is not { } s) return;
        var action = WebBridge.Str(a, "action");
        switch (action)
        {
            case "useMethod":
                {
                    var md = WebBridge.Str(a, "arg");
                    if (s.Install?.DlssNrAmd is null) { s.Dlss5Method = md; SettingsStore.Save(); }
                    Changed();
                }
                break;
            case "setup":
                {
                    var md = WebBridge.Str(a, "arg");
                    for (int i = 0; i < 6; i++)
                    {
                        var (tier, gpu) = Dlss5.Detect();
                        var next = BuildParts(s, md, tier, gpu, Target, out _).FirstOrDefault(p => !p.Done);
                        if (next?.ActId is null) break;
                        await RunDlss5StepAsync(next.ActId);
                        if (next.Stops || !Is(g.Id)) break;
                        var after = BuildParts(s, md, tier, gpu, Target, out _).FirstOrDefault(p => !p.Done);
                        if (after is null || after.Title == next.Title) break;
                    }
                    Changed();
                }
                break;
            case "pickModel":
                await RunDlss5StepAsync("pickModel");
                break;
            case "removeModel":
                DlssNr.Forget();
                AppState.Settings.UseDlssNr = false;
                SettingsStore.Save();
                await SyncDlssNrAsync(g, s);
                Changed();
                break;
            case "setGlobal":
                {
                    bool on = WebBridge.Bool(a, "on");
                    if (on && !File.Exists(DlssNr.StoredPath) && !await PickAndStoreDlssNrAsync()) { Changed(); break; }
                    AppState.Settings.UseDlssNr = on;
                    s.DlssNrChoice = null;
                    SettingsStore.Save();
                    await SyncDlssNrAsync(g, s);
                    Changed();
                }
                break;
            case "modelInGameOn":
            case "setGame":
                {
                    bool on = action == "modelInGameOn" || WebBridge.Bool(a, "on");
                    if (on && !File.Exists(DlssNr.StoredPath) && !await PickAndStoreDlssNrAsync()) { Changed(); break; }
                    s.DlssNrChoice = on == AppState.Settings.UseDlssNr ? null : on;
                    SettingsStore.Save();
                    await SyncDlssNrAsync(g, s);
                    Changed();
                }
                break;
            case "prepareAmd": await PrepareAmdAsync(g, s); break;
            case "setAmdWay": s.Dlss5AmdWay = WebBridge.Str(a, "arg"); SettingsStore.Save(); Changed(); break;
            case "setAmdRoute": s.Dlss5AmdRoute = WebBridge.Str(a, "arg"); SettingsStore.Save(); Changed(); break;
            case "putAmd": await PutAmdAsync(g, s, WebBridge.Bool(a, "reset")); break;
            case "takeOutAmd": await TakeOutAmdAsync(); Changed(); break;
            case "putAmdReShade": await PutAmdReShadeAsync(g, s, WebBridge.Bool(a, "reset")); break;
            case "takeOutAmdReShade": await TakeOutAmdReShadeAsync(); Changed(); break;
            case "amdSet":
                {
                    var dir = AmdReShadeWay(s) ? s.DlssNrAmdReShade?.TargetDir : s.Install?.TargetDir;
                    if (dir is null) break;
                    var sec = WebBridge.Str(a, "section");
                    var key = WebBridge.Str(a, "key");
                    var val = WebBridge.Str(a, "value");
                    try
                    {
                        if (key == "Model")
                        {
                            if (s.Install?.DlssNrAmd is { } oi) oi.Network = val;
                            if (s.DlssNrAmdReShade is { } ri) ri.Network = val;
                        }
                        if (!DlssNrAmd.SetAt(dir, sec, key, val)) App.Window?.ShowError(L.T("Could not change the setting"), L.F("dlssnr-amd.ini has no {0} in [{1}].", key, sec));
                        SettingsStore.Save();
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the setting"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "backendAuto":
            case "setBackend":
                AppState.Settings.DlssNrBackend = action == "backendAuto" ? "auto" : WebBridge.Str(a, "arg");
                SettingsStore.Save();
                Changed();
                break;
            case "setF5Low":
                AppState.Settings.F5LowUpdate = WebBridge.Bool(a, "on");
                SettingsStore.Save();
                Changed();
                break;
            case "f5IniSet":
                if (s.Install is { } m)
                {
                    var ini = Path.Combine(m.TargetDir, "OptiScaler.ini");
                    try { DlssNrAmd.IniSet(ini, "DlssNr", WebBridge.Str(a, "key"), WebBridge.Str(a, "value")); }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the setting"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "showNightly": OptiFeed.ShowChannelForGame(g.Id, OptiChannel.Nightly, null); break;
            case "showF5": s.Dlss5Method = Dlss5.F5; SettingsStore.Save(); OptiFeed.ShowChannelForGame(g.Id, OptiChannel.Fork, Dlss5.F5Repo); break;
            case "openF5Repo": GameLauncher.OpenUri("https://github.com/" + Dlss5.F5Repo); break;
            case "openLog":
                if (s.Install is { } mi)
                {
                    var fn = WebBridge.Str(a, "arg");
                    var p = string.IsNullOrEmpty(fn) ? mi.TargetDir : Path.Combine(mi.TargetDir, fn);
                    if (Directory.Exists(p) || File.Exists(p)) Shell.Open(p);
                }
                break;
        }
    }

    static async Task RunDlss5StepAsync(string actId)
    {
        if (G is not { } g || S is not { } s) return;
        switch (actId)
        {
            case "pickModel": if (await PickAndStoreDlssNrAsync()) await SyncDlssNrAsync(g, s); Changed(); break;
            case "prepareAmd": await PrepareAmdAsync(g, s); break;
            case "putAmdReShade": await PutAmdReShadeAsync(g, s, false); break;
            case "putAmd": await PutAmdAsync(g, s, false); break;
            case "showNightly": OptiFeed.ShowChannelForGame(g.Id, OptiChannel.Nightly, null); break;
            case "showF5": s.Dlss5Method = Dlss5.F5; SettingsStore.Save(); OptiFeed.ShowChannelForGame(g.Id, OptiChannel.Fork, Dlss5.F5Repo); break;
            case "modelInGameOn":
                if (!File.Exists(DlssNr.StoredPath) && !await PickAndStoreDlssNrAsync()) break;
                s.DlssNrChoice = true == AppState.Settings.UseDlssNr ? null : true;
                SettingsStore.Save();
                await SyncDlssNrAsync(g, s);
                Changed();
                break;
            case "backendAuto":
                AppState.Settings.DlssNrBackend = "auto";
                SettingsStore.Save();
                Changed();
                break;
        }
    }

    static async Task<bool> PickAndStoreDlssNrAsync()
    {
        var file = await Pickers.PickFileAsync(App.Window, ".dll");
        if (file is null) return false;
        try
        {
            await DlssNr.StoreAsync(file, _cts.Token);
            App.Window?.ShowSuccess(L.F("{0} {1} stored: forks and custom builds that need it get it when installed.", DlssNr.FileName, DlssNr.Version(DlssNr.StoredPath)));
            return true;
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not store the DLSS NR model file"), ex.Message); return false; }
    }

    static async Task SyncDlssNrAsync(Game g, GameSettings s)
    {
        if (s.Install is { } m)
        {
            var stored = DlssNr.ActiveFor(s, AppState.Settings);
            bool had = m.Files.ContainsKey(DlssNr.FileName);
            try
            {
                bool changed = await Task.Run(() =>
                {
                    OptiInstaller.EnsureNotRunning(m.TargetDir);
                    bool c = false;
                    if (had && stored is not null && m.Files.TryGetValue(DlssNr.FileName, out var hash) && hash != OptiInstaller.Hash(stored)) c = DlssNr.Sync(m, null);
                    return DlssNr.Sync(m, stored) || c;
                });
                SettingsStore.Save();
                bool has = m.Files.ContainsKey(DlssNr.FileName);
                if (changed && has != had) App.Window?.ShowSuccess(has ? L.F("{0} added to the OptiScaler install of {1}.", DlssNr.FileName, g.Title) : L.F("{0} removed from the OptiScaler install of {1}.", DlssNr.FileName, g.Title));
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Could not update the DLSS NR model file"), ex.Message, ex); }
            OptiFeed.Changed();
            GameFeed.RefreshMods(g.Id);
        }
    }

    static async Task PrepareAmdAsync(Game g, GameSettings s)
    {
        if (_dlss5Busy is not null || GameJobs.Busy(g.Id)) return;
        try
        {
            var release = await DlssNrAmd.LatestAsync(_cts.Token, fresh: true) ?? throw new InvalidOperationException(L.T("GitLab lists no Windows package of DLSSNR-AMD."));
            var dll = File.Exists(DlssNr.StoredPath) && Dlss5.AmdCanRead(DlssNr.StoredPath) ? DlssNr.StoredPath : null;
            if (dll is null)
            {
                App.Window?.ShowInfo(L.F("Pick NVIDIA's {0} 310.9.16 (all networks) or 310.8.0: only its weights are read.", DlssNr.FileName));
                dll = await Pickers.PickFileAsync(App.Window, ".dll");
                if (dll is null) return;
                if (!File.Exists(DlssNr.StoredPath)) { try { await DlssNr.StoreAsync(dll, _cts.Token); } catch { } }
            }
            _dlss5Busy = L.T("Starting…");
            Changed();
            var progress = new Progress<(string Step, double? Share)>(p => { _dlss5Busy = p.Share is { } sh ? $"{p.Step} {sh:P0}" : p.Step; Changed(); });
            var stage = await Task.Run(() => DlssNrAmd.PrepareAsync(release, dll, progress, _cts.Token));
            _dlss5Busy = null;
            App.Window?.ShowSuccess(L.F("DLSSNR-AMD {0} is ready: {1}.", stage.Tag, string.Join(", ", stage.Networks)));
            if (s.Install?.DlssNrAmd is { } info && info.Tag != stage.Tag) await PutAmdAsync(g, s, false);
            else if (s.DlssNrAmdReShade is { } rinfo && rinfo.Tag != stage.Tag) await PutAmdReShadeAsync(g, s, false);
        }
        catch (OperationCanceledException) { _dlss5Busy = null; }
        catch (Exception ex) { _dlss5Busy = null; App.Window?.ShowError(L.T("Could not prepare DLSSNR-AMD"), ex.Message, ex); }
        Changed();
    }

    static string DefaultNetwork(DlssNrAmdStage stage, Dlss5Gpu tier) => stage.Networks.Contains("CC_SMALL_FP8") ? "CC_SMALL_FP8" : "CC_SILVER_AARDWOLD";

    static async Task PutAmdAsync(Game g, GameSettings s, bool reset)
    {
        if (s.Install is not { } m || DlssNrAmd.Stage() is not { } stage || _dlss5Busy is not null || GameJobs.Busy(g.Id)) return;
        var (tier, _) = Dlss5.Detect();
        string network = DlssNrAmd.GetAt(m.TargetDir, "Network", "Model") ?? DefaultNetwork(stage, tier);
        if (!stage.Networks.Contains(network)) network = DefaultNetwork(stage, tier);
        _dlss5Busy = L.T("Putting DLSSNR-AMD in…");
        Changed();
        try
        {
            await Task.Run(() =>
            {
                if (reset) { DlssNrAmd.Remove(m); DlssNrAmd.ForgetSavedIni(m.TargetDir); }
                DlssNrAmd.Apply(m, network, renoDx: DlssNrAmd.GetAt(m.TargetDir, "RenoDX", "Enabled") != "0");
            });
            s.Dlss5Method = Dlss5.Amd;
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("{0}: DLSSNR-AMD {1} is in. Turn on DLSS, FSR or XeSS in the game; End opens NR Control.", g.Title, stage.Tag));
        }
        catch (Exception ex) { SettingsStore.Save(); App.Window?.ShowError(L.T("Could not put DLSSNR-AMD in"), ex.Message, ex); }
        finally { _dlss5Busy = null; RefreshAll(); OptiFeed.Changed(); GameFeed.RefreshMods(g.Id); }
    }

    static async Task TakeOutAmdAsync()
    {
        if (G is not { } g || S is not { } s || s.Install is not { } m || _dlss5Busy is not null || GameJobs.Busy(g.Id)) return;
        _dlss5Busy = L.T("Taking DLSSNR-AMD out…");
        Changed();
        try
        {
            await Task.Run(() => { OptiInstaller.EnsureNotRunning(m.TargetDir); DlssNrAmd.Remove(m); });
            s.Dlss5Method = null;
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("{0}: DLSSNR-AMD taken out; OptiScaler stays.", g.Title));
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not take DLSSNR-AMD out"), ex.Message, ex); }
        finally { _dlss5Busy = null; RefreshAll(); OptiFeed.Changed(); GameFeed.RefreshMods(g.Id); }
    }

    static async Task PutAmdReShadeAsync(Game g, GameSettings s, bool reset)
    {
        if (Target is not { } target || DlssNrAmd.Stage() is not { } stage || _dlss5Busy is not null || GameJobs.Busy(g.Id)) return;
        var (tier, _) = Dlss5.Detect();
        var old = s.DlssNrAmdReShade;
        var at = old?.TargetDir ?? target;
        string network = DlssNrAmd.GetAt(at, "Network", "Model") ?? DefaultNetwork(stage, tier);
        if (!stage.Networks.Contains(network)) network = DefaultNetwork(stage, tier);
        bool renoDx = DlssNrAmd.GetAt(at, "RenoDX", "Enabled") != "0";
        var route = AmdRoute(s);
        _dlss5Busy = L.T("Putting DLSSNR-AMD in…");
        Changed();
        try
        {
            await Task.Run(() =>
            {
                if (reset && old is not null) { DlssNrAmd.RemoveReShade(s); DlssNrAmd.ForgetSavedReShadeIni(at); }
                DlssNrAmd.ApplyReShade(s, at, route, network, renoDx);
            });
            s.Dlss5Method = Dlss5.Amd;
            s.Dlss5AmdWay = "reshade";
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("{0}: DLSSNR-AMD {1} is in through ReShade. In game, Home opens ReShade.", g.Title, stage.Tag));
        }
        catch (Exception ex) { SettingsStore.Save(); App.Window?.ShowError(L.T("Could not put DLSSNR-AMD in"), ex.Message, ex); }
        finally { _dlss5Busy = null; RefreshAll(); GameFeed.RefreshMods(g.Id); }
    }

    static async Task TakeOutAmdReShadeAsync()
    {
        if (G is not { } g || S is not { } s || s.DlssNrAmdReShade is not { } info || _dlss5Busy is not null || GameJobs.Busy(g.Id)) return;
        _dlss5Busy = L.T("Taking DLSSNR-AMD out…");
        Changed();
        try
        {
            await Task.Run(() => { OptiInstaller.EnsureNotRunning(info.TargetDir); DlssNrAmd.RemoveReShade(s); });
            s.Dlss5Method = null;
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("{0}: DLSSNR-AMD and its ReShade taken out; the game's own files are back.", g.Title));
        }
        catch (Exception ex) { SettingsStore.Save(); App.Window?.ShowError(L.T("Could not take DLSSNR-AMD out"), ex.Message, ex); }
        finally { _dlss5Busy = null; RefreshAll(); GameFeed.RefreshMods(g.Id); }
    }

    internal static async Task<bool> AutoPickDlssNrAsync() => await PickAndStoreDlssNrAsync();

    internal static async Task<bool> AutoPrepareAmdAsync(string gameId)
    {
        if (!Is(gameId)) Open(gameId);
        if (DlssNrAmd.Stage() is null && G is { } g && S is { } s) await PrepareAmdAsync(g, s);
        return DlssNrAmd.Stage() is not null;
    }

    internal static async Task<bool> AutoPutAmdAsync(string gameId)
    {
        if (!Is(gameId)) Open(gameId);
        if (G is { } g && S is { } s) { await PutAmdAsync(g, s, false); return s.Install?.DlssNrAmd is not null; }
        return false;
    }

    internal static async Task<bool> AutoPutAmdReShadeAsync(string gameId)
    {
        if (!Is(gameId)) Open(gameId);
        if (G is { } g && S is { } s) { await PutAmdReShadeAsync(g, s, false); return s.DlssNrAmdReShade is not null; }
        return false;
    }

    internal static async Task AutoFinishF5Async(string gameId)
    {
        if (!Is(gameId)) Open(gameId);
        if (G is null || S is not { } s) return;
        for (int i = 0; i < 6; i++)
        {
            var (tier, gpu) = Dlss5.Detect();
            var next = BuildParts(s, Dlss5.F5, tier, gpu, Target, out _).FirstOrDefault(p => !p.Done);
            if (next?.ActId is null) break;
            await RunDlss5StepAsync(next.ActId);
            if (next.Stops || !Is(gameId)) break;
            var after = BuildParts(s, Dlss5.F5, tier, gpu, Target, out _).FirstOrDefault(p => !p.Done);
            if (after is null || after.Title == next.Title) break;
        }
    }
}
