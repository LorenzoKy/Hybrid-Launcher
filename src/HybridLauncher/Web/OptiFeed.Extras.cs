using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Ini;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The OptiScaler tab's cards under the install on the web: the in-game keys (GamePage.Ini FillShortcutKeys: OptiScaler.ini's
/// [Menu] keys, each set by pressing it) and the ASI plugins (GamePage LoadAsiList: one shared folder, switched per game).
/// "opti.extras" returns them; "opti.do" runs their actions (key, asiToggle, asiAdd, asiRename, asiDelete, asiOpen).
/// </summary>
internal static partial class OptiFeed
{
    static long _extrasSeq;

    static string? IniFileFor(Game? g, GameSettings? s)
    {
        if (g is null || s is null) return null;
        if (s.Install?.TargetDir is { Length: > 0 } instDir)
        {
            var instIni = Path.Combine(instDir, "OptiScaler.ini");
            if (File.Exists(instIni)) return instIni;
        }
        if (Core.Detection.GameScanner.TargetDir(g, s) is { Length: > 0 } targetDir)
        {
            var targetIni = Path.Combine(targetDir, "OptiScaler.ini");
            if (File.Exists(targetIni)) return targetIni;
        }
        return null;
    }

    static string? IniFile => G is { } g ? IniFileFor(g, S) : null;

    /// <summary>The keys and the plugins, read off the UI thread (the ini and the folder are files).</summary>
    static async Task<JsonNode?> ExtrasAsync(string gameIdArg = "")
    {
        var id = !string.IsNullOrEmpty(gameIdArg) ? gameIdArg : _gameId;
        if (id is null || AppState.Find(id) is not { } game) return null;
        var settings = AppState.Settings.For(id);
        var path = IniFileFor(game, settings);
        return await Task.Run(() =>
        {
            var keys = new JsonArray();
            if (path is not null)
            {
                try
                {
                    foreach (var e in IniDocument.Load(path).Entries.Where(x => x.Section.Equals("Menu", StringComparison.OrdinalIgnoreCase) && VirtualKeys.IsKeySetting(x.Key, x.Comment)))
                    {
                        int? def = VirtualKeys.DefaultFromComment(e.Comment);
                        var value = string.IsNullOrWhiteSpace(e.Value) ? "auto" : e.Value.Trim();
                        bool auto = value.Equals("auto", StringComparison.OrdinalIgnoreCase);
                        var vk = auto ? def : VirtualKeys.Parse(value);
                        keys.Add((JsonNode)new JsonObject
                        {
                            ["section"] = e.Section,
                            ["key"] = e.Key,
                            ["name"] = OptiIni.FriendlyName(e),
                            ["hint"] = OptiIni.KeyHints.TryGetValue(e.Key, out var hint) ? L.T(hint) : e.Summary,
                            ["label"] = value == "-1" ? L.T("No key") : auto ? (vk is { } d ? L.F("Auto · {0}", VirtualKeys.KeyName(d)) : "Auto") : vk is { } k ? VirtualKeys.KeyName(k) : value,
                            ["auto"] = auto,
                            ["tip"] = L.T("Click, then press the key you want") + (vk is { } c ? $"\n{VirtualKeys.KeyName(c)} = 0x{c:X2}" : ""),
                        });
                    }
                }
                catch (Exception ex) { Log.Warn($"Shortcut keys from {path}: {ex.Message}"); }
            }
            var files = AppState.AsiPluginFiles();
            var on = AppState.AsiOn(settings);
            var asi = new JsonArray();
            foreach (var name in files)
            {
                long size = 0;
                try { size = new FileInfo(Path.Combine(AppInfo.AsiPluginsDir, name)).Length; } catch { }
                bool renamed = AppState.Settings.AsiNames.TryGetValue(name, out var custom) && custom.Length > 0;
                asi.Add((JsonNode)new JsonObject
                {
                    ["file"] = name,
                    ["name"] = renamed ? custom : name,
                    ["detail"] = (renamed ? name + "  ·  " : "") + $"{size / (1024.0 * 1024.0):0.##} MB",
                    ["on"] = on.Contains(name),
                });
            }
            return (JsonNode)new JsonObject
            {
                ["keys"] = keys,
                ["asi"] = asi,
                ["asiSummary"] = files.Count == 0 ? L.T("None in the folder") : L.F("{0} of {1} on", files.Count(on.Contains), files.Count),
            };
        });
    }

    static void ExtrasChanged() => WebFeeds.Send("optiExtras", new JsonObject { ["at"] = Interlocked.Increment(ref _extrasSeq) }, force: true);

