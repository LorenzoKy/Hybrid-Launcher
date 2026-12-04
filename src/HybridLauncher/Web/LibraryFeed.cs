using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Steam;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The Library as the web page draws it: the same games, groups, order and filters as LibraryPage.Reload, the Last played
/// banner and the latest achievements as LibraryPage.Recent, the bar's pills as LibraryPage.Toolbar. Sent as one "library"
/// event when what it shows changed; what each cover carries (mods, upscaler tags, hours, achievements) is read only for the
/// covers on screen, when the page asks ("library.extras"), off the UI thread.
/// </summary>
internal static class LibraryFeed
{
    // The pane's search, as the XAML library takes it from its navigation.
    static string _filter = "";
    // Covers changed with Edit artwork during the session: their address changes, so the browser reads them again.
    static readonly Dictionary<string, int> CoverVersions = new(StringComparer.OrdinalIgnoreCase);
    static DispatcherQueueTimer? _saveTimer;

    public static void Register()
    {
        // The same reasons the XAML library is drawn again for.
        AppState.GamesChanged += Changed;
        AppState.PinsChanged += Changed;
        OwnedLibrary.Loaded += Changed;
        Library.StatsReady += Changed;
        Library.OwnedStatsReady += Changed;
        Library.UnlocksChanged += Changed;
        GameSessions.PlaytimeChanged += _ => Changed();

        WebBridge.On("library.open", a => App.Window?.OpenGame(WebBridge.Str(a, "id")));
        WebBridge.On("library.launch", a => Launch(WebBridge.Str(a, "id")));
        WebBridge.On("library.menu", Menu);
        WebBridge.On("library.fold", a =>
        {
            var key = WebBridge.Str(a, "key");
            Library.SetCollapsed(key, WebBridge.Bool(a, "folded"));
            // The side list's group folds with it, as it does from the XAML library.
            App.Window?.ApplyFold(key);
            Changed();
        });
        WebBridge.On("library.reorder", a =>
        {
            if (a["keys"] is not JsonArray keys) return;
            Library.SaveGroupOrder(keys.Select(k => k is JsonValue v && v.TryGetValue<string>(out var s) ? s : "").Where(k => k.Length > 0));
            App.Window?.RefreshList();
            Changed();
        });
        WebBridge.On("library.zoom", a =>
        {
            // The cover width (0 = automatic). Saved once the zoom is quiet: a wheel spin is dozens of changes.
            AppState.Settings.Library.TileSize = Math.Round(Math.Max(0, WebBridge.Num(a, "size")), 1);
            ScheduleSave();
        });
        WebBridge.On("library.achievement", a => App.Window?.OpenAchievement(WebBridge.Str(a, "game"), WebBridge.Str(a, "key")));
        WebBridge.On("library.extras", Extras);
    }

    /// <summary>The pane's search changed (or the library was opened with one).</summary>
    public static void SetFilter(string filter)
    {
        if (filter == _filter) return;
        _filter = filter;
        Changed();
    }

    /// <summary>A cover was changed (Edit artwork): its new picture is read.</summary>
    public static void ForgetCover(string id)
    {
        CoverVersions[id] = CoverVersions.GetValueOrDefault(id) + 1;
        Changed();
    }

    public static void Changed() => WebFeeds.Later("library", () => Push());

