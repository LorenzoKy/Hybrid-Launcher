using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The OptiScaler tab's Custom DLLs card on the web (GamePage.CustomDlls): the shared custom dll folder's entries, each switched
/// on per game; dlls added (files or a folder laid out for OptiScaler), renamed, given another kind, moved or deleted.
/// Read with "opti.customDlls"; actions through "opti.do" (cdll*).
/// </summary>
internal static partial class OptiFeed
{
    static JsonNode? CustomDllsJson()
    {
        if (_gameId is null || G is null) return null;
        var entries = CustomDlls.Entries();
        var list = new JsonArray();
        foreach (var entry in entries)
        {
            var files = new JsonArray();
            foreach (var group in entry.Files.GroupBy(f => f.Kind))
            {
                var loaded = CustomDlls.LoadedName(group.Key, group.Select(f => f.FileName));
                foreach (var file in group)
                {
                    bool isDll = file.FileName.EndsWith(".dll", StringComparison.OrdinalIgnoreCase);
                    files.Add((JsonNode)new JsonObject
                    {
                        ["file"] = file.FileName,
                        ["kind"] = file.Kind.ToString(),
                        ["group"] = CustomDlls.Label(group.Key) + "  ·  " + CustomDlls.Folder(group.Key),
                        ["size"] = DiskUsage.Format(file.Bytes),
                        ["loaded"] = file.Loaded,
                        ["tip"] = file.Loaded ? L.T("OptiScaler loads this DLL")
                            : isDll ? L.F("OptiScaler loads {0} from this folder; this one is there for it to load", loaded)
                            : L.T("Not a DLL: copied along with the others"),
                    });
                }
            }
            var places = entry.Kinds.Select(CustomDlls.MenuPlace).Distinct().ToList();
            list.Add((JsonNode)new JsonObject
            {
                ["name"] = entry.Name,
                ["on"] = S.CustomDlls.Contains(entry.Name),
                ["detail"] = string.Join("  ·  ", places) + "  ·  " + DiskUsage.Format(entry.Bytes),
                ["tip"] = L.F("OptiScaler lists it as \"{0}\" in: {1}", entry.Name, string.Join(", ", places)),
                ["files"] = files,
            });
        }
        return new JsonObject
        {
            ["entries"] = list,
            ["summary"] = entries.Count == 0 ? L.T("None in the folder") : L.F("{0} of {1} on", entries.Count(e => S.CustomDlls.Contains(e.Name)), entries.Count),
            ["kinds"] = new JsonArray(CustomDlls.Kinds.Select(k => (JsonNode)new JsonObject { ["id"] = k.ToString(), ["label"] = CustomDlls.Label(k) }).ToArray()),
        };
    }

    static CustomDllFile? FindDll(string entry, string kind, string file) =>
        CustomDlls.Entries().FirstOrDefault(e => e.Name == entry)?.Files.FirstOrDefault(f => f.FileName == file && f.Kind.ToString() == kind);