    /// <summary>The extras' actions; true when the action was one of theirs.</summary>
    static async Task<bool> ExtrasDoAsync(string action, string arg, string gameId)
    {
        switch (action)
        {
            case "key":
            {
                // arg: "Section/Key=value" (value "0x2D", "auto" or "-1").
                var eq = arg.IndexOf('=');
                if (eq < 0 || AppState.Find(gameId) is not { } game) return true;
                var settings = AppState.Settings.For(gameId);
                var path = IniFileFor(game, settings);
                if (path is null) return true;
                var where = arg[..eq].Split('/', 2);
                var value = arg[(eq + 1)..];
                if (where.Length != 2) return true;
                try
                {
                    var keyPath = $"{where[0]}/{where[1]}";
                    bool saved = await Task.Run(() =>
                    {
                        var doc = IniDocument.Load(path);
                        if (!doc.Set(where[0], where[1], value)) return false;
                        doc.Save();
                        return true;
                    });
                    if (saved)
                    {
                        if (value.Equals("auto", StringComparison.OrdinalIgnoreCase)) settings.IniOverrides.Remove(keyPath);
                        else settings.IniOverrides[keyPath] = value;
                        SettingsStore.Save();
                    }
                }
                catch (Exception ex)
                {
                    App.Window?.ShowError(L.T("Could not save OptiScaler.ini"), ex.Message + (OptiInstaller.RunningGameProcess(Path.GetDirectoryName(path)!) is { } p ? " " + L.F("({0} is running)", p) : ""));
                }
                ExtrasChanged();
                return true;
            }
            case "asiToggle":
            {
                // arg: "1|name" or "0|name".
                bool on = arg.StartsWith('1');
                var name = arg.Length > 2 ? arg[2..] : "";
                if (name.Length == 0) return true;
                if (on) AppState.AsiOn(S).Add(name); else AppState.AsiOn(S).Remove(name);
                SettingsStore.Save();
                var errors = await SyncAsiAsync([S]);
                var title = G?.Title;
                if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                else if (S.Install is null) App.Window?.ShowInfo(on ? L.F("{0} will be copied in when OptiScaler is installed in {1}.", name, title) : L.F("{0} is off for {1}.", name, title));
                else App.Window?.ShowSuccess(on ? L.F("{0} added to the OptiScaler install of {1}.", name, title) : L.F("{0} removed from the OptiScaler install of {1}.", name, title));
                ExtrasChanged();
                return true;
            }
            case "asiAdd":
            {
                try
                {
                    if (App.Window is null) return true;
                    var files = await Pickers.PickFilesAsync(App.Window, ".asi");
                    if (files.Count == 0) return true;
                    Directory.CreateDirectory(AppInfo.AsiPluginsDir);
                    var added = new List<string>();
                    foreach (var file in files)
                    {
                        var name = Path.GetFileName(file);
                        var dest = Path.Combine(AppInfo.AsiPluginsDir, name);
                        if (Path.GetFullPath(file).Equals(Path.GetFullPath(dest), StringComparison.OrdinalIgnoreCase)) continue;
                        if (File.Exists(dest) && !await WebDialogs.ConfirmAsync(L.F("Replace {0}?", name), L.T("A plugin with this name is already in the shared folder. Replace it with the one you picked?"), L.T("Replace")))
                            continue;
                        await Task.Run(() => File.Copy(file, dest, overwrite: true));
                        added.Add(name);
                    }
                    ExtrasChanged();
                    if (added.Count == 0) return true;
                    var users = AppState.Settings.Games.Values.Where(g => added.Any(AppState.AsiOn(g).Contains)).ToList();
                    var errors = await SyncAsiAsync(users);
                    if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                    else App.Window?.ShowSuccess(L.F("Added {0}.", string.Join(", ", added)) + " " + L.T(added.Count == 1 ? "Turn it on for each game that should load it." : "Turn them on for each game that should load them."));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not add the plugin"), ex.Message, ex); }
                return true;
            }
            case "asiRename":
            {
                var picked = await WebDialogs.AskNameAsync(L.T("Rename this plugin"), arg, AppState.Settings.AsiNames.GetValueOrDefault(arg, ""));
                if (picked is null) return true;
                if (picked.Length == 0 || picked == arg) AppState.Settings.AsiNames.Remove(arg);
                else AppState.Settings.AsiNames[arg] = picked;
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            }
            case "asiDelete":
            {
                var users = AppState.Settings.Games.Values.Where(g => AppState.AsiOn(g).Contains(arg)).ToList();
                if (!await WebDialogs.ConfirmAsync(L.F("Delete {0}?", arg),
                        L.T("Deletes the plugin from Hybrid Launcher's shared ASI folder. Every game that has it on loses it from its OptiScaler install."),
                        L.T("Delete"), danger: true))
                    return true;
                try
                {
                    foreach (var g in users) AppState.AsiOn(g).Remove(arg);
                    var errors = await SyncAsiAsync(users);
                    await Task.Run(() => File.Delete(Path.Combine(AppInfo.AsiPluginsDir, arg)));
                    AppState.Settings.AsiNames.Remove(arg);
                    SettingsStore.Save();
                    if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                    else App.Window?.ShowSuccess(L.F("{0} deleted.", arg));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not delete the plugin"), ex.Message, ex); }
                ExtrasChanged();
                return true;
            }
            case "asiOpen":
                Directory.CreateDirectory(AppInfo.AsiPluginsDir);
                GameLauncher.OpenFolder(AppInfo.AsiPluginsDir);
                return true;
            case "asiRefresh":
                ExtrasChanged();
                return true;
        }
        return false;
    }

    /// <summary>Copies each game's plugins into its OptiScaler install and takes out the ones turned off. Returns the failures.</summary>
    static async Task<List<string>> SyncAsiAsync(IEnumerable<GameSettings> games)
    {
        var work = games.Where(g => g.Install is not null).Select(g => (g.Install!, AppState.EnabledAsiPlugins(g))).ToList();
        if (work.Count == 0) return [];
        var errors = await Task.Run(() =>
        {
            var errs = new List<string>();
            foreach (var (m, enabled) in work)
            {
                try { OptiInstaller.SyncAsiPlugins(m, enabled); }
                catch (Exception ex) { errs.Add($"{Path.GetFileName(m.TargetDir)}: {ex.Message}"); }
            }
            return errs;
        });
        SettingsStore.Save();
        return errors;
    }
}
