using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Ini;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>ReShade section of the Mods tab: versions, edition, OptiScaler loading bridge, presets, ReShade.ini settings, saved installers.</summary>
internal static partial class ModsFeed
{
    static List<string> _rsVersions = [];
    static bool _rsVersionsLoaded;
    static string? _rsSelectedVersion;
    static string? _reShadeFootprint;
    static string? _reShadeFootprintDir;
    static System.Threading.Timer? _rsWatch;

    static readonly (string Path, string Name, string Info, string Kind)[] RsQuickKeys =
    [
        ("GENERAL/PerformanceMode", "Performance mode", "Effects are compiled once and load faster. Turn it off to change effects in game.", "bool"),
        ("OVERLAY/ShowFPS", "Show FPS", "ReShade's frame rate counter in a corner of the game.", "bool"),
        ("OVERLAY/ShowFrameTime", "Show frame time", "The time each frame takes, beside the FPS.", "bool"),
        ("OVERLAY/ShowClock", "Show clock", "The time of day in a corner of the game.", "bool"),
        ("OVERLAY/TutorialProgress", "Skip the tutorial", "ReShade's first-start tutorial is not shown.", "tutorial"),
        ("INPUT/KeyOverlay", "Open ReShade's menu", "The key that opens ReShade in game (Home unless changed).", "key"),
        ("INPUT/KeyEffects", "Effects on / off", "Turns every effect off and on again, to compare.", "key"),
        ("INPUT/KeyScreenshot", "Screenshot", "Saves a screenshot with the effects.", "key"),
        ("SCREENSHOT/SavePath", "Screenshots folder", "Where ReShade's screenshots go.", "folder"),
    ];