    /// <summary>The card's actions (arg fields joined by '|'); true when the action was one of them.</summary>
    static async Task<bool> CustomDllsDoAsync(string action, string arg)
    {
        var p = arg.Split('|');
        string At(int i) => i < p.Length ? p[i] : "";
        switch (action)
        {
            case "cdllToggle":
            {
                bool on = At(0) == "1";
                var name = At(1);
                if (on) S.CustomDlls.Add(name); else S.CustomDlls.Remove(name);
                SettingsStore.Save();
                var errors = await SyncCustomDllsAsync([S]);
                var title = G?.Title;
                if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                else if (S.Install is null) App.Window?.ShowInfo(on ? L.F("{0} will be copied in when OptiScaler is installed in {1}.", name, title) : L.F("{0} is off for {1}.", name, title));
                else App.Window?.ShowSuccess(on ? L.F("{0} added to the OptiScaler install of {1}.", name, title) : L.F("{0} removed from the OptiScaler install of {1}.", name, title));
                ExtrasChanged();
                return true;
            }
            case "cdllOpen": GameLauncher.OpenFolder(Directory.CreateDirectory(AppInfo.CustomDllsDir).FullName); return true;
            case "cdllRefresh": ExtrasChanged(); return true;
            case "cdllAddFiles":
            {
                try
                {
                    if (App.Window is null) return true;
                    var files = await Pickers.PickFilesAsync(App.Window, ".dll");
                    if (files.Count > 0) await AddCustomDllsAsync(files, At(0));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not add the custom DLLs"), ex.Message, ex); }
                return true;
            }
            case "cdllAddFolder":
            {
                try
                {
                    if (App.Window is null || await Pickers.PickFolderAsync(App.Window) is not { } folder) return true;
                    if (CustomDlls.IsLaidOut(folder))
                    {
                        if (await AskCustomDllNameAsync(L.T("Name the entry"), Path.GetFileName(folder), isFile: false) is not { } name) return true;
                        if (CustomDlls.Exists(name)
                            && !await WebDialogs.ConfirmAsync(L.F("Add to {0}?", name), L.T("An entry with this name is already in the shared folder. Its DLLs are added to it, replacing files with the same name."), L.T("Add")))
                            return true;
                        await ChangeCustomDllsAsync(() => CustomDlls.AddFolder(name, folder), L.F("Added {0}.", name) + " " + L.T("Turn it on for each game that should load it."), name);
                        return true;
                    }
                    var dlls = Directory.GetFiles(folder, "*.dll");
                    if (dlls.Length == 0)
                    {
                        App.Window?.ShowError(L.T("No DLLs in this folder"), L.T("Pick a folder with DLLs in it, or one with ffx, ffx_vk, dlss or dlssg folders inside as OptiScaler's custom folder has."));
                        return true;
                    }
                    await AddCustomDllsAsync(dlls, Path.GetFileName(folder));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not add the custom DLLs"), ex.Message, ex); }
                return true;
            }
            case "cdllDelete":
            {
                var name = At(0);
                if (!await WebDialogs.ConfirmAsync(L.F("Delete {0}?", name),
                        L.T("Deletes the entry from Hybrid Launcher's shared custom DLLs folder. Every game that has it on loses it from its OptiScaler install."),
                        L.T("Delete"), danger: true))
                    return true;
                try
                {
                    var users = AppState.Settings.Games.Values.Where(g => g.CustomDlls.Contains(name)).ToList();
                    foreach (var g in users) g.CustomDlls.Remove(name);
                    var errors = await SyncCustomDllsAsync(users);
                    await Task.Run(() => CustomDlls.Delete(name));
                    SettingsStore.Save();
                    if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                    else App.Window?.ShowSuccess(L.F("{0} deleted.", name));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not delete the entry"), ex.Message, ex); }
                ExtrasChanged();
                return true;
            }
            case "cdllRename":
            {
                var name = At(0);
                if (await AskCustomDllNameAsync(L.T("Rename the entry"), name, isFile: false) is not { } to || to == name) return true;
                if (!to.Equals(name, StringComparison.OrdinalIgnoreCase) && CustomDlls.Exists(to))
                {
                    App.Window?.ShowError(L.T("That name is taken"), L.F("There is already an entry called {0}. Move the DLLs into it instead, from each DLL's menu.", to));
                    return true;
                }
                try
                {
                    await Task.Run(() => CustomDlls.RenameEntry(name, to));
                    var users = AppState.Settings.Games.Values.Where(g => g.CustomDlls.Contains(name)).ToList();
                    foreach (var g in users)
                    {
                        g.CustomDlls.Remove(name);
                        g.CustomDlls.Add(to);
                        foreach (var key in CustomDlls.IniKeys)
                            if (g.IniOverrides.TryGetValue(key, out var v) && v.Equals(name, StringComparison.OrdinalIgnoreCase)) g.IniOverrides[key] = to;
                    }
                    var errors = await SyncCustomDllsAsync(users);
                    await Task.Run(() =>
                    {
                        foreach (var g in users.Where(g => g.Install is not null))
                        {
                            try { CustomDlls.RenameInIni(g.Install!.TargetDir, name, to); }
                            catch (Exception ex) { errors.Add($"{Path.GetFileName(g.Install!.TargetDir)}: {ex.Message}"); }
                        }
                    });
                    SettingsStore.Save();
                    if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
                    else App.Window?.ShowSuccess(L.F("{0} is now {1}.", name, to));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not rename the entry"), ex.Message, ex); }
                ExtrasChanged();
                return true;
            }
            case "cdllFileRename":
            {
                if (FindDll(At(0), At(1), At(2)) is not { } file) return true;
                var entry = At(0);
                if (await AskCustomDllNameAsync(L.T("Rename the file"), file.FileName, isFile: true) is not { } to || to == file.FileName) return true;
                if (!to.Equals(file.FileName, StringComparison.OrdinalIgnoreCase) && CustomDlls.FileExists(entry, file.Kind, to)
                    && !await WebDialogs.ConfirmAsync(L.F("Replace {0}?", to), L.T("A file with this name is already in that folder. Replace it?"), L.T("Replace")))
                    return true;
                await ChangeCustomDllsAsync(() => CustomDlls.MoveFile(entry, file.Kind, file.FileName, entry, file.Kind, to), L.F("{0} is now {1}.", file.FileName, to), entry);
                return true;
            }
            case "cdllFileKind":
            {
                if (FindDll(At(0), At(1), At(2)) is not { } file || !Enum.TryParse<CustomDllKind>(At(3), out var kind)) return true;
                await MoveCustomDllFileAsync(At(0), file, At(0), kind, file.FileName);
                return true;
            }
            case "cdllFileMove":
            {
                if (FindDll(At(0), At(1), At(2)) is not { } file) return true;
                var target = At(3);
                if (target.Length == 0 && await AskCustomDllNameAsync(L.T("New entry"), "", isFile: false) is { } fresh) target = fresh;
                if (target.Length > 0) await MoveCustomDllFileAsync(At(0), file, target, file.Kind, file.FileName);
                return true;
            }
            case "cdllFileDelete":
            {
                if (FindDll(At(0), At(1), At(2)) is not { } file) return true;
                var entry = At(0);
                if (!await WebDialogs.ConfirmAsync(L.F("Delete {0}?", file.FileName),
                        L.F("Deletes it from {0} in the shared folder and from every game that has {0} on.", entry), L.T("Delete"), danger: true))
                    return true;
                await ChangeCustomDllsAsync(() => CustomDlls.DeleteFile(entry, file.Kind, file.FileName), L.F("{0} deleted.", file.FileName), entry);
                return true;
            }
        }
        return false;
    }

    static async Task MoveCustomDllFileAsync(string entry, CustomDllFile file, string toEntry, CustomDllKind toKind, string toName)
    {
        if (entry == toEntry && toKind == file.Kind && toName == file.FileName) return;
        if (CustomDlls.FileExists(toEntry, toKind, toName)
            && !await WebDialogs.ConfirmAsync(L.F("Replace {0}?", toName), L.T("A file with this name is already in that folder. Replace it?"), L.T("Replace")))
            return;
        await ChangeCustomDllsAsync(() => CustomDlls.MoveFile(entry, file.Kind, file.FileName, toEntry, toKind, toName),
            L.F("{0} moved to {1} ({2}).", file.FileName, toEntry, CustomDlls.Label(toKind)), entry, toEntry);
    }

    static Task<List<string>> SyncCustomDllUsersAsync(params string[] names) =>
        SyncCustomDllsAsync(AppState.Settings.Games.Values.Where(g => names.Any(g.CustomDlls.Contains)).ToList());

    static async Task<List<string>> SyncCustomDllsAsync(IEnumerable<GameSettings> games)
    {
        var work = games.Where(g => g.Install is not null).Select(g => (g.Install!, AppState.EnabledCustomDlls(g))).ToList();
        if (work.Count == 0) return [];
        var errors = await Task.Run(() =>
        {
            var errs = new List<string>();
            foreach (var (m, enabled) in work)
            {
                try
                {
                    OptiInstaller.EnsureNotRunning(m.TargetDir);
                    CustomDlls.Sync(m, enabled);
                }
                catch (Exception ex) { errs.Add($"{Path.GetFileName(m.TargetDir)}: {ex.Message}"); }
            }
            return errs;
        });
        SettingsStore.Save();
        return errors;
    }

    static async Task ChangeCustomDllsAsync(Action change, string done, params string[] touched)
    {
        try
        {
            await Task.Run(change);
            var errors = await SyncCustomDllUsersAsync(touched);
            if (errors.Count > 0) App.Window?.ShowError(L.T("Some games were not updated"), string.Join("\n", errors));
            else App.Window?.ShowSuccess(done);
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the custom DLLs"), ex.Message, ex); }
        ExtrasChanged();
    }

    /// <summary>The add window: the entry (new or existing) and, for each dll, its file name and kind. Then copies them in.</summary>
    static async Task AddCustomDllsAsync(IReadOnlyList<string> files, string suggested)
    {
        var existing = CustomDlls.Entries().Select(e => e.Name).ToList();
        var kindLabels = CustomDlls.Kinds.Select(CustomDlls.Label).ToList();
        var fields = new List<JsonObject>
        {
            WebDialogs.Field("entry", "combo", L.T("Entry (OptiScaler's menu shows this name)"), suggested, existing, L.T("A new name, or pick an entry to add to")),
            WebDialogs.Field("note", "note", L.T("Dlls: the name each gets and what it is")),
        };
        for (int i = 0; i < files.Count; i++)
        {
            var fileName = Path.GetFileName(files[i]);
            fields.Add(WebDialogs.Field($"name{i}", "text", null, fileName, hint: null, row: $"r{i}", placeholder: fileName));
            fields.Add(WebDialogs.Field($"kind{i}", "select", null, CustomDlls.Label(CustomDlls.Guess(fileName)), kindLabels, row: $"r{i}"));
        }
        fields.Add(WebDialogs.Field("help", "note", L.T("One entry can hold an FFX upscaler for DX12 and Vulkan, a DLSS runtime and a DLSSG replacement: OptiScaler lists each under the entry's name. A DLL can have any name; when a folder holds more than one, OptiScaler loads the standard name (amd_fidelityfx_upscaler_dx12.dll, amd_fidelityfx_upscaler_vk.dll, nvngx.dll, nvngx_dlssg.dll) and the others are there for it to load.")));
        CustomDllKind KindAt(JsonObject v, int i) => CustomDlls.Kinds[Math.Max(0, kindLabels.IndexOf(WebDialogs.Val(v, $"kind{i}")))];
        var values = await WebDialogs.FormAsync(L.T("Add custom DLLs"), fields, L.T("Add"), v =>
        {
            var names = Enumerable.Range(0, files.Count).Select(i => WebDialogs.Val(v, $"name{i}").Trim()).ToList();
            return !CustomDlls.IsValidName(WebDialogs.Val(v, "entry").Trim()) ? L.T("Give the entry a name Windows accepts for a folder.")
                : names.FirstOrDefault(n => !CustomDlls.IsValidDllName(n)) is { } bad ? L.F("\"{0}\" is not a dll file name.", bad)
                : Enumerable.Range(0, files.Count).GroupBy(i => (KindAt(v, i), names[i].ToLowerInvariant())).Any(g => g.Count() > 1) ? L.T("Two DLLs of the same kind have the same name.")
                : null;
        }, wide: true);
        if (values is null) return;
        var text = WebDialogs.Val(values, "entry").Trim();
        var entry = existing.FirstOrDefault(e => e.Equals(text, StringComparison.OrdinalIgnoreCase)) ?? text;
        var picked = Enumerable.Range(0, files.Count).Select(i => (Source: files[i], Name: WebDialogs.Val(values, $"name{i}").Trim(), Kind: KindAt(values, i))).ToList();
        var clashes = picked.Where(p => CustomDlls.FileExists(entry, p.Kind, p.Name)).Select(p => p.Name).ToList();
        if (clashes.Count > 0 && !await WebDialogs.ConfirmAsync(L.T("Replace files?"), L.F("{0} already has: {1}. Replace them?", entry, string.Join(", ", clashes)), L.T("Replace")))
            return;
        await ChangeCustomDllsAsync(() => { foreach (var p in picked) CustomDlls.AddFile(entry, p.Kind, p.Source, p.Name); },
            L.F("Added to {0}: {1}.", entry, string.Join(", ", picked.Select(p => p.Name))) + " " + L.T("Turn it on for each game that should load it."), entry);
    }

    static async Task<string?> AskCustomDllNameAsync(string title, string current, bool isFile)
    {
        var suggested = current;
        while (true)
        {
            var picked = await WebDialogs.AskNameAsync(title, current, suggested);
            if (picked is null || picked.Length == 0) return null;
            if (isFile ? CustomDlls.IsValidDllName(picked) : CustomDlls.IsValidName(picked)) return picked;
            App.Window?.ShowError(L.T("Not a valid name"), isFile ? L.T("A DLL's name must end in .dll and be one Windows accepts for a file.") : L.T("Use a name Windows accepts for a folder."));
            suggested = picked;
        }
    }
}
