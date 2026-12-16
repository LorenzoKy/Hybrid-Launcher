using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Ini;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;
using static HybridLauncher.Helpers.OptiIni;

namespace HybridLauncher.Web;

/// <summary>
/// The OptiScaler tab's Quick Panel and OptiScaler.ini editor on the web (GamePage.Ini): the four views (Essentials, Before
/// launch, Changed, All sections) and the search, as cards of settings, each with the control that suits it (key, switch,
/// slider, segmented choices, list, text); the Quick Panel with its two profiles (this game only, Global); saved profiles of
/// values and Restore defaults. "opti.ini" { view, q } reads it all, "opti.iniFind" { q } lists settings to add to the Quick
/// Panel; changes go through "opti.do" (iniSet, iniView, iniFold, quick*, profile*, restoreDefaults) and "optiExtras" says
/// the file changed.
/// </summary>
internal static partial class OptiFeed
{
    static bool ForkBuildFor(GameSettings s) => s.Install?.Channel is OptiChannel.Fork or OptiChannel.Custom;

    static async Task<JsonNode?> IniAsync(string view, string q, string gameIdArg = "")
    {
        var id = !string.IsNullOrEmpty(gameIdArg) ? gameIdArg : _gameId;
        if (id is null || AppState.Find(id) is not { } game) return null;
        var settings = AppState.Settings.For(id);
        var path = IniFileFor(game, settings);
        var title = game.Title;
        bool fork = ForkBuildFor(settings);
        if (view is not ("essentials" or "restart" or "changed" or "all"))
            view = AppState.Settings.IniView switch { "restart" => "restart", "changed" => "changed", var k when k == "all" || k.StartsWith("sec:") => "all", _ => "essentials" };
        return await Task.Run(() =>
        {
            IniDocument? doc = null;
            string? readError = null;
            if (path is not null)
            {
                try { doc = IniDocument.Load(path); }
                catch (Exception ex)
                {
                    readError = ex.Message;
                    Log.Warn($"Reading {path} failed: {ex.Message}");
                }
            }
            var o = new JsonObject
            {
                ["gameId"] = id,
                ["has"] = doc is not null,
                ["path"] = path ?? L.T("OptiScaler is not installed"),
                ["error"] = readError,
                ["view"] = view,
                ["profiles"] = Profiles(),
                ["quick"] = QuickJson(doc, settings, title, fork),
            };
            if (doc is null) return (JsonNode)o;
            var dup = doc.Entries.GroupBy(e => e.Key, StringComparer.OrdinalIgnoreCase).Where(g => g.Count() > 1).Select(g => g.Key).ToHashSet(StringComparer.OrdinalIgnoreCase);
            o["changed"] = doc.Entries.Count(x => !IsAuto(x.Value));
            var cards = new JsonArray();
            JsonObject Card(string id, string glyph, string tint, string cardTitle, string? hint, List<IniEntry> entries, bool section = false, string? note = null, bool showSection = false, bool showKey = false)
            {
                int changed = entries.Count(e => !IsAuto(e.Value));
                var key = "ini:" + cardTitle;
                return new JsonObject
                {
                    ["id"] = section ? "sec:" + cardTitle : key,
                    ["section"] = section,
                    ["glyph"] = glyph,
                    ["tint"] = section ? (changed > 0 ? "Blue" : note is null ? "Slate" : "Pink") : tint,
                    ["title"] = section ? (note is null ? $"[{cardTitle}]" : $"[{cardTitle}]  ·  {note}") : L.T(cardTitle),
                    ["sub"] = L.N(entries.Count, "{0} setting", "{0} settings") + (changed > 0 ? "  ·  " + L.F("{0} changed", changed) : ""),
                    ["hint"] = hint is null ? null : L.T(hint),
                    ["open"] = section ? false : !AppState.Settings.CollapsedCards.Contains(key),
                    ["entries"] = new JsonArray(entries.Select(e => (JsonNode)Editor(e, dup, fork, showSection, showKey || section)).ToArray()),
                };
            }
            q = q.Trim();
            if (q.Length > 0)
            {
                var hits = doc.Entries.Where(e => e.Key.Contains(q, StringComparison.OrdinalIgnoreCase)
                                               || FriendlyName(e).Contains(q, StringComparison.OrdinalIgnoreCase)
                                               || e.Section.Contains(q, StringComparison.OrdinalIgnoreCase)
                                               || e.Comment.Contains(q, StringComparison.OrdinalIgnoreCase)
                                               || e.SharedComment.Contains(q, StringComparison.OrdinalIgnoreCase)).Take(80).ToList();
                o["title"] = hits.Count == 0 ? L.T("No setting matches") : L.F("{0} settings match \"{1}\"", hits.Count + (hits.Count == 80 ? "+" : ""), q);
                o["hint"] = L.T("Searched in every section of OptiScaler.ini. Clear the search to go back.");
                foreach (var g in hits.GroupBy(e => e.Section)) cards.Add((JsonNode)Card("q:" + g.Key, "E721", "Slate", $"[{g.Key}]", null, g.ToList()));
            }
            else switch (view)
            {
                case "restart":
                    o["title"] = L.T("Before launch");
                    o["hint"] = L.T("Settings OptiScaler reads only when the game starts.");
                    o["restart"] = L.T("OptiScaler reads these only when the game starts: its in-game menu can't change them, or asks for a restart. Set them here, then press Play.");
                    foreach (var (t, keys) in RestartGroups)
                        if (Find(doc, keys) is { Count: > 0 } entries) cards.Add((JsonNode)Card(t, "E7E8", "Orange", t, null, entries, showSection: true));
                    break;
                case "changed":
                    var changed = doc.Entries.Where(e => !IsAuto(e.Value)).GroupBy(e => e.Section).ToList();
                    o["title"] = changed.Count == 0 ? L.T("Nothing changed") : L.T("Changed settings");
                    o["hint"] = L.T("Every setting that is not on Auto, in this game's OptiScaler.ini.");
                    foreach (var g in changed) cards.Add((JsonNode)Card(g.Key, "E70F", "Blue", $"[{g.Key}]", null, g.ToList()));
                    if (changed.Count == 0) o["empty"] = L.T("Every setting is on Auto: OptiScaler decides. Change one in Essentials or All sections and it shows up here.");
                    break;
                case "all":
                    o["title"] = L.T("All sections");
                    o["hint"] = L.F("Every section of OptiScaler.ini ({0} settings). Open a section to change its settings.", doc.Entries.Count);
                    foreach (var g in doc.Entries.GroupBy(e => e.Section)) cards.Add((JsonNode)Card(g.Key, "E8FD", "Slate", g.Key, null, g.ToList(), section: true));
                    break;
                default:
                    o["title"] = L.T("Essentials");
                    var hintText = L.T("The settings people change most, by subject. Auto lets OptiScaler decide.");
                    foreach (var (t, glyph, hint, tint, keys) in EssentialGroups)
                        if (Find(doc, keys) is { Count: > 0 } entries) cards.Add((JsonNode)Card(t, glyph, tint, t, hint, entries));
                    if (fork)
                    {
                        var own = doc.Entries.Where(e => !e.Official).GroupBy(e => e.Section).ToList();
                        if (own.Count > 0)
                            hintText += " " + L.N(own.Sum(g => g.Count()), "This build adds {0} setting of its own: the cards marked \"this build only\".", "This build adds {0} settings of its own: the cards marked \"this build only\".");
                        foreach (var g in own) cards.Add((JsonNode)Card(g.Key, "E8FD", "Pink", g.Key, null, g.ToList(), section: true, note: L.T("this build only")));
                    }
                    o["hint"] = hintText;
                    break;
            }
            o["cards"] = cards;
            return (JsonNode)o;
        });
    }