    static async Task LoadReShadeVersionsAsync(CancellationToken ct)
    {
        if (_rsVersionsLoaded) return;
        try
        {
            _rsVersions = await Core.Mods.ReShade.GetVersionsAsync(ct: ct);
            _rsVersionsLoaded = true;
            Changed();
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web ReShade versions: {ex.Message}"); }
    }

    static void MeasureReShadeFootprint()
    {
        var dir = Target;
        var found = dir is null ? null : Core.Mods.ReShade.Detect(dir);
        if (dir is null || found is null) { _reShadeFootprint = null; _reShadeFootprintDir = null; return; }
        if (_reShadeFootprintDir == dir + "|" + found.Path && _reShadeFootprint is not null) return;
        var probe = found.Path;
        _reShadeFootprintDir = dir + "|" + probe;
        _ = Task.Run(() =>
        {
            long size = 0;
            int files = 0;
            foreach (var f in new[] { probe, Path.Combine(dir, "ReShade.ini"), Path.Combine(dir, "ReShade.log"), Path.Combine(dir, "ReShadePreset.ini") })
                if (File.Exists(f)) { size += new FileInfo(f).Length; files++; }
            foreach (var sub in new[] { "reshade-shaders", ReShadePresets.Folder })
            {
                var d = Path.Combine(dir, sub);
                if (!Directory.Exists(d)) continue;
                foreach (var f in Directory.EnumerateFiles(d, "*", SearchOption.AllDirectories)) { size += new FileInfo(f).Length; files++; }
            }
            return L.F("{0} files, {1} in the game folder (shaders and presets included)", files, DiskUsage.Format(size));
        }).ContinueWith(t =>
        {
            if (t.IsCompletedSuccessfully) { _reShadeFootprint = t.Result; Changed(); }
        });
    }

    static JsonObject BuildReShade(Game g, GameSettings s, string? dir, bool busy)
    {
        var found = _reShade ?? (dir is null ? null : Core.Mods.ReShade.Detect(dir));
        bool optiIni = dir is not null && File.Exists(Path.Combine(dir, "OptiScaler.ini"));
        bool? optiLoads = dir is null ? null : Core.Mods.ReShade.OptiLoadsReShade(dir);
        var opti = _opti ?? (dir is null ? null : OptiDetector.Detect(dir));
        bool idle = found is { LoadedByOpti: true } && optiLoads != true;

        var versions = _rsVersions.Count > 0 ? _rsVersions : Core.Mods.ReShade.Saved().Select(x => x.Release.Version).Distinct().ToList();
        var latestVersion = versions.FirstOrDefault();
        var updateAvailable = found is not null && ModUpdates.IsReShadeNewer(found.Version, latestVersion) ? latestVersion : null;
        var vArr = new JsonArray();
        for (int i = 0; i < versions.Count; i++)
            vArr.Add((JsonNode)new JsonObject { ["version"] = versions[i], ["label"] = i == 0 ? L.F("Latest  ({0})", versions[i]) : versions[i] });
        var selVer = _rsSelectedVersion is { Length: > 0 } sv && versions.Contains(sv) ? sv : versions.FirstOrDefault() ?? "";

        bool addon = s.ReShade.Addon ?? false;
        string title = found is null ? L.T("ReShade is not installed in this game")
            : idle ? L.F("ReShade {0} is in the folder but nothing loads it", found.Version)
            : L.F("ReShade {0} is installed", found.Version);
        string sub = dir is null ? L.T("Pick the game exe first (the gear beside Play → Change game exe).")
            : found is null ? L.F("Run the installer below. It goes next to the game exe: {0}", dir)
            : idle ? L.F("{0} is only loaded by OptiScaler with LoadReshade on. Turn it on below, or remove ReShade.", found.FileName)
            : found.LoadedByOpti ? L.F("As {0}, loaded by OptiScaler", found.FileName) + "."
            : L.F("As {0}", found.FileName) + (s.ReShade.Addon is { } a ? "  ·  " + L.F("last installer: {0}", a ? L.T("full add-on support") : L.T("standard")) : "");

        // Presets
        var presets = new JsonArray();
        if (dir is not null)
        {
            try
            {
                foreach (var p in ReShadePresets.List(dir))
                {
                    var info = L.N(p.Techniques.Count, "{0} effect", "{0} effects") + $"  ·  {p.Modified:d MMM yyyy}" + (p.Imported ? "  ·  " + L.T("imported") : "");
                    var missing = p.MissingShaders.Count > 0 ? L.N(p.MissingShaders.Count, "{0} shader missing", "{0} shaders missing") : null;
                    presets.Add((JsonNode)new JsonObject
                    {
                        ["path"] = p.Path,
                        ["name"] = p.Name,
                        ["active"] = p.Active,
                        ["info"] = info,
                        ["missing"] = missing,
                        ["tip"] = p.Path + "\n\n" + L.T("Effects") + ": " + string.Join(", ", p.Techniques.Take(30)) + (p.Techniques.Count > 30 ? "…" : "")
                            + (p.MissingShaders.Count > 0 ? "\n\n" + L.T("Not in reshade-shaders (install them with ReShade's setup or copy them there):") + " " + string.Join(", ", p.MissingShaders) : ""),
                    });
                }
            }
            catch { }
        }

        // Settings from ReShade.ini
        JsonObject? iniObj = null;
        var rsIniPath = dir is null ? null : Path.Combine(dir, "ReShade.ini");
        if (rsIniPath is not null && File.Exists(rsIniPath))
        {
            try
            {
                var doc = IniDocument.Load(rsIniPath);
                var quick = new JsonArray();
                foreach (var (key, name, info, kind) in RsQuickKeys)
                {
                    if (doc.Find(key) is not { } e) continue;
                    string? disp = kind switch
                    {
                        "key" => ReShadeKeys.KeyName(e.Value),
                        "folder" => (e.Value.Trim().Trim('"') is { Length: > 0 } fv ? (Path.IsPathRooted(fv) ? fv : Path.GetFullPath(Path.Combine(dir!, fv))) : dir!),
                        _ => null,
                    };
                    quick.Add((JsonNode)new JsonObject
                    {
                        ["path"] = e.Section + "/" + e.Key,
                        ["section"] = e.Section,
                        ["key"] = e.Key,
                        ["name"] = L.T(name),
                        ["info"] = L.T(info),
                        ["kind"] = kind,
                        ["value"] = e.Value,
                        ["on"] = kind == "bool" ? e.Value.Trim() == "1" : kind == "tutorial" && int.TryParse(e.Value, out var tv) && tv >= 4,
                        ["display"] = disp,
                    });
                }
                var all = new JsonArray();
                foreach (var sec in doc.Entries.GroupBy(e => e.Section))
                {
                    var entries = new JsonArray();
                    foreach (var e in sec)
                        entries.Add((JsonNode)new JsonObject
                        {
                            ["section"] = e.Section,
                            ["key"] = e.Key,
                            ["value"] = e.Value,
                            ["isBool"] = e.Value.Trim() is "0" or "1",
                            ["on"] = e.Value.Trim() == "1",
                        });
                    all.Add((JsonNode)new JsonObject { ["name"] = sec.Key.ToUpperInvariant(), ["entries"] = entries });
                }
                iniObj = new JsonObject
                {
                    ["running"] = OptiInstaller.RunningGameProcess(dir!) is not null,
                    ["count"] = doc.Entries.Count,
                    ["quick"] = quick,
                    ["all"] = all,
                };
            }
            catch (Exception ex) { iniObj = new JsonObject { ["error"] = L.F("Could not read ReShade.ini: {0}", ex.Message) }; }
        }

        // Saved installers
        var saved = new JsonArray();
        foreach (var (release, path, size, date) in Core.Mods.ReShade.Saved())
            saved.Add((JsonNode)new JsonObject
            {
                ["path"] = path,
                ["version"] = release.Version,
                ["addon"] = release.Addon,
                ["title"] = $"ReShade {release.Version}",
                ["detail"] = $"{(release.Addon ? L.T("Full add-on support") : L.T("Standard"))}  ·  {DiskUsage.Format(size)}  ·  {date:d MMM yyyy}",
            });

        return new JsonObject
        {
            ["installed"] = found is not null,
            ["tone"] = found is null ? "unknown" : idle ? "partial" : "good",
            ["title"] = title,
            ["sub"] = sub,
            ["footprint"] = found is not null ? _reShadeFootprint ?? L.T("Measuring ReShade's files…") : null,
            ["versions"] = vArr,
            ["selectedVersion"] = selVer,
            ["addon"] = addon,
            ["editionHint"] = addon
                ? L.T("Needed by RenoDX and other add-ons. Use it only in single-player games: online games with anti-cheat may block or ban add-on builds.")
                : L.T("The usual build, fine for shaders and presets. RenoDX needs the full add-on support edition."),
            ["optiIni"] = optiIni,
            ["throughOpti"] = found is { LoadedByOpti: true } && optiLoads == true,
            ["optiReplaced"] = optiIni && opti is null && found is not null && !found.LoadedByOpti,
            ["optiDllMissing"] = optiIni && opti is null && found is { LoadedByOpti: true },
            ["presets"] = presets,
            ["hasPresetsDir"] = dir is not null && Directory.Exists(Path.Combine(dir, ReShadePresets.Folder)),
            ["ini"] = iniObj,
            ["hasIni"] = rsIniPath is not null && File.Exists(rsIniPath),
            ["hasShaders"] = dir is not null && Directory.Exists(Path.Combine(dir, "reshade-shaders")),
            ["hasLog"] = dir is not null && File.Exists(Path.Combine(dir, "ReShade.log")),
            ["saved"] = saved,
            ["busy"] = busy,
            ["updateAvailable"] = updateAvailable,
            ["notify"] = new JsonObject
            {
                ["on"] = s.ModNotify.ReShade,
                ["text"] = L.F("A Windows notification when a new ReShade version comes out, for {0} only.", g.Title),
            },
        };
    }

    static async Task ReShadeDoAsync(string action, string arg, string extra)
    {
        if (G is not { } g || S is not { } s) return;
        var dir = Target;
        switch (action)
        {
            case "setVersion": _rsSelectedVersion = arg; Changed(); break;
            case "notify":
                await ModUpdates.SetFollowedAsync(AppState.Settings, g, ModUpdates.ReShadeKind, arg == "on", CancellationToken.None);
                SettingsStore.Save();
                App.Window?.ModFollowChanged();
                Changed();
                break;
            case "setEdition":
                s.ReShade.Addon = arg == "addon";
                SettingsStore.Save();
                Changed();
                break;
            case "install":
                {
                    if (GameJobs.Busy(g.Id)) break;
                    var versions = _rsVersions.Count > 0 ? _rsVersions : Core.Mods.ReShade.Saved().Select(x => x.Release.Version).Distinct().ToList();
                    var ver = _rsSelectedVersion is { Length: > 0 } sv && versions.Contains(sv) ? sv : versions.FirstOrDefault();
                    if (ver is null) break;
                    var release = new ReShadeRelease(ver, s.ReShade.Addon ?? false);
                    var job = GameJobs.TryStart(g.Id, g.Title, "reshade", "ReShade");
                    if (job is null) break;
                    Changed();
                    try
                    {
                        var path = await Core.Mods.ReShade.DownloadAsync(release, new Progress<double>(p => GameJobs.Report(job, p)), job.Token);
                        StartReShadeInstaller(path, release);
                    }
                    catch (OperationCanceledException) { }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not get ReShade"), ex.Message, ex); }
                    finally { GameJobs.End(job); Changed(); }
                }
                break;
            case "uninstall":
                await RemoveReShadeAsync();
                RefreshAll();
                GameFeed.RefreshMods(g.Id);
                OptiFeed.Changed();
                break;
            case "loadThroughOpti":
                if (dir is not null)
                {
                    if (GameJobs.InTheWay(g.Id, g.Title)) break;
                    if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); break; }
                    var optiDll = s.Install?.DllName ?? (OptiDetector.Detect(dir) is null ? "dxgi.dll" : null);
                    try
                    {
                        var result = await Task.Run(() => Core.Mods.ReShade.LoadThroughOpti(dir, s, optiDll));
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(result.Message);
                        RefreshAll();
                        OptiFeed.Changed();
                        GameFeed.RefreshMods(g.Id);
                        if (result.OptiDllReplaced && s.Install is null)
                            App.Window?.ShowInfo(L.T("ReShade had written over OptiScaler's DLL: install OptiScaler again from the OptiScaler tab. ReShade stays as ReShade64.dll."));
                        else if (result.OptiDllReplaced && s.Install is not null &&
                            await WebDialogs.ConfirmAsync(L.T("Reinstall OptiScaler?"), L.T("ReShade's installer had written over OptiScaler's DLL. Reinstall OptiScaler now, with your settings? ReShade stays as ReShade64.dll."), L.T("Reinstall")))
                        {
                            GameFeed.ShowTab("opti/install");
                            await OptiFeed.ReinstallForGameAsync(g.Id);
                        }
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not set it up"), ex.Message, ex); }
                }
                break;
            case "stopThroughOpti":
                if (dir is not null && !GameJobs.InTheWay(g.Id, g.Title))
                {
                    try
                    {
                        var msg = await Task.Run(() => Core.Mods.ReShade.StopLoadingThroughOpti(dir, s));
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(msg);
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not undo it"), ex.Message, ex); }
                    RefreshAll();
                    OptiFeed.Changed();
                    GameFeed.RefreshMods(g.Id);
                }
                break;
            case "presetToggle":
                if (dir is not null)
                {
                    try
                    {
                        bool on = extra == "1";
                        ReShadePresets.SetActive(dir, on ? arg : null);
                        var name = ReShadePresets.List(dir).FirstOrDefault(x => x.Path == arg)?.Name ?? Path.GetFileNameWithoutExtension(arg);
                        App.Window?.ShowSuccess(on ? L.F("ReShade will load \"{0}\". In game it can still be changed from its menu.", name) : L.T("ReShade will load its default preset."));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the preset"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "presetDelete":
                if (dir is not null && ReShadePresets.List(dir).FirstOrDefault(x => x.Path == arg) is { } p)
                {
                    if (!await WebDialogs.ConfirmAsync(L.F("Delete the preset \"{0}\"?", p.Name),
                            L.F("Deletes {0}", p.Path) + (p.Active ? "\n\n" + L.T("It is the active one: ReShade goes back to its default preset.") : ""), L.T("Delete"), danger: true))
                        break;
                    try { ReShadePresets.Delete(dir, p); }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not delete the preset"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "presetImport":
                if (dir is not null)
                {
                    var files = await Pickers.PickFilesAsync(App.Window, ".ini", ".txt");
                    if (files.Count == 0) break;
                    try
                    {
                        var added = await Task.Run(() => ReShadePresets.Import(dir, files));
                        App.Window?.ShowSuccess(L.N(added.Count, "{0} preset imported. Turn it on to use it.", "{0} presets imported. Turn one on to use it."));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not import the preset"), ex.Message, ex); }
                    Changed();
                }
                break;
            case "iniSet":
                if (dir is not null)
                {
                    var parts = arg.Split('/', 2);
                    var iniPath = Path.Combine(dir, "ReShade.ini");
                    if (parts.Length == 2 && File.Exists(iniPath))
                    {
                        try
                        {
                            var doc = IniDocument.Load(iniPath);
                            doc.Set(parts[0], parts[1], extra);
                            doc.Save();
                        }
                        catch (Exception ex) { App.Window?.ShowError(L.T("Could not save ReShade.ini"), ex.Message, ex); }
                        Changed();
                    }
                }
                break;
            case "iniFolder":
                if (dir is not null)
                {
                    var picked = await Pickers.PickFolderAsync(App.Window);
                    var parts = arg.Split('/', 2);
                    var iniPath = Path.Combine(dir, "ReShade.ini");
                    if (picked is not null && parts.Length == 2 && File.Exists(iniPath))
                    {
                        try { var doc = IniDocument.Load(iniPath); doc.Set(parts[0], parts[1], picked); doc.Save(); }
                        catch (Exception ex) { App.Window?.ShowError(L.T("Could not save ReShade.ini"), ex.Message, ex); }
                        Changed();
                    }
                }
                break;
            case "openFile":
                if (dir is not null)
                {
                    var fp = arg is "ini" ? Path.Combine(dir, "ReShade.ini") : arg is "log" ? Path.Combine(dir, "ReShade.log") : extra;
                    if (File.Exists(fp)) GameLauncher.OpenWith(fp);
                }
                break;
            case "openFolder":
                if (dir is not null)
                {
                    var f = arg switch { "shaders" => Path.Combine(dir, "reshade-shaders"), "presets" => Path.Combine(dir, ReShadePresets.Folder), _ => dir };
                    Directory.CreateDirectory(f);
                    GameLauncher.OpenFolder(f);
                }
                break;
            case "runSaved":
                {
                    var match = Core.Mods.ReShade.Saved().FirstOrDefault(x => x.Path == arg);
                    if (match.Path is not null) StartReShadeInstaller(match.Path, match.Release);
                    Changed();
                }
                break;
            case "deleteSaved":
                {
                    var match = Core.Mods.ReShade.Saved().FirstOrDefault(x => x.Path == arg);
                    if (match.Path is not null && await WebDialogs.ConfirmAsync(L.F("Delete ReShade {0}?", match.Release.Version),
                            L.F("Removes the saved installer:\n{0}\n\nReShade stays installed in your games.", match.Path), L.T("Delete"), danger: true))
                    {
                        try { Core.Mods.ReShade.Delete(match.Path); } catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
                        Changed();
                    }
                }
                break;
        }
    }

    static void StartReShadeInstaller(string installer, ReShadeRelease release)
    {
        if (G is not { } g || S is not { } s) return;
        var exe = GameScanner.EffectiveExe(g, s);
        Core.Mods.ReShade.RunInstaller(installer, exe);
        s.ReShade.Addon = release.Addon;
        s.ReShade.InstallerVersion = release.Version;
        SettingsStore.Save();
        App.Window?.ShowInfo(Target is { } d && File.Exists(Path.Combine(d, "OptiScaler.ini"))
            ? L.T("ReShade's setup is open. When it finishes, come back here and press Load ReShade through OptiScaler.")
            : L.T("ReShade's setup is open. When it finishes, come back here."));
        WatchReShadeInstall();
    }

    static void WatchReShadeInstall()
    {
        var watchDir = Target;
        if (watchDir is null) return;
        var before = Core.Mods.ReShade.Detect(watchDir)?.Version;
        int ticks = 0;
        lock (WatchLock)
        {
            _rsWatch?.Dispose();
            _rsWatch = new System.Threading.Timer(_ =>
            {
                if (++ticks > 200 || !_open)
                {
                    lock (WatchLock) { _rsWatch?.Dispose(); _rsWatch = null; }
                    return;
                }
                var now = Core.Mods.ReShade.Detect(watchDir)?.Version;
                if (now == before) return;
                lock (WatchLock) { _rsWatch?.Dispose(); _rsWatch = null; }
                WebFeeds.Later("mods.rs", () => { RefreshAll(); if (G is { } gg) GameFeed.RefreshMods(gg.Id); OptiFeed.Changed(); });
            }, null, TimeSpan.FromSeconds(3), TimeSpan.FromSeconds(3));
        }
    }

    static async Task RemoveReShadeAsync()
    {
        if (G is not { } g || S is not { } s || GameJobs.InTheWay(g.Id, g.Title)) return;
        var dir = Target;
        if (dir is null || Core.Mods.ReShade.Detect(dir) is not { } found) return;
        if (OptiInstaller.RunningGameProcess(dir) is { } running) { App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running)); return; }
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.T("Remove ReShade from this game?"),
                L.F("Deletes {0} from the game folder. ReShade.ini, presets and shaders are kept.", found.FileName), L.T("Remove"), danger: true))
            return;
        try
        {
            var msg = await Task.Run(() => Core.Mods.ReShade.Uninstall(dir, s));
            SettingsStore.Save();
            App.Window?.ShowSuccess(msg);
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not remove ReShade"), ex.Message, ex); }
    }
}