    public static void Shown() => Push();

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("LibraryFeed.Push");
        WebFeeds.Send("library", Build(), force);
    }

    static void ScheduleSave()
    {
        if (_saveTimer is null)
        {
            _saveTimer = DispatcherQueue.Main.CreateTimer();
            _saveTimer.Interval = TimeSpan.FromMilliseconds(400);
            _saveTimer.IsRepeating = false;
            _saveTimer.Tick += (_, _) => SettingsStore.Save();
        }
        _saveTimer.Stop();
        _saveTimer.Start();
    }

    // ---------- the state ----------

    static JsonObject Build()
    {
        var f = AppState.Settings.Library;
        bool Matches(Game g) => _filter.Length == 0 || g.Title.Contains(_filter, StringComparison.CurrentCultureIgnoreCase) || g.Name.Contains(_filter, StringComparison.CurrentCultureIgnoreCase);
        var visible = Library.Apply(AppState.VisibleGames.Where(g => !g.NotInstalled).Where(Matches));
        var pinned = AppState.PinnedGames().Where(g => visible.Contains(g)).ToList();
        var rest = visible.Where(g => !AppState.IsPinned(g.Id)).ToList();
        if (f.ShowNotInstalled && !f.OptiOnly && !OwnedLibrary.IsLoaded) _ = LoadOwnedAsync();
        var owned = LibraryRules.OwnedShown(_filter);

        var games = new JsonObject();
        var ownedTiles = new JsonObject();
        JsonArray Ids(IEnumerable<Game> list)
        {
            var a = new JsonArray();
            foreach (var g in list)
            {
                a.Add((JsonNode)g.Id);
                if (!games.ContainsKey(g.Id)) games[g.Id] = Tile(g);
            }
            return a;
        }
        JsonArray OwnedIds(IEnumerable<OwnedGame> list)
        {
            var a = new JsonArray();
            foreach (var g in list)
            {
                a.Add((JsonNode)g.Id);
                if (!ownedTiles.ContainsKey(g.Id)) ownedTiles[g.Id] = OwnedTile(g);
            }
            return a;
        }

        var sections = new JsonArray();
        if (pinned.Count > 0)
            sections.Add((JsonNode)new JsonObject { ["kind"] = "pinned", ["key"] = "pinned", ["count"] = pinned.Count, ["open"] = true, ["games"] = Ids(pinned), ["owned"] = new JsonArray() });
        if (f.GroupByLauncher)
        {
            var ownedBy = owned.GroupBy(g => "store:" + g.Store).ToDictionary(g => g.Key, g => g.ToList());
            var groups = Library.Groups(rest.Concat(ownedBy.Where(o => !rest.Any(g => StoreLogos.GroupOf(g).Key == o.Key)).Select(o => OwnedLibrary.AsGame(o.Value[0]))));
            foreach (var (key, list) in groups)
            {
                var installed = list.Where(g => !g.NotInstalled).ToList();
                var mine = ownedBy.GetValueOrDefault(key) ?? [];
                var group = StoreLogos.GroupOf(list[0]);
                sections.Add((JsonNode)new JsonObject
                {
                    ["kind"] = "group", ["key"] = key, ["label"] = group.Label, ["store"] = list[0].Store.ToString(), ["folder"] = group.Folder is not null,
                    ["count"] = installed.Count, ["open"] = !Library.IsCollapsed(key), ["games"] = Ids(installed), ["owned"] = OwnedIds(mine),
                });
            }
        }
        else
        {
            sections.Add((JsonNode)new JsonObject { ["kind"] = "all", ["key"] = "all", ["count"] = rest.Count, ["open"] = true, ["games"] = Ids(rest), ["owned"] = new JsonArray() });
            if (owned.Count > 0)
                sections.Add((JsonNode)new JsonObject { ["kind"] = "owned", ["key"] = "owned", ["count"] = owned.Count, ["open"] = true, ["games"] = new JsonArray(), ["owned"] = OwnedIds(owned) });
        }

        int total = pinned.Count + rest.Count;
        int all = AppState.VisibleGames.Count(g => !g.NotInstalled);
        string count = (_filter.Length > 0 ? L.F(total == 1 ? "{0} game matching \"{1}\"" : "{0} games matching \"{1}\"", total, _filter)
                : f.IsFiltering && total != all ? L.F("{0} of {1} games (filtered)", total, all) : L.N(total, "{0} game", "{0} games"))
            + (owned.Count > 0 ? "  ·  " + L.F("{0} not installed", owned.Count) : "");
        string? empty = total == 0 && owned.Count == 0
            ? _filter.Length > 0 ? L.T("No game matches the search.")
            : f.IsFiltering ? L.T("No game passes the filters. Open Filters and reset them.")
            : L.T("No games found. Use “Add a game or games folder” at the bottom of the pane.")
            : null;

        var s = AppState.Settings;
        var tags = new JsonObject();
        foreach (var k in new[] { "pin", "opti", "rs", "rdx", "uplus", "dxvk", "tech", "time", "ach", "deck" }) tags[k] = s.CoverTag(k);

        return new JsonObject
        {
            ["filter"] = _filter,
            ["summary"] = Summary(),
            ["count"] = count,
            ["empty"] = empty,
            ["tileSize"] = f.TileSize,
            ["cover3d"] = s.Cover3DCases,
            ["animateOnHover"] = s.AnimateCoversOnHover,
            ["toolbar"] = Toolbar(),
            ["coverTags"] = tags,
            ["recent"] = _filter.Length > 0 ? null : Recent(),
            ["sections"] = sections,
            ["games"] = games,
            ["owned"] = ownedTiles,
        };
    }

    static async Task LoadOwnedAsync()
    {
        await OwnedLibrary.LoadAsync();
        Changed();
        if (App.Window?.DispatcherQueue is { } ui) _ = Library.LoadOwnedStatsAsync(ui);
    }

    static JsonObject Tile(Game g)
    {
        var gs = AppState.Settings.Games.TryGetValue(g.Id, out var x) ? x : null;
        var overCover = ArtOverrides.Get(g.Id, ArtKind.Cover);
        var animPath = ArtOverrides.GetAnimatedCover(g.Id);
        var animUrl = animPath is null ? null : (WebFiles.CoverVideoUrl(animPath)
            ?? $"https://{WebHost.FilesHost}/art/{Uri.EscapeDataString(g.Id)}?k=AnimatedCover&v={CoverVersion(g.Id)}");
        bool animOnly = gs?.AnimatedCoverOnly == true;
        string primary = (animOnly && animUrl is not null)
            ? animUrl
            : WebFiles.CoverVideoUrl(overCover) ?? WebFiles.Url("cover", g.Id, CoverVersion(g.Id));
        return new()
        {
            ["id"] = g.Id,
            ["title"] = g.Title,
            ["label"] = StoreLogos.GroupOf(g).Label,
            ["store"] = g.Store.ToString(),
            ["cover"] = primary,
            ["animCover"] = animUrl,
            ["animOnly"] = animOnly,
            ["installing"] = g.Installing,
            ["pinned"] = AppState.IsPinned(g.Id),
        };
    }

    static JsonObject OwnedTile(OwnedGame g) => new()
    {
        ["id"] = g.Id,
        ["name"] = g.Name,
        ["store"] = g.Store.ToString(),
        ["label"] = StoreLogos.Label(g.Store),
        ["cover"] = WebFiles.Url("owned", g.Id, CoverVersion(g.Id)),
        ["installed"] = AppState.Find(g.Id) is { Installing: false, NotInstalled: false },
    };

    /// <summary>What a cover's address changes with: the user's own cover and Edit artwork in this session.</summary>
    static string CoverVersion(string id, ArtKind kind = ArtKind.Cover)
    {
        var own = kind == ArtKind.Cover && AppState.Settings.Games.TryGetValue(id, out var gs) ? gs.CustomCover : null;
        var art = ArtOverrides.Get(id, kind);
        int n = CoverVersions.GetValueOrDefault(id);
        if (own is null && art is null && n == 0) return "";
        var ver = ((uint)HashCode.Combine(own, art, n)).ToString("x");
        return (art ?? own)?.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) == true ? ver + ".webm" : ver;
    }

    /// <summary>"331 h played · 65 of 520 achievements" (LibraryPage.FillSummary).</summary>
    static string Summary()
    {
        var stats = AppState.VisibleGames.Where(g => !g.NotInstalled).Select(g => Library.StatsOf(g.Id)).Where(x => x is not null).Select(x => x!).ToList();
        var parts = new List<string>();
        long minutes = stats.Sum(x => x.Minutes);
        if (minutes >= 60) parts.Add(L.F("{0:#,0} h played", Math.Round(minutes / 60.0)));
        else if (minutes > 0) parts.Add(L.N((int)minutes, "{0} minute played", "{0} minutes played"));
        int total = stats.Sum(x => x.AchTotal);
        if (total > 0) parts.Add(L.F("{0:#,0} of {1:#,0} achievements", stats.Sum(x => x.AchUnlocked), total));
        return string.Join("  ·  ", parts);
    }

    // ---------- the bar ----------

    static JsonObject Icon(string kind, string? value = null, string? color = null, bool folder = false) => new() { ["k"] = kind, ["v"] = value, ["c"] = color, ["folder"] = folder };

    static JsonObject Toolbar()
    {
        var f = AppState.Settings.Library;
        JsonObject cIcon;
        string cValue;
        if (f.Collection == GameCollections.Favorites) { cIcon = Icon("heart"); cValue = L.T("Favorites"); }
        else if (GameCollections.Find(f.Collection) is { } col) { cIcon = Icon("folder", color: WebTheme.Css(LibraryRules.CollectionColor(col.Id))); cValue = col.Name; }
        else { cIcon = Icon("oct", "stack"); cValue = L.T("All"); }
        JsonObject lIcon = Icon("oct", "stack");
        string lValue = L.T("All");
        if (f.Launchers.Count == 1)
        {
            var key = f.Launchers.First();
            if (AppState.VisibleGames.FirstOrDefault(g => StoreLogos.GroupOf(g).Key == key) is { } sample)
            {
                var g = StoreLogos.GroupOf(sample);
                lIcon = Icon("store", sample.Store.ToString(), folder: g.Folder is not null);
                lValue = g.Label;
            }
            else if (key.StartsWith("store:", StringComparison.Ordinal) && Enum.TryParse<GameStore>(key[6..], out var store))
            {
                lIcon = Icon("store", store.ToString());
                lValue = StoreLogos.Label(store);
            }
        }
        else if (f.Launchers.Count > 1) lValue = L.N(f.Launchers.Count, "{0} launcher", "{0} launchers");
        var sort = LibraryRules.SortIcons.FirstOrDefault(x => x.Key == f.Sort);
        if (sort.Key is null) sort = LibraryRules.SortIcons[0];
        string sortIcon = f.Descending ? "sortdesc" : sort.Key switch
        {
            "recent" => "clock", "name" => "typography", "added" => "calendar", "playtime" => "stopwatch", "achievements" => "trophy", _ => "cpu",
        };
        int other = (f.OptiOnly ? 1 : 0) + (f.Tech.Count > 0 ? 1 : 0) + (f.ShowNotInstalled ? 1 : 0);
        return new JsonObject
        {
            ["collection"] = new JsonObject { ["label"] = L.T("Collection"), ["icon"] = cIcon, ["value"] = cValue },
            ["launchers"] = new JsonObject { ["label"] = L.T("Launchers"), ["icon"] = lIcon, ["value"] = lValue },
            ["sort"] = new JsonObject { ["label"] = L.T("Sort by"), ["icon"] = Icon("oct", sortIcon), ["value"] = L.T(sort.Name) + (f.Descending ? " ↓" : "") },
            ["filters"] = new JsonObject { ["label"] = "", ["icon"] = Icon("oct", "filter"), ["value"] = L.T("Filters"), ["badge"] = other },
        };
    }

    /// <summary>A right-click on a cover: the page's own menu for the game (installed or not).</summary>
    static void Menu(JsonObject a) => WebBridge.ShowMenu(WebBridge.Str(a, "id"), WebBridge.Bool(a, "owned"), a);

    /// <summary>The Play pill of a cover (or the banner): what LaunchChip's click does for the game now.</summary>
    internal static void Launch(string id)
    {
        if (AppState.Find(id) is { NotInstalled: false } game)
        {
            _ = LaunchChip.ClickAsync(game, LaunchChip.ModeOf(game, false), null);
            return;
        }
        // A game owned but not installed: Install (or its download's progress: Downloads).
        if (OwnedLibrary.Find(id) is { } owned)
        {
            var asGame = AppState.FindAny(id) ?? OwnedLibrary.AsGame(owned);
            _ = LaunchChip.ClickAsync(asGame, LaunchChip.ModeOf(asGame, true), () => OwnedLibrary.Install(owned));
        }
    }

    // ---------- Last played and the latest achievements ----------

    static JsonObject? Recent()
    {
        if (LibraryRules.LastPlayed() is not { } played) return null;
        var (game, stats) = played;
        var facts = new List<string> { L.F("Played {0}", LibraryRules.Ago(stats.LastPlayed!.Value)) };
        if (stats.Minutes > 0) facts.Add(LibraryRules.Hours(stats.Minutes));
        facts.Add(StoreLogos.GroupOf(game).Label);
        var unlocks = new JsonArray();
        foreach (var u in Library.Unlocks.Take(10))
        {
            var item = u.Item;
            string tier = item.GlobalPercent switch { null or > 50 => "Bronze", > 30 => "Silver", _ => "Gold" };
            unlocks.Add((JsonNode)new JsonObject
            {
                ["game"] = u.Game.Id,
                ["gameTitle"] = u.Game.Title,
                ["cover"] = AppState.Find(u.Game.Id) is not null ? WebFiles.Url("cover", u.Game.Id, CoverVersion(u.Game.Id)) : WebFiles.Url("owned", u.Game.Id),
                ["key"] = item.Key,
                ["name"] = item.Name,
                ["description"] = item.Description,
                ["when"] = LibraryRules.Ago(u.At),
                ["percent"] = item.GlobalPercent is { } p ? Math.Round(p, 1) : null,
                ["tier"] = tier,
                ["icon"] = WebFiles.Img(item.IconUrl, "ach"),
            });
        }
        int week = Library.UnlocksThisWeek + Library.OwnedUnlocksThisWeek;
        return new JsonObject
        {
            ["id"] = game.Id,
            ["title"] = game.Title,
            ["facts"] = string.Join("  ·  ", facts),
            ["ach"] = stats.AchTotal > 0 ? new JsonObject { ["unlocked"] = stats.AchUnlocked, ["total"] = stats.AchTotal, ["text"] = L.F("{0} / {1} achievements", stats.AchUnlocked, stats.AchTotal) } : null,
            ["hero"] = WebFiles.HeroOrVideoUrl("hero", game.Id, ArtOverrides.Get(game.Id, ArtKind.Banner), CoverVersion(game.Id, ArtKind.Banner)),
            ["logo"] = WebFiles.Url("logo", game.Id, CoverVersion(game.Id, ArtKind.Logo)),
            ["week"] = week > 0 ? L.F("{0} this week", week) : null,
            ["unlocks"] = unlocks,
        };
    }

    // ---------- what each cover carries ----------

    // Achievement counts per game for the session (as LibraryPage.AchCounts); a new unlock counts them again.
    static readonly Dictionary<string, (int Unlocked, int Total)?> AchCounts = new(StringComparer.OrdinalIgnoreCase);
    static bool _achWatched;

    /// <summary>
    /// The tags of the covers that came on screen: mods in the folder, upscaler tags, hours and achievements. Read off the UI
    /// thread; tags still to be fetched from the web come later as a "library.tags" event.
    /// </summary>
    static async Task<JsonNode?> Extras(JsonObject a)
    {
        if (!_achWatched)
        {
            _achWatched = true;
            AchievementWatcher.Changed += _ => AchCounts.Clear();
        }
        if (a["ids"] is not JsonArray ids) return null;
        var s = AppState.Settings;
        var games = ids.Select(i => AppState.Find(i is JsonValue v && v.TryGetValue<string>(out var id) ? id : null))
            .Where(g => g is { NotInstalled: false })
            .Select(g => g!)
            .DistinctBy(g => g.Id, StringComparer.OrdinalIgnoreCase)
            .ToList();
        var settings = games.ToDictionary(g => g.Id, g => s.Games.GetValueOrDefault(g.Id), StringComparer.OrdinalIgnoreCase);
        var known = games.ToDictionary(g => g.Id, g => Library.StatsOf(g.Id)?.Tags, StringComparer.OrdinalIgnoreCase);
        var ach = games.ToDictionary(g => g.Id, g => AchCounts.GetValueOrDefault(g.Id), StringComparer.OrdinalIgnoreCase);
        var achKnown = games.Where(g => AchCounts.ContainsKey(g.Id)).Select(g => g.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
        bool mods = s.CoverTag("opti") || s.CoverTag("rs") || s.CoverTag("rdx") || s.CoverTag("uplus") || s.CoverTag("dxvk");
        bool time = s.CoverTag("time"), achOn = s.CoverTag("ach"), tech = s.CoverTag("tech");
        var modOn = new Dictionary<string, bool>(StringComparer.OrdinalIgnoreCase);
        foreach (var k in new[] { "opti", "rs", "rdx", "uplus", "dxvk" }) modOn[k] = s.CoverTag(k);

        var read = await Task.Run(() =>
        {
            var result = new List<(Game Game, List<ModTag> Mods, long Minutes, DateTime? Last, (int Unlocked, int Total)? Ach, bool AchRead)>();
            foreach (var g in games)
            {
                var gs = settings[g.Id];
                List<ModTag> found = [];
                long minutes = 0;
                DateTime? last = null;
                var counts = ach[g.Id];
                bool achRead = false;
                try { if (mods) found = InstalledMods.Find(g, gs).Where(m => modOn.GetValueOrDefault(m.Key)).ToList(); }
                catch (Exception ex) { Log.Warn($"Mod tags for {g.Name}: {ex.Message}"); }
                try
                {
                    if (time)
                    {
                        var p = Playtime.Get(g, gs ?? new GameSettings());
                        minutes = p.Minutes;
                        last = p.LastPlayed;
                    }
                }
                catch (Exception ex) { Log.Warn($"Play time for {g.Name}: {ex.Message}"); }
                try
                {
                    if (achOn && !achKnown.Contains(g.Id) && (g is { Store: GameStore.Steam, SteamAppId: not null } or { EmulatorAppId: not null }
                        || g.Store is GameStore.Gog or GameStore.Epic || Core.Achievements.XboxAchievements.Applies(g)))
                    {
                        var set = SteamAchievements.ReadFor(g);
                        counts = set is { Total: > 0 } ? (set.UnlockedCount, set.Total) : null;
                        achRead = true;
                    }
                }
                catch (Exception ex) { Log.Warn($"Achievements for {g.Name}: {ex.Message}"); }
                result.Add((g, found, minutes, last, counts, achRead));
            }
            return result;
        });

        var o = new JsonObject();
        foreach (var r in read)
        {
            if (r.AchRead) AchCounts[r.Game.Id] = r.Ach;
            var modArray = new JsonArray();
            foreach (var m in r.Mods) modArray.Add((JsonNode)new JsonObject { ["key"] = m.Key, ["short"] = m.Short, ["color"] = WebTheme.Css(m.Color), ["detail"] = m.Detail });
            o[r.Game.Id] = new JsonObject
            {
                ["mods"] = modArray,
                ["tags"] = tech && known[r.Game.Id] is { } t ? new JsonArray(t.Select(x => (JsonNode?)x).ToArray()) : null,
                ["minutes"] = r.Minutes,
                ["time"] = r.Minutes > 0 ? Playtime.FormatTime(r.Minutes) : null,
                ["timeShort"] = r.Minutes > 0 ? Library.ShortTime(r.Minutes) : null,
                ["timeTip"] = r.Minutes > 0 ? L.F("Played {0:0.#} hours", r.Minutes / 60.0) + (r.Last is { } when ? ", " + L.F("last on {0:d MMM yyyy}", when) : "") : null,
                ["ach"] = r.Ach is { } c ? new JsonObject { ["unlocked"] = c.Unlocked, ["total"] = c.Total } : null,
            };
            if (tech && known[r.Game.Id] is null) _ = FetchTagsAsync(r.Game);
        }
        return o;
    }

    static readonly HashSet<string> Fetching = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>A cover's upscaler tags not read yet (PCGamingWiki): fetched, kept in the stats, and sent when they arrive.</summary>
    static async Task FetchTagsAsync(Game game)
    {
        if (!Fetching.Add(game.Id)) return;
        try
        {
            var appId = await GameInfo.SteamAppIdAsync(game, CancellationToken.None);
            var tags = await Pcgw.GetUpscalerTagsAsync(game, appId, CancellationToken.None);
            Library.SetTags(game.Id, tags);
            WebHost.Post("library.tags", new JsonObject { ["id"] = game.Id, ["tags"] = new JsonArray(tags.Select(x => (JsonNode?)x).ToArray()) });
        }
        catch (Exception ex) { Log.Warn($"Upscaler tags for {game.Name}: {ex.Message}"); }
        finally { Fetching.Remove(game.Id); }
    }
}