    /// <summary>One setting with the control that suits it (GamePage.Ini Editor).</summary>
    static JsonObject Editor(IniEntry e, HashSet<string> dup, bool fork, bool showSection, bool showKey)
    {
        var defaultNote = e.DefaultText is null ? "" : " " + L.F("(default: {0})", Shorten(Plain(e.DefaultText)));
        var autoLabel = e.DefaultText is { Length: > 0 } dt && !IsAuto(dt) ? $"Auto · {Shorten(Plain(dt))}" : "Auto";
        bool keyLine = showKey || showSection;
        string? sub = keyLine || (fork && !e.Official)
            ? (keyLine ? (showSection || dup.Contains(e.Key) ? $"[{e.Section}] {e.Key}" : e.Key) : "") + (fork && !e.Official ? (keyLine ? "  ·  " : "") + L.T("this build only") : "")
            : null;
        bool auto = IsAuto(e.Value);
        // Frame generation ratios ("1 = 2X | 2 = 3X") are choices whatever the file calls them (DLSSG's says "true or false").
        var numbered = e.Kind != IniValueKind.Choice ? RatioChoices(e) : null;
        var range = numbered is null && e.Kind == IniValueKind.Text ? RangeOf(e) : null;
        numbered ??= e.Kind == IniValueKind.Text && range is null ? NumberedChoices(e) : null;
        var knownOpts = e.Kind != IniValueKind.Choice && numbered is null && range is null && KnownOptions.TryGetValue(e.Path, out var ko) ? ko : null;

        JsonObject ctl;
        if (VirtualKeys.IsKeySetting(e.Key, e.Comment))
        {
            int? def = VirtualKeys.DefaultFromComment(e.Comment);
            var value = string.IsNullOrWhiteSpace(e.Value) ? "auto" : e.Value.Trim();
            var vk = auto ? def : VirtualKeys.Parse(value);
            ctl = new JsonObject
            {
                ["t"] = "key",
                ["label"] = value == "-1" ? L.T("No key") : auto ? (vk is { } d ? L.F("Auto · {0}", VirtualKeys.KeyName(d)) : "Auto") : vk is { } k ? VirtualKeys.KeyName(k) : value,
                ["tip"] = L.T("Click, then press the key you want") + (vk is { } c ? $"\n{VirtualKeys.KeyName(c)} = 0x{c:X2}" : ""),
            };
        }
        else if (e.Kind == IniValueKind.Bool && numbered is null)
        {
            bool? def = e.DefaultText?.Trim().ToLowerInvariant() switch { var d when d is not null && (d.StartsWith("true") || d == "1") => true, var d when d is not null && (d.StartsWith("false") || d == "0") => false, _ => null };
            bool on = auto ? def == true : e.Value.Equals("true", StringComparison.OrdinalIgnoreCase) || e.Value == "1";
            ctl = new JsonObject
            {
                ["t"] = "switch",
                ["on"] = on,
                ["text"] = auto ? (on ? L.T("Auto (on)") : def is null ? "Auto" : L.T("Auto (off)")) : on ? L.T("On") : L.T("Off"),
            };
        }
        else if (range is { } r)
        {
            double def = ParseNumber(e.DefaultText) ?? r.Min;
            double value = Math.Clamp(auto ? def : ParseNumber(e.Value) ?? def, r.Min, r.Max);
            ctl = new JsonObject
            {
                ["t"] = "slider",
                ["min"] = r.Min, ["max"] = r.Max, ["step"] = r.Step, ["value"] = value,
                ["text"] = auto ? $"Auto · {Format(def, r.Step)}" : Format(value, r.Step),
                ["tip"] = L.F("{0} to {1}", Format(r.Min, r.Step), Format(r.Max, r.Step)) + defaultNote,
            };
        }
        else if (e.Kind == IniValueKind.Choice || numbered is not null || knownOpts is not null)
        {
            var values = new List<(string Value, string Label)> { ("auto", "Auto") };
            if (numbered is not null) values.AddRange(numbered);
            else values.AddRange((e.Options.Count > 0 ? e.Options : knownOpts!).Where(o => !IsAuto(o)).Select(o => (o, ValueNames.TryGetValue(o, out var n) ? L.T(n) : o)));
            if (!values.Any(v => v.Value.Equals(e.Value, StringComparison.OrdinalIgnoreCase))) values.Add((e.Value, ValueNames.TryGetValue(e.Value, out var cv) ? L.T(cv) : e.Value));
            bool seg = values.Count <= 5 && values.Sum(v => v.Label.Length) <= 46;
            var opts = new JsonArray();
            foreach (var (v, label) in values)
                opts.Add((JsonNode)new JsonObject
                {
                    ["v"] = v,
                    ["l"] = v == "auto" && !seg ? autoLabel : label,
                    ["tip"] = v == "auto" && e.DefaultText is not null ? L.T("OptiScaler decides") + defaultNote : label != v ? v : null,
                });
            ctl = new JsonObject { ["t"] = seg ? "seg" : "combo", ["opts"] = opts, ["value"] = auto ? "auto" : e.Value };
        }
        else ctl = new JsonObject { ["t"] = "text", ["value"] = auto ? "" : e.Value, ["placeholder"] = autoLabel, ["tip"] = e.DefaultText is { Length: > 28 } ? e.DefaultText : null };

        var fileNote = Description(e);
        var description = PlainHints.TryGetValue(e.Path, out var plain) ? L.T(plain) : fileNote;
        return new JsonObject
        {
            ["path"] = e.Path,
            ["name"] = FriendlyName(e),
            ["sub"] = sub,
            ["tip"] = $"[{e.Section}] {e.Key}\n\n{(e.Comment.Length > 0 ? e.Comment : e.SharedComment)}",
            ["desc"] = description.Length > 0 ? description : null,
            ["descTip"] = description == fileNote || fileNote.Length == 0 ? description : description + "\n\n" + L.T("From OptiScaler.ini:") + " " + fileNote,
            ["changed"] = !auto,
            ["reset"] = L.T("Back to Auto") + defaultNote,
            ["ctl"] = ctl,
        };
    }

