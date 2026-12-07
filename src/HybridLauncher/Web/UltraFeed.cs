using System.Globalization;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using HybridLauncher.Core;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The game page's Ultra+ tab on the web ("ultra" feed + "ultra.do" commands): mod matching &amp; game picker, versions,
/// install / update / uninstall, optional add-ons, and UltraPlusConfig.ini settings + presets + CustomSettings.ini.
/// </summary>
internal static partial class UltraFeed
{
    static string? _gameId;
    static bool _open;
    static CancellationTokenSource _cts = new();

    static List<UltraGame> _games = [];
    static List<UltraFile> _builds = [];
    static List<UltraFile> _addonFiles = [];
    static UltraEntry? _entry;
    static string? _selectedFile;
    static bool _ownUe4ss;
    static bool _loaded;
    static bool _loading;
    static bool _busy;

    static Dictionary<string, string>? _undoValues;

    /// <summary>GamePage: the Settings section (and its sub-tab) only when the mod's UltraPlusConfig.ini is there to edit.</summary>
    public static bool HasSettings(string id) =>
        Is(id) && _entry?.Layout.ConfigDir is { } dir && File.Exists(Path.Combine(dir, UltraPlus.ConfigFile));

    /// <summary>GamePage: the Add-ons section (and its sub-tab) only when this game's Ultra+ mod has add-ons (WinUI's AddonsShown).</summary>
    public static bool HasAddons(string id) =>
        Is(id) && _entry is { } e && AppState.Find(id) is { } g && UltraPlus.Addons(e.Ultra, _addonFiles, g.Store == GameStore.Xbox).Any();

    /// <summary>The Ultra+ sections a game shows: Settings and Add-ons only when there is something in them.</summary>
    public static bool ShowsSection(string id, string section) => section switch
    {
        "settings" => HasSettings(id),
        "addons" => HasAddons(id),
        _ => true,
    };

    static bool Is(string? id) => _gameId is not null && id is not null && id.Equals(_gameId, StringComparison.OrdinalIgnoreCase);
    static Game? G => _gameId is null ? null : AppState.Find(_gameId);
    static GameSettings? S => _gameId is null ? null : AppState.Settings.For(_gameId);