    // ---------- Quick Panel ----------

    static List<string> QuickExtras(GameSettings s) => s.QuickPanelOwn ? s.QuickPanelExtras : AppState.Settings.QuickPanelExtras;
    static HashSet<string> QuickHidden(GameSettings s) => s.QuickPanelOwn ? s.QuickPanelHidden : AppState.Settings.QuickPanelHidden;

    static List<(IniEntry Entry, string? SlotId)> QuickEntries(IniDocument doc, GameSettings s)
    {
        var list = new List<(IniEntry Entry, string? SlotId)>();
        foreach (var (id, _, slot) in QuickSlots)
        {
            if (QuickHidden(s).Contains(id)) continue;
            var keys = slot;
            if (slot.Contains("DLSSG/InterpolationCount") && doc.Find("FrameGen/FGOutput")?.Value.Equals("dlssg", StringComparison.OrdinalIgnoreCase) == true)
                keys = ["DLSSG/InterpolationCount", .. slot];
            if (keys.Select(doc.Find).FirstOrDefault(e => e is not null) is { } found) list.Add((found, id));
        }
        foreach (var p in QuickExtras(s))
            if (doc.Find(p) is { } extra && !list.Any(x => x.Entry == extra)) list.Add((extra, null));
        return list;
    }

    static JsonObject QuickJson(IniDocument? doc, GameSettings s, string title, bool fork)
    {
        var o = new JsonObject
        {
            ["own"] = s.QuickPanelOwn,
            ["scope"] = s.QuickPanelOwn ? L.F("This game only: what you add or remove stays with {0}.", title) : L.T("Global: the panel every game set to Global shares; a change here shows on all of them."),
            ["profileNote"] = s.QuickPanelOwn ? L.F("Profile: This game only ({0})", title) : L.T("Profile: Global (every game set to Global)"),
        };
        if (doc is null) return o;
        var entries = new JsonArray();
        foreach (var (e, slot) in QuickEntries(doc, s))
        {
            var ed = Editor(e, [], fork, false, false);
            ed["slot"] = slot;
            ed["iniKey"] = $"[{e.Section}] {e.Key}";
            entries.Add((JsonNode)ed);
        }
        o["entries"] = entries;
        return o;
    }

    static JsonNode? IniFind(string q, string gameIdArg = "")
    {
        q = q.Trim();
        var id = !string.IsNullOrEmpty(gameIdArg) ? gameIdArg : _gameId;
        if (id is null || AppState.Find(id) is not { } game || q.Length < 2) return new JsonArray();
        var settings = AppState.Settings.For(id);
        if (IniFileFor(game, settings) is not { } path) return new JsonArray();
        try
        {
            var doc = IniDocument.Load(path);
            var taken = QuickEntries(doc, settings).Select(t => t.Entry).ToHashSet();
            return new JsonArray(doc.Entries
                .Where(en => !taken.Contains(en) && (FriendlyName(en).Contains(q, StringComparison.CurrentCultureIgnoreCase) || en.Path.Contains(q, StringComparison.OrdinalIgnoreCase)))
                .Take(30).Select(en => (JsonNode)new JsonObject { ["path"] = en.Path, ["name"] = FriendlyName(en), ["key"] = $"[{en.Section}] {en.Key}" }).ToArray());
        }
        catch { return new JsonArray(); }
    }

    static JsonArray Profiles() => new(AppState.Settings.IniProfiles.OrderBy(p => p.Name, StringComparer.CurrentCultureIgnoreCase).Select(p => (JsonNode)new JsonObject
    {
        ["name"] = p.Name,
        ["count"] = p.Values.Count,
        ["tip"] = L.F("Saved {0:d MMM yyyy, HH:mm}", p.CreatedAt) + "\n\n" + string.Join("\n", p.Values.OrderBy(v => v.Key).Take(24).Select(v => $"{v.Key} = {v.Value}"))
            + (p.Values.Count > 24 ? "\n" + L.F("… and {0} more", p.Values.Count - 24) : ""),
    }).ToArray());