    public static void Register()
    {
        WebBridge.On("ultra.open", a => { Open(WebBridge.Str(a, "id")); return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("ultra.close", _ => { _open = false; return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("ultra.do", async a => { await DoAsync(a); return null; });
        UltraPlusLibrary.Changed += () => { if (_open && !_busy) _ = LoadAsync(false); };
        GameJobs.Changed += id => { if (Is(id)) Changed(); };
        GameJobs.Progress += job => { if (Is(job.GameId) && job.Kind == "ultra") Changed(); };
    }

    public static void Changed() => WebFeeds.Later("ultra", Push);

    static void Push()
    {
        if (!_open || _gameId is null || G is null) return;
        try { WebFeeds.Send("ultra", Build()); }
        catch (Exception ex) { Log.Error("Ultra+ tab feed", ex); }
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
            _entry = null;
            _selectedFile = null;
            _undoValues = null;
            _ownUe4ss = S?.UltraPlus?.OwnUe4ss ?? false;
        }
        _ = LoadAsync(false);
        Push();
    }

    static async Task LoadAsync(bool force)
    {
        if (G is not { } g || S is not { } s) return;
        var ct = _cts.Token;
        _loading = true;
        if (!_loaded) Changed();
        try
        {
            // The match, versions and install button need only the games and the builds: the tab is drawn with those, as the
            // XAML tab is, and the add-ons and setting names fill in when they arrive (before, the tab spun until all four were in).
            var later = Task.WhenAll(
                UltraPlus.GetAddonFilesAsync(force, ct).ContinueWith(t => { if (t.IsCompletedSuccessfully) _addonFiles = t.Result; }),
                UltraPlus.LoadSettingTextsAsync(ct));
            await Task.WhenAll(
                UltraPlus.GetGamesAsync(force, ct).ContinueWith(t => { if (t.IsCompletedSuccessfully) _games = t.Result; }),
                UltraPlus.GetModFilesAsync(force, ct).ContinueWith(t => { if (t.IsCompletedSuccessfully) _builds = t.Result; }));
            if (ct.IsCancellationRequested || !Is(g.Id)) return;
            _ = AfterAsync();
            async Task AfterAsync() { try { await later; } catch { } if (Is(g.Id)) Changed(); }
            var match = UltraPlusLibrary.Resolve(g, s, _games);
            _entry = match is null ? null : await Task.Run(() => UltraPlusLibrary.Describe(g, s, match, _builds), ct);
            if (ct.IsCancellationRequested || !Is(g.Id)) return;
            _loaded = true;
            GameFeed.Changed();
            if (_entry is not null)
            {
                var newestStable = _entry.Versions.FirstOrDefault(f => !f.Beta);
                var pref = _entry.Update ?? newestStable ?? _entry.Versions.FirstOrDefault();
                if (_selectedFile is null || !_entry.Versions.Any(v => v.FileName == _selectedFile))
                    _selectedFile = pref?.FileName;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web Ultra+ load: {ex.Message}"); }
        finally { _loading = false; Changed(); }
    }

    static string PresetName(string name) => name.ToLowerInvariant() switch
    {
        "low" => L.T("Low"), "medium" => L.T("Medium"), "high" => L.T("High"), "epic" => L.T("Epic"), "cinematic" => L.T("Cinematic"),
        _ => CultureInfo.InvariantCulture.TextInfo.ToTitleCase(name),
    };

    static string ValueName(string v) => v.ToLowerInvariant() switch
    {
        "game" => L.T("Game default"), "off" => L.T("Off"), "on" => L.T("On"), "veryhigh" => L.T("Very high"),
        _ => Regex.Replace(CultureInfo.InvariantCulture.TextInfo.ToTitleCase(v.Replace('_', ' ')), @"Minus(\d)point(\d)", "-$1.$2").Replace("Minuspoint5", "-0.5").Replace("Minus", "-"),
    };

    static JsonObject Build()
    {
        var g = G!;
        var s = S!;
        var state = s.UltraPlus;
        var job = GameJobs.For(g.Id);
        bool locked = _busy || GameJobs.Busy(g.Id);

        var gamesArr = new JsonArray();
        foreach (var ug in _games.OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase))
            gamesArr.Add((JsonNode)new JsonObject { ["key"] = ug.Key, ["name"] = ug.Name });
        foreach (var ug in UltraPlus.Generic)
            gamesArr.Add((JsonNode)new JsonObject { ["key"] = ug.Key, ["name"] = ug.Name + " (" + L.T("Generic") + ")" });

        if (!_loaded && _loading)
            return new JsonObject { ["id"] = g.Id, ["loading"] = true };

        if (_entry is null)
        {
            return new JsonObject
            {
                ["id"] = g.Id,
                ["loading"] = false,
                ["supported"] = false,
                ["games"] = gamesArr,
                ["pickedKey"] = s.UltraPlusKey ?? "",
                ["emptyTitle"] = _games.Count == 0 ? L.T("Could not reach the Ultra+ server") : L.F("No Ultra+ mod for {0}", g.Name),
                ["emptyDetail"] = _games.Count == 0
                    ? L.T("Hybrid Launcher checks Ultra+'s game list online.")
                    : L.T("Ultra+ targets Unreal Engine 4 and 5 games. If this game runs on Unreal and goes by another name on Ultra+'s list, pick it below."),
            };
        }

        var e = _entry;
        var folder = e.Folder;
        bool mine = state is not null;
        var checks = new JsonArray();
        if (g.NotInstalled)
            checks.Add((JsonNode)new JsonObject { ["ok"] = null, ["title"] = L.F("{0} is not installed: Ultra+ can go in once it is.", g.Title) });
        else if (e.Layout.ExeDir is null)
            checks.Add((JsonNode)new JsonObject { ["ok"] = false, ["title"] = L.T("The game exe was not found"), ["detail"] = L.T("Pick it with the gear beside Play → Change game exe.") });
        else
        {
            checks.Add((JsonNode)new JsonObject
            {
                ["ok"] = folder.Installed,
                ["title"] = mine ? L.F("Ultra+ {0} is installed", state!.Version) + (state.Beta ? " " + L.T("(beta)") : "")
                    : folder.Installed ? L.F("Ultra+ {0} is in the folder, installed outside Hybrid Launcher", folder.Version ?? "?")
                    : L.T("Ultra+ is not installed in this game"),
                ["detail"] = mine ? L.F("{0} files, installed {1:d MMM yyyy, HH:mm}", state!.Files.Count, state.InstalledAt) + (state.OwnUe4ss ? "  ·  " + L.T("your own UE4SS") : "")
                    : folder.Installed ? L.T("Install a version here and Hybrid Launcher takes it over: it can then update and remove it. Your settings stay.") : null,
            });
            if (!e.Ultra.InstallRootOnly)
                checks.Add((JsonNode)new JsonObject
                {
                    ["ok"] = folder.Ue4ss ? true : null,
                    ["title"] = folder.Ue4ss ? L.T("UE4SS is in the game folder") : L.T("UE4SS comes with Ultra+"),
                    ["detail"] = folder.OtherUe4ssMods.Count > 0 ? L.F("Other UE4SS mods here: {0}", string.Join(", ", folder.OtherUe4ssMods)) : null,
                });
            if (OptiDetector.Detect(e.Layout.ExeDir) is { } opti)
            {
                bool clash = opti.FileName.Equals("dwmapi.dll", StringComparison.OrdinalIgnoreCase) && !e.Ultra.InstallRootOnly;
                checks.Add((JsonNode)new JsonObject
                {
                    ["ok"] = !clash,
                    ["title"] = L.F("OptiScaler is here as {0}", opti.FileName),
                    ["detail"] = clash
                        ? L.T("Ultra+ loads UE4SS through dwmapi.dll: reinstall OptiScaler under another file name first (dxgi.dll works for most games).")
                        : L.T("They work together. Use one upscaler setup at a time: OptiScaler's or Ultra+'s."),
                });
            }
        }

        var newestStable = e.Versions.FirstOrDefault(f => !f.Beta);
        var versionsArr = new JsonArray();
        foreach (var v in e.Versions)
        {
            var tags = new List<string>();
            if (v == newestStable) tags.Add(L.T("latest"));
            if (v.Beta) tags.Add(L.T("beta"));
            if (state?.File.Equals(v.FileName, StringComparison.OrdinalIgnoreCase) == true) tags.Add(L.T("installed"));
            versionsArr.Add((JsonNode)new JsonObject
            {
                ["file"] = v.FileName,
                ["label"] = $"v{v.Version}  ·  {v.Published:d MMM yyyy}  ·  {DiskUsage.Format(v.Size)}" + (tags.Count > 0 ? "  ·  " + string.Join(", ", tags) : ""),
            });
        }

        // Add-ons
        var addonsArr = new JsonArray();
        foreach (var (addon, builds) in UltraPlus.Addons(e.Ultra, _addonFiles, g.Store == GameStore.Xbox))
        {
            var inst = state is not null && state.Addons.TryGetValue(addon.FileName, out var a) ? a : null;
            var rival = state?.Addons.Keys.FirstOrDefault(k => !k.Equals(addon.FileName, StringComparison.OrdinalIgnoreCase) && UltraPlus.AddonFamily(k).Equals(UltraPlus.AddonFamily(addon.FileName), StringComparison.OrdinalIgnoreCase));
            var bArr = new JsonArray();
            foreach (var b in builds)
                bArr.Add((JsonNode)new JsonObject { ["file"] = b.FileName, ["label"] = $"v{b.Version}  ·  {b.Published:d MMM yyyy}" + (b.Beta ? "  ·  " + L.T("beta") : "") });
            addonsArr.Add((JsonNode)new JsonObject
            {
                ["key"] = addon.FileName,
                ["name"] = UltraPlus.Spaced(addon.Name),
                ["desc"] = addon.Description,
                ["installed"] = inst is null ? null : L.F("Installed {0}", inst.Version),
                ["update"] = inst is not null && builds[0].Published > inst.Published.AddMinutes(1) ? L.F("{0} is out", builds[0].Version) : null,
                ["replaces"] = rival is null ? null : L.F("replaces {0}", UltraPlus.Spaced(rival)),
                ["builds"] = bArr,
                ["defaultBuild"] = builds.FirstOrDefault(b => !b.Beta)?.FileName ?? builds.FirstOrDefault()?.FileName ?? "",
            });
        }

        // Settings
        JsonObject? settingsObj = null;
        var cfgDir = e.Layout.ConfigDir;
        if (cfgDir is not null && File.Exists(Path.Combine(cfgDir, UltraPlus.ConfigFile)))
        {
            var list = UltraPlus.ReadSettings(cfgDir);
            var vals = UltraPlus.ReadConfig(cfgDir);
            var defs = UltraPlus.Defaults(cfgDir, list);
            var shipped = new JsonArray();
            foreach (var (pn, _) in UltraPlus.ShippedPresets(cfgDir))
                shipped.Add((JsonNode)new JsonObject { ["id"] = pn, ["name"] = PresetName(pn) });
            var ownPresets = new JsonArray();
            var mineP = AppState.Settings.UltraPlusPresets.GetValueOrDefault(e.Ultra.Key);
            if (mineP is not null) foreach (var pn in mineP.Keys.OrderBy(x => x)) ownPresets.Add((JsonNode)JsonValue.Create(pn)!);

            var groups = new JsonArray();
            foreach (var grp in list.GroupBy(x => x.Category).OrderBy(x => UltraPlus.CategoryOrder(x.Key)).ThenBy(x => x.Key))
            {
                var items = new JsonArray();
                foreach (var st in grp.OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase))
                {
                    var cur = vals.GetValueOrDefault(st.Key) ?? st.Default;
                    var def = defs.GetValueOrDefault(st.Key) ?? st.Default;
                    var options = new JsonArray();
                    if (!st.Numeric)
                    {
                        var vList = st.Values.Count > 0 ? st.Values.ToList() : ["off", "on"];
                        if (cur.Length > 0 && !vList.Contains(cur, StringComparer.OrdinalIgnoreCase)) vList.Add(cur);
                        foreach (var v in vList) options.Add((JsonNode)new JsonObject { ["value"] = v, ["label"] = ValueName(v) });
                    }
                    items.Add((JsonNode)new JsonObject
                    {
                        ["key"] = st.Key,
                        ["name"] = st.Name,
                        ["desc"] = st.Description,
                        ["hotkey"] = st.Hotkey,
                        ["numeric"] = st.Numeric,
                        ["isFloat"] = st.IsFloat,
                        ["min"] = st.Min,
                        ["max"] = st.Max,
                        ["step"] = st.Step,
                        ["value"] = cur,
                        ["default"] = def,
                        ["changed"] = !cur.Equals(def, StringComparison.OrdinalIgnoreCase),
                        ["options"] = options,
                    });
                }
                groups.Add((JsonNode)new JsonObject { ["key"] = grp.Key, ["items"] = items });
            }
            settingsObj = new JsonObject
            {
                ["count"] = list.Count,
                ["shipped"] = shipped,
                ["own"] = ownPresets,
                ["canUndo"] = _undoValues is not null,
                ["groups"] = groups,
                ["custom"] = UltraPlus.ReadCustom(cfgDir),
            };
        }

        return new JsonObject
        {
            ["id"] = g.Id,
            ["loading"] = false,
            ["supported"] = true,
            ["name"] = e.Ultra.Name,
            ["reason"] = e.Reason,
            ["generic"] = UltraPlus.IsGeneric(e.Ultra),
            ["pickedKey"] = s.UltraPlusKey ?? "",
            ["games"] = gamesArr,
            ["note"] = e.Ultra.Note,
            ["updateText"] = e.Update is { } up ? L.F("Ultra+ {0} is out ({1:d MMM yyyy}).", up.Version, up.Published) + (mine ? " " + L.T("Updating keeps your settings.") : "") : null,
            ["checks"] = checks,
            ["versions"] = versionsArr,
            ["selectedFile"] = _selectedFile ?? "",
            ["installed"] = mine,
            ["canInstall"] = !locked && !g.NotInstalled && e.Layout.ExeDir is not null && e.Versions.Count > 0,
            ["installLabel"] = mine && e.Update is not null ? L.T("Update") : mine ? L.T("Reinstall") : L.T("Install"),
            ["ownUe4ss"] = _ownUe4ss,
            ["betas"] = AppState.Settings.UltraPlusBetas,
            ["autoUpdate"] = AppState.Settings.UltraPlusAutoUpdate,
            ["notify"] = AppState.Settings.UltraPlusNotify,
            ["busy"] = locked,
            ["job"] = job is { Kind: "ultra" } ? new JsonObject { ["stage"] = job.Stage, ["fraction"] = job.Fraction } : null,
            ["addons"] = addonsArr,
            ["settings"] = settingsObj,
        };
    }

    static async Task DoAsync(JsonObject a)
    {
        if (G is not { } g || S is not { } s) return;
        var action = WebBridge.Str(a, "action");
        var arg = WebBridge.Str(a, "arg");
        switch (action)
        {
            case "refresh": await LoadAsync(true); break;
            case "pickGame":
                s.UltraPlusKey = string.IsNullOrEmpty(arg) ? null : arg;
                SettingsStore.Save();
                UltraPlusLibrary.RaiseChanged();
                await LoadAsync(false);
                break;
            case "setVersion": _selectedFile = arg; Changed(); break;
            case "ownUe4ss": _ownUe4ss = WebBridge.Bool(a, "on"); Changed(); break;
            case "betas":
                AppState.Settings.UltraPlusBetas = WebBridge.Bool(a, "on");
                SettingsStore.Save();
                _ = UltraPlusLibrary.ScanAsync();
                await LoadAsync(false);
                break;
            case "autoUpdate":
                AppState.Settings.UltraPlusAutoUpdate = WebBridge.Bool(a, "on");
                SettingsStore.Save();
                Changed();
                break;
            case "notify":
                AppState.Settings.UltraPlusNotify = WebBridge.Bool(a, "on");
                if (AppState.Settings.UltraPlusNotify) MainWindow.MarkUltraUpdatesSeen();
                SettingsStore.Save();
                Changed();
                break;
            case "install":
                if (_entry is not null && _entry.Versions.FirstOrDefault(v => v.FileName == _selectedFile) is { } file)
                {
                    _busy = true; Changed();
                    try { await UltraPlusLibrary.InstallAsync(g, _entry.Ultra, file, _ownUe4ss, null, CancellationToken.None); }
                    finally { _busy = false; GameFeed.RefreshMods(g.Id); OptiFeed.Changed(); await LoadAsync(false); }
                }
                break;
            case "uninstall":
                {
                    _busy = true; Changed();
                    try { await UltraPlusLibrary.UninstallAsync(g); }
                    finally { _busy = false; GameFeed.RefreshMods(g.Id); OptiFeed.Changed(); await LoadAsync(false); }
                }
                break;
            case "installAddon":
                if (_entry is not null && _addonFiles.FirstOrDefault(f => f.FileName == arg) is { } af)
                {
                    _busy = true; Changed();
                    try { await UltraPlusLibrary.InstallAddonAsync(g, _entry.Ultra, af, null, CancellationToken.None); }
                    finally { _busy = false; await LoadAsync(false); }
                }
                break;
            case "removeAddon":
                UltraPlusLibrary.UninstallAddon(g, arg);
                await LoadAsync(false);
                break;
            case "openConfig":
                if (_entry?.Layout.ConfigDir is { } cdo && File.Exists(Path.Combine(cdo, UltraPlus.ConfigFile)))
                    GameLauncher.OpenWith(Path.Combine(cdo, UltraPlus.ConfigFile));
                break;
            case "setConfig":
                if (_entry?.Layout.ConfigDir is { } cdw)
                {
                    try { UltraPlus.WriteConfig(cdw, new Dictionary<string, string> { [arg] = WebBridge.Str(a, "value") }); }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not save Ultra+'s settings"), ex.Message); }
                    Changed();
                }
                break;
            case "applyPreset":
                if (_entry?.Layout.ConfigDir is { } cdp)
                {
                    var ship = UltraPlus.ShippedPresets(cdp).FirstOrDefault(p => p.Name == arg);
                    if (ship.Values is not null) ApplyValues(cdp, ship.Values, L.F("{0} preset applied. Press F12 in game.", PresetName(arg)));
                }
                break;
            case "applyDefaults":
                if (_entry?.Layout.ConfigDir is { } cdd)
                {
                    var defs = UltraPlus.Defaults(cdd, UltraPlus.ReadSettings(cdd));
                    ApplyValues(cdd, defs, L.T("Every setting is back to Ultra+'s default. Press F12 in game."));
                }
                break;
            case "undoPreset":
                if (_entry?.Layout.ConfigDir is { } cdu && _undoValues is { } before)
                {
                    _undoValues = null;
                    ApplyValues(cdu, before, L.T("The settings are back as they were. Press F12 in game."), remember: false);
                }
                break;
            case "loadOwnPreset":
                if (_entry?.Layout.ConfigDir is { } cdlo && AppState.Settings.UltraPlusPresets.GetValueOrDefault(_entry.Ultra.Key)?.TryGetValue(arg, out var pv) == true)
                    ApplyValues(cdlo, pv, L.F("Preset \"{0}\" loaded. Press F12 in game.", arg));
                break;
            case "deleteOwnPreset":
                if (_entry is not null && arg.Length > 0 && await WebDialogs.ConfirmAsync(L.F("Delete the preset \"{0}\"?", arg),
                        L.T("The settings in the game stay as they are; only the saved preset goes."), L.T("Delete"), danger: true))
                {
                    if (AppState.Settings.UltraPlusPresets.TryGetValue(_entry.Ultra.Key, out var mp)) mp.Remove(arg);
                    SettingsStore.Save();
                    Changed();
                }
                break;
            case "saveOwnPreset":
                if (_entry is not null && _entry.Layout.ConfigDir is { } cdsp)
                {
                    var mine = AppState.Settings.UltraPlusPresets.GetValueOrDefault(_entry.Ultra.Key) ?? [];
                    var name = await WebDialogs.AskNameAsync(L.T("Save as preset"), L.F("My preset {0}", mine.Count + 1), L.F("My preset {0}", mine.Count + 1));
                    if (string.IsNullOrWhiteSpace(name)) break;
                    mine[name] = UltraPlus.ReadConfig(cdsp);
                    AppState.Settings.UltraPlusPresets[_entry.Ultra.Key] = mine;
                    SettingsStore.Save();
                    App.Window?.ShowSuccess(L.F("Preset \"{0}\" saved.", name));
                    Changed();
                }
                break;
            case "saveCustom":
                if (_entry?.Layout.ConfigDir is { } cdc)
                {
                    try
                    {
                        UltraPlus.WriteCustom(cdc, WebBridge.Str(a, "text"));
                        App.Window?.ShowSuccess(L.T("CustomSettings.ini saved. Press F12 in game."));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not save CustomSettings.ini"), ex.Message); }
                }
                break;
        }
    }

    static void ApplyValues(string cfgDir, IReadOnlyDictionary<string, string> values, string message, bool remember = true)
    {
        if (remember)
        {
            var cur = UltraPlus.ReadConfig(cfgDir);
            _undoValues = values.Keys.Where(cur.ContainsKey).ToDictionary(k => k, k => cur[k], StringComparer.OrdinalIgnoreCase);
        }
        try
        {
            UltraPlus.WriteConfig(cfgDir, values);
            App.Window?.ShowSuccess(message);
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not save Ultra+'s settings"), ex.Message); }
        Changed();
    }
}