    // ---------- actions ----------

    static readonly SemaphoreSlim IniWriteGate = new(1, 1);

    static async Task<bool> WriteIniValueAsync(string gameId, string keyPath, string value)
    {
        if (AppState.Find(gameId) is not { } game) return false;
        var settings = AppState.Settings.For(gameId);
        if (IniFileFor(game, settings) is not { } path) return false;
        var where = keyPath.Split('/', 2);
        if (where.Length != 2) return false;
        await IniWriteGate.WaitAsync();
        try
        {
            var status = await Task.Run(() =>
            {
                var doc = IniDocument.Load(path);
                if (doc.Find(keyPath) is not { } now) return -1;
                if (now.Value.Equals(value, StringComparison.OrdinalIgnoreCase)) return 0;
                if (!doc.Set(where[0], where[1], value)) return -1;
                doc.Save();
                return 1;
            });
            if (status < 0) return false;
            bool overridesChanged = false;
            lock (AppState.Settings)
            {
                if (value.Equals("auto", StringComparison.OrdinalIgnoreCase))
                    overridesChanged = settings.IniOverrides.Remove(keyPath);
                else if (!settings.IniOverrides.TryGetValue(keyPath, out var existing) || !existing.Equals(value, StringComparison.OrdinalIgnoreCase))
                {
                    settings.IniOverrides[keyPath] = value;
                    overridesChanged = true;
                }
            }
            if (status > 0 || overridesChanged) SettingsStore.Save();
            return status > 0 || overridesChanged;
        }
        catch (Exception ex)
        {
            App.Window?.ShowError(L.T("Could not save OptiScaler.ini"), ex.Message + (OptiInstaller.RunningGameProcess(Path.GetDirectoryName(path)!) is { } p ? " " + L.F("({0} is running)", p) : ""));
            return false;
        }
        finally
        {
            IniWriteGate.Release();
        }
    }

    /// <summary>What the profile keeps: every key not on Auto, plus the saved choices when the ini is not there.</summary>
    static Dictionary<string, string> CurrentIniValues(string gameId)
    {
        var game = AppState.Find(gameId);
        var settings = AppState.Settings.For(gameId);
        var values = new Dictionary<string, string>(settings.IniOverrides, StringComparer.OrdinalIgnoreCase);
        if (IniFileFor(game, settings) is { } path)
            foreach (var e in IniDocument.Load(path).Entries)
            {
                if (IsAuto(e.Value)) values.Remove(e.Path);
                else values[e.Path] = e.Value;
            }
        return values;
    }

    static async Task<bool> IniDoAsync(string action, string arg, string gameId)
    {
        var game = AppState.Find(gameId);
        var settings = AppState.Settings.For(gameId);
        switch (action)
        {
            case "iniSet":
            {
                var eq = arg.IndexOf('=');
                if (eq > 0) await WriteIniValueAsync(gameId, arg[..eq], arg[(eq + 1)..]);
                ExtrasChanged();
                return true;
            }
            case "iniRefresh":
                ExtrasChanged();
                return true;
            case "iniView":
                if (AppState.Settings.IniView != arg) { AppState.Settings.IniView = arg; SettingsStore.Save(); }
                return true;
            case "iniFold":
            {
                // arg: "ini:Title|1" (1 = open)
                var bar = arg.LastIndexOf('|');
                if (bar < 0) return true;
                var key = arg[..bar];
                if (arg[(bar + 1)..] == "1") AppState.Settings.CollapsedCards.Remove(key); else AppState.Settings.CollapsedCards.Add(key);
                SettingsStore.Save();
                return true;
            }
            case "quickAdd":
                if (!QuickExtras(settings).Contains(arg, StringComparer.OrdinalIgnoreCase)) QuickExtras(settings).Add(arg);
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            case "quickRemove":
            {
                // arg: "slot|path" (slot empty for an added setting)
                var bar = arg.IndexOf('|');
                var slot = bar < 0 ? "" : arg[..bar];
                var p = bar < 0 ? arg : arg[(bar + 1)..];
                if (slot.Length > 0) QuickHidden(settings).Add(slot);
                else QuickExtras(settings).RemoveAll(x => x.Equals(p, StringComparison.OrdinalIgnoreCase));
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            }
            case "quickReset":
                QuickExtras(settings).Clear();
                QuickHidden(settings).Clear();
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            case "quickScope":
            {
                bool own = arg == "own";
                if (own == settings.QuickPanelOwn) return true;
                if (own && !settings.QuickPanelOwnMade)
                {
                    settings.QuickPanelExtras = [.. AppState.Settings.QuickPanelExtras];
                    settings.QuickPanelHidden = new HashSet<string>(AppState.Settings.QuickPanelHidden, StringComparer.OrdinalIgnoreCase);
                    settings.QuickPanelOwnMade = true;
                }
                settings.QuickPanelOwn = own;
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            }
            case "restoreDefaults":
            {
                if (IniFileFor(game, settings) is not { } path) return true;
                var snapshot = settings.Install?.DefaultIni is { } d && File.Exists(d) ? d : null;
                if (!await WebDialogs.ConfirmAsync(L.T("Restore the default settings?"),
                        snapshot is not null
                            ? L.T("Every setting of this game's OptiScaler.ini goes back to how it was right after the install. The choices Hybrid Launcher applies again after a reinstall are cleared; saved profiles stay.")
                            : L.T("This install was made before Hybrid Launcher kept a copy of the original OptiScaler.ini, so every setting goes back to Auto (OptiScaler's own default). The choices Hybrid Launcher applies again after a reinstall are cleared; saved profiles stay."),
                        L.T("Restore defaults")))
                    return true;
                try
                {
                    int changed = await Task.Run(() => OptiInstaller.RestoreDefaultIni(path, snapshot));
                    settings.IniOverrides.Clear();
                    SettingsStore.Save();
                    App.Window?.ShowSuccess(changed == 0 ? L.T("Every setting was already at its default.")
                        : L.N(changed, "{0} setting is back to its default.", "{0} settings are back to their defaults."));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not restore the defaults"), ex.Message, ex); }
                ExtrasChanged();
                return true;
            }
            case "profileSave":
            {
                try
                {
                    var values = await Task.Run(() => CurrentIniValues(gameId));
                    if (values.Count == 0)
                    {
                        App.Window?.ShowInfo(L.T("Every setting is on Auto: change something first, then save it as a profile."));
                        return true;
                    }
                    var profile = AppState.Settings.IniProfiles.FirstOrDefault(p => p.Name == arg && arg.Length > 0);
                    if (profile is null)
                    {
                        var form = await WebDialogs.FormAsync(L.T("Save as a profile"),
                        [
                            WebDialogs.Field("note", "note", L.F("{0} setting(s) that are not on Auto will be saved. Apply them to any game later from Profiles.", values.Count)),
                            WebDialogs.Field("name", "text", null, game?.Title ?? L.T("My profile"), placeholder: L.T("Profile name")),
                        ], L.T("Save"), v => WebDialogs.Val(v, "name").Trim().Length == 0 ? L.T("Give the profile a name.") : null);
                        if (form is null) return true;
                        var name = WebDialogs.Val(form, "name").Trim();
                        profile = AppState.Settings.IniProfiles.FirstOrDefault(p => p.Name.Equals(name, StringComparison.CurrentCultureIgnoreCase));
                        if (profile is not null && !await WebDialogs.ConfirmAsync(L.F("Replace \"{0}\"?", profile.Name), L.T("A profile with this name already exists."), L.T("Replace"))) return true;
                        if (profile is null)
                        {
                            profile = new IniProfile { Name = name };
                            AppState.Settings.IniProfiles.Add(profile);
                        }
                    }
                    profile.Values = values;
                    profile.CreatedAt = DateTime.Now;
                    SettingsStore.Save();
                    App.Window?.ShowSuccess(L.F("Profile \"{0}\" saved with {1} setting(s).", profile.Name, values.Count));
                }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not save the profile"), ex.Message, ex); }
                ExtrasChanged();
                return true;
            }
            case "profileDelete":
            {
                if (AppState.Settings.IniProfiles.FirstOrDefault(p => p.Name == arg) is not { } profile) return true;
                if (!await WebDialogs.ConfirmAsync(L.F("Delete the profile \"{0}\"?", profile.Name), L.T("Games keep their current settings; only the saved profile goes."), L.T("Delete"), danger: true)) return true;
                AppState.Settings.IniProfiles.Remove(profile);
                SettingsStore.Save();
                ExtrasChanged();
                return true;
            }
            case "profileApply":
            {
                if (AppState.Settings.IniProfiles.FirstOrDefault(p => p.Name == arg) is not { } profile || game is null) return true;
                var path = IniFileFor(game, settings);
                try
                {
                    int written = 0;
                    if (path is not null)
                    {
                        var stale = settings.IniOverrides.Keys.Where(k => !profile.Values.ContainsKey(k)).ToList();
                        written = await Task.Run(() =>
                        {
                            var doc = IniDocument.Load(path);
                            int n = 0;
                            foreach (var key in stale)
                                if (doc.Find(key) is { } e) doc.Set(e.Section, e.Key, "auto");
                            foreach (var (key, value) in profile.Values)
                                if (doc.Find(key) is { } e && doc.Set(e.Section, e.Key, value)) n++;
                            doc.Save();
                            return n;
                        });
                    }
                    settings.IniOverrides = new Dictionary<string, string>(profile.Values, StringComparer.OrdinalIgnoreCase);
                    SettingsStore.Save();
                    if (path is null)
                        App.Window?.ShowSuccess(L.F("\"{0}\" will be applied when OptiScaler is installed in {1}.", profile.Name, game.Title));
                    else
                        App.Window?.ShowSuccess(L.F("\"{0}\" applied to {1}: {2} setting(s) written to OptiScaler.ini", profile.Name, game.Title, written)
                            + (written < profile.Values.Count ? " " + L.F("({0} not in this OptiScaler version).", profile.Values.Count - written) : "."));
                }
                catch (Exception ex)
                {
                    var running = path is null ? null : OptiInstaller.RunningGameProcess(Path.GetDirectoryName(path)!);
                    App.Window?.ShowError(L.T("Could not apply the profile"), ex.Message + (running is not null ? " " + L.F("({0} is running)", running) : ""));
                }
                ExtrasChanged();
                return true;
            }
        }
        return false;
    }
}
