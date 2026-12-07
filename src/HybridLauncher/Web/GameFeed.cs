using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Opti;
using HybridLauncher.Core.Steam;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The game page in the web UI: the banner, the launch bar, the tab row and what the tabs show. "game" is the page's state
/// (built on the UI thread from the app's lists; what needs the disk or the network is read off it and kept in
/// <see cref="Extra"/>). The tabs' content is asked for with "game.section" and "game.data" (read once per game, kept for the
/// session). The parts that are flows with dialogs in the middle (install, mods, Ultra+, Properties) open the classic page.
/// </summary>
internal static class GameFeed
{
    /// <summary>What was read off the UI thread for the game shown (per game, so a quick switch never mixes two).</summary>
    sealed class Extra
    {
        public string Id = "";
        public CancellationTokenSource Cts = new();
        public GameArt? Art;
        public string? SteamAppId;
        public string Api = "", ApiTip = "";
        public string ExeLine = "";
        public bool ExeAlert;
        public string LastPlayed = "—", PlayTime = "—", PlayTip = "";
        public AchievementSet? Ach;
        public bool AchRead;
        public string? ConfigDir, SaveDir;
        public string ConfigSize = "", SaveSize = "";
        public List<JsonObject> Badges = [];
        public List<JsonObject> Tech = [];
        public int ModProblems;
        public bool? HdrCapable;
        public bool? WindowsHdr;
        public readonly Dictionary<string, Task<JsonNode?>> Sections = [];
    }

    static readonly Dictionary<string, int> ArtVersions = new(StringComparer.OrdinalIgnoreCase);

    public static void ForgetArt(string id)
    {
        ArtVersions[id] = ArtVersions.GetValueOrDefault(id) + 1;
        BpCache.Remove(id);
        if (IsCurrent(id)) _ = ReadArtAsync(_x);
    }

    static Extra _x = new();
    static string _tab = "";

    public static string? Current => _x.Id.Length > 0 ? _x.Id : null;

    public static void Register()
    {
        AppState.PinsChanged += Changed;
        AppState.GamesChanged += Changed;
        GameSessions.Changed += _ => Changed();
        GameSessions.Ended += g => { BpCache.Remove(g.Id); BpDetailsCache.Remove(g.Id); BpFeedCache.Remove(g.Id); if (IsCurrent(g.Id)) Changed(); };
        GameSessions.PlaytimeChanged += id => { if (IsCurrent(id)) _ = ReadStatsAsync(_x); };
        Downloads.Changed += Changed;
        GameUpdater.Changed += Changed;
        AchievementWatcher.Changed += changed => { if (_x.Id.Length > 0) _ = ReadAchievementsAsync(_x); };
        GameInfo.ArtChanged += id => WebFeeds.Later("game.art", () => { if (IsCurrent(id)) _ = ReadArtAsync(_x); });

        WebBridge.On("game.play", a => { if (IsCurrent(WebBridge.Str(a, "id"))) LibraryFeed.Launch(_x.Id); });
        WebBridge.On("game.update", a =>
        {
            if (Game() is not { } g) return;
            if (GameSessions.IsActive(g.Id)) { App.Window?.ShowError(L.F("{0} is running", g.Title), L.T("Close the game first: it updates once it is closed.")); return; }
            GameUpdater.StartAvailable(g.Id);
            Changed();
        });
        WebBridge.On("game.pause", a =>
        {
            if (Game() is not { } g || Downloads.Active(g.Id) is not { Direct: true } job) return;
            if (job.Queued) Downloads.StartNow(job);
            else if (job.State == DownloadState.Paused) Downloads.Resume(job);
            else Downloads.Pause(job);
        });
        WebBridge.On("game.openDownloads", _ => App.Window?.OpenDownloads());
        WebBridge.On("game.hdr", a =>
        {
            if (Game() is not { } g) return;
            var s = AppState.Settings.For(g.Id);
            s.SmartHdr = WebBridge.Bool(a, "on");
            SettingsStore.Save();
            App.Window?.ShowInfo(s.SmartHdr
                ? L.F("Smart HDR is on for {0}: HDR turns on when you press Play and off when the game closes.", g.Title)
                : L.F("Smart HDR is off for {0}.", g.Title));
            Changed();
        });
        WebBridge.On("game.args", a =>
        {
            if (Game() is not { } g) return;
            var s = AppState.Settings.For(g.Id);
            var text = WebBridge.Str(a, "text").Trim();
            if (s.LaunchArgs == text) return;
            s.LaunchArgs = text;
            SettingsStore.Save();
        });
        WebBridge.On("game.fav", a =>
        {
            if (Game() is { } g) AppState.SetPinned(g.Id, !AppState.IsPinned(g.Id));
        });
        WebBridge.On("game.folder", a =>
        {
            if (Game() is not { } g) return;
            var s = AppState.Settings.For(g.Id);
            switch (WebBridge.Str(a, "kind"))
            {
                case "saves": if (_x.SaveDir is { } sv) GameLauncher.OpenFolder(sv); break;
                case "config": if (_x.ConfigDir is { } cf) GameLauncher.OpenFolder(cf); break;
                default: GameLauncher.OpenFolder(GameScanner.TargetDir(g, s) ?? g.InstallDir); break;
            }
        });
        WebBridge.On("game.store", async a =>
        {
            if (Game() is not { } g) return null;
            try
            {
                if (await StoreLinks.OpenAsync(g, _x.SteamAppId ?? g.SteamAppId) is null)
                    App.Window?.ShowInfo(L.F("{0} was added by hand and no store page was found for it.", g.Title));
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
            return null;
        });
        WebBridge.On("game.link", async a =>
        {
            if (Game() is not { } g) return null;
            try
            {
                var name = GameNames.PlainOrClean(GameNames.LookupName(g));
                var url = WebBridge.Str(a, "kind") switch
                {
                    "nexus" => await NexusMods.PageForAsync(name),
                    "pcgw" => GameInfo.PcGamingWikiUrl(g, _x.SteamAppId ?? g.SteamAppId),
                    "steamdb" => _x.SteamAppId is { } sid ? $"https://steamdb.info/app/{sid}/" : null,
                    "optiwiki" => await CompatWiki.PageForAsync(name),
                    _ => WebBridge.Str(a, "url"),
                };
                if (!string.IsNullOrEmpty(url)) GameLauncher.OpenUri(url);
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Could not open the page"), ex.Message, ex); }
            return null;
        });
        WebBridge.On("game.open", a => { if (!string.IsNullOrEmpty(WebBridge.Str(a, "url"))) GameLauncher.OpenUri(WebBridge.Str(a, "url")); });
        WebBridge.On("game.tab", a =>
        {
            var tab = WebBridge.Str(a, "tab");
            if (tab.Length == 0) return;
            _tab = tab;
            if (WebBridge.Bool(a, "remember")) { AppState.Settings.GameTab = tab; SettingsStore.Save(); }
            Changed();
        });
        WebBridge.On("game.menu", a =>
        {
            if (Game() is { } g) WebBridge.ShowMenu(g.Id, false, a);
        });
        WebBridge.On("game.classic", a =>
        {
            if (Game() is not { } g) return;
            // Properties is a window over the page (it shows above the browser): no need to leave the web page for it.
            if (WebBridge.Bool(a, "properties")) { App.Window?.ShowProperties(g.Id); return; }
            var tab = WebBridge.Str(a, "tab");
            if (tab.Length > 0) { AppState.Settings.GameTab = tab; SettingsStore.Save(); }
            App.Window?.OpenGameClassic(g.Id);
        });
        WebBridge.On("game.tabs", async a =>
        {
            WebHost.Post("customize", new JsonObject { ["kind"] = WebBridge.Str(a, "kind").Length > 0 ? WebBridge.Str(a, "kind") : "tabs" });
            await Task.CompletedTask;
        });
        WebBridge.On("game.tabsGet", a =>
        {
            if (Game() is not { } g) return Task.FromResult<JsonNode?>(null);
            bool defaults = WebBridge.Bool(a, "defaults");
            var gs = AppState.Settings.For(g.Id);
            var items = new JsonArray();
            foreach (var t in defaults ? GameTabs.All.ToList() : GameTabs.Ordered())
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = t.Id, ["name"] = t.Name, ["info"] = t.Info, ["glyph"] = t.Glyph, ["tint"] = WebTheme.Css(t.Tint),
                    ["everywhere"] = defaults || !GameTabs.HiddenEverywhere(t.Id), ["here"] = defaults || !gs.HiddenTabs.Contains(t.Id),
                });
            return Task.FromResult<JsonNode?>(new JsonObject { ["title"] = L.T("Customize tabs"), ["gameTitle"] = g.Title, ["items"] = items });
        });
        WebBridge.On("game.tabsSave", a =>
        {
            if (Game() is not { } g || a?["items"] is not JsonArray arr) return;
            var gs = AppState.Settings.For(g.Id);
            var order = new List<string>();
            AppState.Settings.HiddenTabs.Clear();
            foreach (var node in arr)
            {
                if (node is not JsonObject o) continue;
                var id = o["id"]?.GetValue<string>() ?? "";
                if (id.Length == 0) continue;
                order.Add(id);
                if (o["everywhere"]?.GetValue<bool>() != true) AppState.Settings.HiddenTabs.Add(id);
                if (o["here"]?.GetValue<bool>() != true) gs.HiddenTabs.Add(id); else gs.HiddenTabs.Remove(id);
            }
            if (order.Count > 0) GameTabs.SaveOrder(order);
            if (GameTabs.All.All(t => GameTabs.Hidden(t.Id, gs))) { AppState.Settings.HiddenTabs.Remove("overview"); gs.HiddenTabs.Remove("overview"); }
            SettingsStore.Save();
            Push();
        });
        WebBridge.On("game.dashGet", a =>
        {
            bool defaults = WebBridge.Bool(a, "defaults");
            var items = new JsonArray();
            foreach (var c in defaults ? DashboardCards.All.ToList() : DashboardCards.Ordered())
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = c.Id, ["name"] = c.Name, ["info"] = DashboardCards.Info(c.Id),
                    ["glyph"] = c.Glyph.Length > 0 ? c.Glyph : "\uE736", ["tint"] = WebTheme.Css(DashboardCards.TintOf(c.Id)),
                    ["wide"] = c.Wide, ["shown"] = defaults || !DashboardCards.Hidden(c.Id),
                });
            return Task.FromResult<JsonNode?>(new JsonObject { ["title"] = L.T("Customize the dashboard"), ["items"] = items });
        });
        WebBridge.On("game.dashSave", a =>
        {
            if (a?["items"] is not JsonArray arr) return;
            var order = new List<string>();
            AppState.Settings.DashboardHidden.Clear();
            foreach (var node in arr)
            {
                if (node is not JsonObject o) continue;
                var id = o["id"]?.GetValue<string>() ?? "";
                if (id.Length == 0) continue;
                order.Add(id);
                if (o["shown"]?.GetValue<bool>() != true) AppState.Settings.DashboardHidden.Add(id);
            }
            AppState.Settings.DashboardOrder = [DashboardCards.OrderMark, .. order];
            SettingsStore.Save();
            WebHost.Post("dashChanged", new JsonObject { ["at"] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds() });
        });
        WebBridge.On("game.hideTab", a =>
        {
            if (Game() is not { } g) return;
            var id = WebBridge.Str(a, "id");
            if (VisibleTabs().Count <= 1) { App.Window?.ShowInfo(L.T("That is the only tab left: keep at least one.")); return; }
            var s = AppState.Settings.For(g.Id);
            if (WebBridge.Bool(a, "everywhere")) AppState.Settings.HiddenTabs.Add(id); else s.HiddenTabs.Add(id);
            SettingsStore.Save();
            Push();
        });
        WebBridge.On("game.moveTab", a =>
        {
            var from = WebBridge.Str(a, "id");
            var to = WebBridge.Str(a, "before");
            var all = GameTabs.Ordered().Select(t => t.Id).ToList();
            if (!all.Remove(from)) return;
            int at = to.Length == 0 ? all.Count : all.IndexOf(to);
            all.Insert(at < 0 ? all.Count : at, from);
            GameTabs.SaveOrder(all);
            Push();
        });
        WebBridge.On("game.section", a => Section(WebBridge.Str(a, "section")));
        WebBridge.On("game.reviewsQuery", async a =>
        {
            var aid = _x.SteamAppId ?? Game()?.SteamAppId;
            if (string.IsNullOrEmpty(aid)) return null;
            var filter = WebBridge.Str(a, "filter");
            var cursor = WebBridge.Str(a, "cursor");
            int page = Math.Max(1, a?["page"]?.GetValue<int>() ?? 1);
            var (items, nextCursor, hasMore) = await SteamReviews.QueryAsync(aid, filter, cursor, page, CancellationToken.None);
            return new JsonObject
            {
                ["items"] = ReviewCardsJson(items),
                ["cursor"] = nextCursor,
                ["hasMore"] = hasMore,
            };
        });
        WebBridge.On("game.achievements", _ => Task.FromResult<JsonNode?>(Achievements()));
        WebBridge.On("game.achExport", _ => AchExportAsync());
        WebBridge.On("game.bpCard", BpCardAsync);
        WebBridge.On("game.bpDetails", BpDetailsAsync);
        WebBridge.On("game.bpFeed", BpFeedAsync);
        // The Dashboard as DashboardView lays it out: the cards in the user's order, the hidden ones out, the folded ones folded.
        WebBridge.On("game.dash", _ => Task.FromResult<JsonNode?>(Dash()));
        WebBridge.On("game.dashFold", a =>
        {
            var key = "dash." + WebBridge.Str(a, "id");
            if (a?["open"]?.GetValue<bool>() == true) AppState.Settings.CollapsedCards.Remove(key); else AppState.Settings.CollapsedCards.Add(key);
            DispatcherLow(SettingsStore.Save);
        });
        WebBridge.On("game.activity", _ => Task.FromResult<JsonNode?>(Activity()));
        WebBridge.On("game.notes", a => Task.FromResult<JsonNode?>(Notes(a)));
        WebBridge.On("game.quick", QuickAsync);
        WebBridge.On("game.hideBadges", _ =>
        {
            AppState.Settings.HiddenPageParts.Add(PageParts.InstalledMods);
            SettingsStore.Save();
            App.Window?.ShowInfo(L.T("Installed mods hidden on the banner of every game. Settings → Appearance → Game page shows them again."));
            Push();
        });
        WebBridge.On("game.toggleBadges", _ =>
        {
            if (!AppState.Settings.HiddenPageParts.Remove(PageParts.InstalledMods))
                AppState.Settings.HiddenPageParts.Add(PageParts.InstalledMods);
            SettingsStore.Save();
            Push();
        });
        WebBridge.On("game.toggleLinks", _ =>
        {
            var s = AppState.Settings;
            bool anyShown = !s.HideBannerLinks && new[] { "nexus", "pcgw", "steamdb", "optiwiki" }.Any(k => !s.HiddenBannerLinks.Contains(k) && (k != "steamdb" || _x.SteamAppId is not null));
            if (anyShown)
            {
                s.HideBannerLinks = true;
            }
            else
            {
                s.HideBannerLinks = false;
                if (!new[] { "nexus", "pcgw", "steamdb", "optiwiki" }.Any(k => !s.HiddenBannerLinks.Contains(k) && (k != "steamdb" || _x.SteamAppId is not null)))
                    s.HiddenBannerLinks.Clear();
            }
            SettingsStore.Save();
            Push();
        });
        WebBridge.On("game.hideLink", a =>
        {
            var kind = WebBridge.Str(a, "kind");
            if (kind.Length == 0) return;
            AppState.Settings.HiddenBannerLinks.Add(kind);
            SettingsStore.Save();
            Push();
        });
        WebBridge.On("game.toggleBannerLink", a =>
        {
            var kind = WebBridge.Str(a, "kind");
            if (kind.Length == 0) return;
            var s = AppState.Settings;
            string[] all = ["nexus", "pcgw", "steamdb", "optiwiki"];
            if (s.HideBannerLinks)
            {
                s.HideBannerLinks = false;
                foreach (var k in all) s.HiddenBannerLinks.Add(k);
                s.HiddenBannerLinks.Remove(kind);
            }
            else if (!s.HiddenBannerLinks.Remove(kind))
            {
                s.HiddenBannerLinks.Add(kind);
            }
            SettingsStore.Save();
            Push();
        });
    }

    static bool IsCurrent(string id) => _x.Id.Length > 0 && string.Equals(_x.Id, id, StringComparison.OrdinalIgnoreCase);

    static string ArtVersion(string id, GameArt? art)
    {
        int n = ArtVersions.GetValueOrDefault(id);
        return ((uint)HashCode.Combine(art?.HeroImage, art?.HeaderImage, art?.LogoImage, n)).ToString("x");
    }

    static string HeroUrl(string id, GameArt? art)
    {
        string? hero = ArtOverrides.Get(id, ArtKind.Banner) ?? art?.HeroImage;
        string? ver = hero is null && art?.HeaderImage is null ? "" : ArtVersion(id, art);
        return WebFiles.HeroOrVideoUrl("hero", id, hero, ver);
    }

    static Game? Game() => _x.Id.Length == 0 ? null : AppState.FindAny(_x.Id);

    public static void Changed() => WebFeeds.Later("game", () => { if (WebHost.Route == "game") Push(); });

    /// <summary>The page for <paramref name="id"/> is shown: its state goes out at once, the rest is read in the background.</summary>
    public static void Shown(string id)
    {
        if (!string.Equals(_x.Id, id, StringComparison.OrdinalIgnoreCase))
        {
            _x.Cts.Cancel();
            _x = new Extra { Id = id };
            _tab = "";
        }
        var x = _x;
        Push(force: true);
        _ = ReadArtAsync(x);
        _ = ReadStatsAsync(x);
        _ = ReadAchievementsAsync(x);
        _ = ReadFoldersAsync(x);
        _ = ReadModsAsync(x);
        _ = ReadHdrAsync(x);
        _ = CheckUltraFitAsync(x);
        _ = GameCloud.RefreshAsync(id);
        if (Game() is { NotInstalled: false, Installing: false } g)
            DispatcherLow(() => { if (IsCurrent(g.Id)) _ = GameUpdater.CheckGameAsync(g.Id); });
    }

    static void DispatcherLow(Action run) => App.Window?.DispatcherQueue.TryEnqueue(DispatcherQueuePriority.Low, () => run());

    public static void Hidden() { }

    /// <summary>Opens one of the page's tabs from the app (a notification, the Home button on an achievement's pop-up).</summary>
    public static void ShowTab(string tab)
    {
        _tab = tab;
        Push();
    }

    /// <summary>The Achievements tab, on one achievement (a pop-up, the Library's latest unlocks, the Home button).</summary>
    public static void ShowAchievement(string key)
    {
        ShowTab("ach");
        WebHost.Post("game.showAchievement", new JsonObject { ["key"] = key });
    }

    internal static void RefreshMods(string id)
    {
        if (!IsCurrent(id)) return;
        _ = ReadModsAsync(_x);
        if (_x.Sections.ContainsKey("opti"))
        {
            lock (_x.Sections) _x.Sections.Remove("opti");
        }
    }

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("GameFeed.Push");
        if (Build() is { } state) WebFeeds.Send("game", state, force);
    }

    // ---------- reading (off the UI thread) ----------

    /// <summary>GamePage.CheckUltraFitAsync: Available("ultra") needs Ultra+'s game list, which is not read yet on a fresh start, so
    /// the tab was missing until something else read it. Read it here and send the tabs again when it arrives.</summary>
    static async Task CheckUltraFitAsync(Extra x)
    {
        if (Core.Mods.UltraPlus.Cached is not null || GameTabs.HiddenEverywhere("ultra")) return;
        try
        {
            await Core.Mods.UltraPlus.GetGamesAsync(ct: x.Cts.Token);
            if (!x.Cts.IsCancellationRequested) Changed();
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Ultra+ list: {ex.Message}"); }
    }

    static async Task ReadArtAsync(Extra x)
    {
        if (Game() is not { } g) return;
        try
        {
            var art = await GameInfo.GetAsync(g, x.Cts.Token);
            x.Art = art;
            x.SteamAppId = art.SteamAppId ?? g.SteamAppId;
            Changed();
            var exe = GameScanner.EffectiveExe(g, AppState.Settings.For(g.Id));
            var info = await GraphicsApi.GetAsync(g, exe, x.SteamAppId, x.Cts.Token);
            if (info.IsKnown)
            {
                x.Api = info.Display.ToUpperInvariant();
                x.ApiTip = L.F("Graphics API: {0}", info.Display) + "\n" + L.F("Source: {0}", L.T(info.Source));
                Changed();
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web game art: {ex.Message}"); }
    }

    static async Task ReadStatsAsync(Extra x)
    {
        if (Game() is not { } g) return;
        var settings = AppState.Settings.For(g.Id);
        try
        {
            var stats = await Task.Run(async () =>
            {
                if (g.Store == GameStore.Epic)
                    try
                    {
                        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                        await EpicStats.RefreshPlaytimeAsync(cts.Token);
                    }
                    catch { }
                return Playtime.Get(g, settings);
            });
            x.LastPlayed = Playtime.FormatLast(stats.LastPlayed);
            x.PlayTime = Playtime.FormatTime(stats.Minutes);
            x.PlayTip = stats.Source is "Steam" or "Epic Games" or "GOG Galaxy"
                ? L.F("From {0}: {1:0.#} hours", stats.Source, stats.Minutes / 60.0)
                : L.T("Counted by Hybrid Launcher while the game runs, when you start it with Play here.");
            Changed();
        }
        catch (Exception ex) { Log.Warn($"Web game play stats: {ex.Message}"); }
    }

    static string? AchAppId(Game g) => g is { Store: GameStore.Steam, SteamAppId: { } id } ? id
        : Core.Achievements.XboxAchievements.Applies(g) ? Core.Achievements.XboxAchievements.Key(g)
        : g.EmulatorAppId is { } emu && AppState.Settings.ReadSteamEmulator ? emu
        : AppState.Settings.ReadGogAchievements && GogAchievements.ProductId(g) is { } gog
            && (GogAccount.SignedIn || GogAchievements.ReadCached(gog) is not null) ? "gog:" + gog
        : g is { Store: GameStore.Epic } && AppState.Settings.ReadEpicAchievements && EpicStats.NamespaceOf(g) is { } ns
            && (EpicAccount.SignedIn || EpicStats.ReadCached(g) is not null) ? "epic:" + ns
        : Core.Achievements.AchievementCache.Read(g)?.AppId;

    static async Task ReadAchievementsAsync(Extra x)
    {
        if (Game() is not { } g) return;
        if (AchAppId(g) is null) { x.Ach = null; x.AchRead = true; Changed(); return; }
        try
        {
            var set = await SteamAchievements.LoadForAsync(g, x.Cts.Token);
            x.Ach = set is { Total: > 0 } ? set : null;
            x.AchRead = true;
            Changed();
            if (x.Ach is { Items.Count: > 0 } loaded && !Core.Net.Http.IsLikelyOffline)
                _ = MediaCache.PrefetchAsync(
                    loaded.Items.OrderByDescending(a => a.Unlocked).SelectMany(a => new[] { a.Unlocked ? a.IconUrl : a.IconGrayUrl ?? a.IconUrl, a.IconUrl }),
                    "ach", 250, x.Cts.Token);
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web game achievements: {ex.Message}"); }
    }

    static async Task ReadFoldersAsync(Extra x)
    {
        if (Game() is not { } g || g.NotInstalled) return;
        var s = AppState.Settings.For(g.Id);
        try
        {
            if (s.SizeMeasuredAt is not { } at || DateTime.Now - at > TimeSpan.FromMinutes(10))
            {
                var bytes = await Task.Run(() => DiskUsage.FolderSize(g.InstallDir, x.Cts.Token), x.Cts.Token);
                s.SizeBytes = bytes;
                s.SizeMeasuredAt = DateTime.Now;
                SettingsStore.Save();
                Changed();
            }
            var wiki = await Pcgw.GetAsync(g, x.SteamAppId ?? g.SteamAppId, x.Cts.Token);
            if (wiki is null) return;
            var store = g.Store;
            var (config, saves) = await Task.Run(() => (Pcgw.ExistingFolder(wiki.ConfigPaths, store), Pcgw.ExistingFolder(wiki.SavePaths, store)));
            x.ConfigDir = config;
            x.SaveDir = saves;
            // The upscaler and frame generation chips on the banner (GamePage.LoadWikiExtrasAsync): the versions the game's own
            // libraries carry win over the wiki's, one chip per maker.
            var files = await Task.Run(() => UpscalerFiles.Scan(g.InstallDir), x.Cts.Token);
            var techTags = UpscalerFiles.Merge(Pcgw.UpscalerTags(string.Join(", ", wiki.UpscalingTech), wiki.Apis).Concat(Pcgw.FrameGenTags(wiki.FrameGenTech)), files);
            x.Tech = UpscalerFiles.Group(techTags, files).Select(t => new JsonObject
            {
                ["text"] = t.Upscaler is not null && t.FrameGen is not null ? $"{t.Upscaler} · {t.FrameGen}" : t.Upscaler ?? $"{t.Family} {t.FrameGen}",
                ["frameGen"] = t.FrameGen is not null,
                ["tip"] = t.Tooltip,
            }).ToList();
            Changed();
            if (config is not null) { x.ConfigSize = DiskUsage.Format(await Task.Run(() => DiskUsage.FolderSize(config, x.Cts.Token))); Changed(); }
            if (saves is not null) { x.SaveSize = DiskUsage.Format(await Task.Run(() => DiskUsage.FolderSize(saves, x.Cts.Token))); Changed(); }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Web game folders: {ex.Message}"); }
    }

    static async Task ReadHdrAsync(Extra x)
    {
        try
        {
            x.HdrCapable = await Task.Run(GameSessions.HdrAvailable);
            x.WindowsHdr = x.HdrCapable == true ? await Task.Run(GameSessions.HdrIsOn) : false;
            Changed();
        }
        catch (Exception ex) { Log.Warn($"Web game HDR: {ex.Message}"); }
    }

    /// <summary>The mods found in the game folder, as small lines on the banner (the version of each, and where it opens).</summary>
    static async Task ReadModsAsync(Extra x)
    {
        if (Game() is not { NotInstalled: false } g) return;
        var settings = AppState.Settings.For(g.Id);
        var dir = GameScanner.TargetDir(g, settings);
        if (dir is null) return;
        var exeDir = GameScanner.EffectiveExe(g, settings) is { } exe ? Path.GetDirectoryName(exe) : null;
        var m = settings.Install;
        try
        {
            var (list, problems) = await Task.Run(() =>
            {
                var found = new List<JsonObject>();
                void Add(string name, string detail, string tab, string color) => found.Add(new JsonObject { ["name"] = name, ["detail"] = detail, ["tab"] = tab, ["color"] = color });
                if (OptiDetector.Detect(dir) is { } opti)
                    Add("OptiScaler", m is not null && !OptiDetector.ReplacedSince(m) ? m.DisplayVersion : CustomBuilds.Brief(opti.Version), "opti", "#B38BFF");
                else if (m is not null && File.Exists(Path.Combine(m.TargetDir, m.DllName)))
                    Add("OptiScaler", m.DisplayVersion, "opti", "#B38BFF");
                if (Core.Mods.ReShade.Detect(dir) is { } reshade) Add("ReShade", reshade.Version, "mods", "#FFA04D");
                if (settings.UltraPlus is { } ultra && Directory.Exists(ultra.Root)) Add("Ultra+", "v" + ultra.Version, "ultra", "#4FD6B0");
                if (settings.RenoDxFiles.Count > 0 && exeDir is not null && settings.RenoDxFiles.Keys.Any(f => File.Exists(Path.Combine(exeDir, f))))
                    Add("RenoDX", string.Join(", ", settings.RenoDxFiles.Keys.Select(Path.GetFileNameWithoutExtension)), "mods", "#6CB8FF");
                if (settings.Luma is { } luma) Add("Luma", luma.Mod, "mods", "#FF6B8A");
                if (settings.Dxvk is { } dxvk) Add(Core.Mods.Dxvk.Name(dxvk.Flavor), dxvk.Version, "mods", "#E84A5F");
                var pr = Core.Mods.ModCheck.Run(settings, dir);
                return (found, pr.Count(p => !settings.DismissedModProblems.Contains(p.Id)));
            });
            x.Badges = list;
            x.ModProblems = problems;
            Changed();
        }
        catch (Exception ex) { Log.Warn($"Web game mods: {ex.Message}"); }
    }

    // ---------- the page's state ----------

    static bool Part(string key) => Game() is not { } g || !PageParts.Hidden(AppState.Settings, AppState.Settings.For(g.Id), key);

    static List<GameTab> VisibleTabs()
    {
        var g = Game();
        var s = g is null ? null : AppState.Settings.For(g.Id);
        return GameTabs.Ordered().Where(t => Available(t.Id) && !GameTabs.Hidden(t.Id, s)).ToList();
    }

    static bool Available(string id)
    {
        if (id == "ach") return _x.Ach is not null;
        if (id == "ultra")
        {
            if (Game() is not { } g) return false;
            var s = AppState.Settings.For(g.Id);
            if (s.UltraPlus is not null || s.UltraPlusKey is not null) return true;
            if (Core.Mods.UltraPlus.Cached is { } games)
                return Core.Mods.UltraPlus.Match(games, g.Name, g.InstallDir, GameScanner.EffectiveExe(g, s)).Count > 0;
            return AppState.Settings.GameTab == "ultra";
        }
        return true;
    }

    /// <summary>The tabs this page draws itself; the others open the classic page (their flows have dialogs in the middle).</summary>
    static readonly HashSet<string> WebTabs = new(StringComparer.OrdinalIgnoreCase) { "overview", "auto", "notes", "quick", "links", "ach", "pcgw", "opti", "mods", "ultra" };

    static JsonObject? Build()
    {
        if (Game() is not { } g) return null;
        var s = AppState.Settings.For(g.Id);
        var x = _x;
        var state = GameSessions.State(g.Id);
        var job = Downloads.Active(g.Id);
        var pending = GameUpdater.AvailableFor(g.Id);
        bool offline = g.NotInstalled;
        var art = x.Art;

        string mode;
        if (g.Installing || offline) mode = job is not null || g.Installing ? "downloading" : "install";
        else if (state == GameRunState.Stopped && job is { IsUpdate: true }) mode = "updating";
        else mode = state switch { GameRunState.Starting => "starting", GameRunState.Running => "running", GameRunState.Stopping => "stopping", _ => "play" };

        if (!offline)
        {
            var exe = GameScanner.EffectiveExe(g, s);
            x.ExeAlert = g.Installing || exe is null;
            x.ExeLine = g.Installing
                ? L.F("Downloading through {0}: Play is ready when it finishes. Cancel it from Downloads.", g.StoreLabel)
                : exe is null
                ? L.T("No game exe found. Use the gear beside Play → Change game exe to pick it.")
                : L.F("Mods go next to {0}  ·  {1}", Path.GetFileName(exe), Path.GetDirectoryName(exe)) + (s.ExeOverride is not null ? "  " + L.T("(chosen by you)") : "");
        }
        else
        {
            x.ExeAlert = false;
            x.ExeLine = "";
        }

        var meta = new List<string>();
        if (!string.IsNullOrWhiteSpace(art?.Developer)) meta.Add(art!.Developer!.ToUpperInvariant());
        if (!string.IsNullOrWhiteSpace(art?.ReleaseDate)) meta.Add(art!.ReleaseDate!.ToUpperInvariant());

        JsonObject? dl = null;
        if (job is { } j && (offline || g.Installing || j.IsUpdate))
        {
            var left = j.Remaining is { } rest ? L.F("{0} left", rest.TotalHours >= 1 ? $"{(int)rest.TotalHours} h {rest.Minutes} min" : rest.TotalMinutes >= 1 ? $"{rest.Minutes} min" : $"{rest.Seconds} s") : "";
            var figures = new List<string>();
            if (j.Total > 0) figures.Add(L.F("{0} of {1}", DiskUsage.Format(j.Done), DiskUsage.Format(j.Total)));
            if (j.State == DownloadState.Downloading && j.Speed > 0) figures.Add($"{DiskUsage.Format((long)j.Speed)}/s");
            var parts = new List<string>();
            if (j.Direct)
            {
                if (j.Queued) parts.Add(L.T("starts when the download before it finishes"));
                else if (j.Preparing) parts.Add(L.F("reading the file list from {0}", StoreLogos.Label(j.Store)));
                else if (j.Error is not null) parts.Add(j.Error);
            }
            else if (j.State == DownloadState.Waiting) parts.Add(L.T("confirm the install in the launcher"));
            bool resume = j.State == DownloadState.Paused || j.Queued;
            bool failed = j.Error is not null && j.State == DownloadState.Paused;
            dl = new JsonObject
            {
                ["state"] = OwnedLibrary.StateText(j) + (j.Total > 0 ? $"  {j.Fraction:P0}" : ""),
                ["left"] = left,
                ["fraction"] = Math.Round(j.Fraction, 4),
                ["indeterminate"] = j.State == DownloadState.Waiting && !j.Queued || (j.State == DownloadState.Downloading && j.Total <= 0),
                ["paused"] = resume && !failed,
                ["error"] = failed,
                ["canPause"] = j.Direct && !j.CancelRequested,
                ["pauseTip"] = failed ? L.T("Retry") : j.Queued ? L.T("Start now") : resume ? L.T("Resume") : L.T("Pause"),
                ["pauseGlyph"] = failed ? "E72C" : resume ? "E768" : "E769",
                ["tip"] = string.Join("  ·  ", figures),
                ["detail"] = string.Join("  ·  ", parts),
            };
        }

        var links = new JsonArray();
        var allLinks = new JsonArray();
        bool bannerIcons = Icons.Show(IconSpots.Banner);
        bool linksPartShown = Part(PageParts.Links);
        var hiddenLinks = AppState.Settings.HiddenBannerLinks;
        bool hideAllLinks = AppState.Settings.HideBannerLinks;
        void Link(string kind, string label, string menuLabel, string? brand, bool wordmark = false)
        {
            bool shown = !hideAllLinks && !hiddenLinks.Contains(kind);
            allLinks.Add((JsonNode)new JsonObject { ["kind"] = kind, ["label"] = menuLabel, ["shown"] = shown });
            if (linksPartShown && shown)
                links.Add((JsonNode)new JsonObject
                {
                    ["kind"] = kind, ["label"] = label, ["menuLabel"] = menuLabel,
                    ["icon"] = brand is null || (!bannerIcons && !wordmark) ? null : WebFiles.Url("brand", brand),
                    ["wordmark"] = wordmark,
                });
        }
        Link("nexus", "Nexus Mods", "Nexus Mods", "NexusMods.svg");
        Link("pcgw", "PCGamingWiki", "PCGamingWiki", "PCGamingWiki.png");
        if (x.SteamAppId is not null) Link("steamdb", "SteamDB", "SteamDB", "SteamDB.svg");
        Link("optiwiki", L.T("OptiScaler Wiki"), L.T("OptiScaler Wiki"), null);

        var badges = new JsonArray();
        if (!AppState.Settings.HiddenPageParts.Contains(PageParts.InstalledMods) || x.ModProblems > 0)
            foreach (var badge in x.Badges) badges.Add((JsonNode)badge.DeepClone());

        var visible = VisibleTabs();
        bool tabColored = GameTabs.Colored;
        bool showTabIcons = !GameTabs.NoIcons;
        bool showSubIcons = !GameTabs.NoSubIcons;
        var tabs = new JsonArray();
        foreach (var t in visible)
        {
            JsonArray? subtabs = null;
            if (!offline && (t.Id == "opti" || t.Id == "mods" || t.Id == "ultra"))
            {
                subtabs = new JsonArray();
                foreach (var st in GameTabs.Sections(t.Id).Where(st => t.Id != "ultra" || UltraFeed.ShowsSection(g.Id, st.Id)))
                    subtabs.Add((JsonNode)new JsonObject
                    {
                        ["id"] = st.Id,
                        ["label"] = st.Name,
                        ["info"] = st.Info,
                        ["glyph"] = st.Glyph.Length == 1 ? ((int)st.Glyph[0]).ToString("X4") : st.Glyph,
                        ["tint"] = WebTheme.Css(st.Tint),
                    });
            }
            tabs.Add((JsonNode)new JsonObject
            {
                ["id"] = t.Id,
                ["name"] = t.Name,
                ["info"] = t.Info,
                ["glyph"] = t.Glyph,
                ["tint"] = WebTheme.Css(t.Tint),
                ["web"] = WebTabs.Contains(t.Id),
                ["home"] = GameTabs.HomeGroup.Contains(t.Id),
                ["subtabs"] = subtabs,
            });
        }
        var open = _tab.Length > 0 ? GameTabs.Resolve(_tab).Tab : GameTabs.Resolve(AppState.Settings.GameTab).Tab;
        if (!visible.Any(t => t.Id == open)) open = visible.FirstOrDefault(t => t.Id == "overview")?.Id ?? visible.FirstOrDefault()?.Id ?? "overview";

        bool smart = s.SmartHdr;
        return new JsonObject
        {
            ["id"] = g.Id,
            ["title"] = g.Title,
            ["tabColored"] = tabColored,
            ["bannerMirror"] = AppState.Settings.BannerMirror,
            ["showTabIcons"] = showTabIcons,
            ["showSubIcons"] = showSubIcons,
            ["store"] = g.Store.ToString(),
            ["storeLabel"] = g.StoreLabel.ToUpperInvariant(),
            ["storeTip"] = StoreLinks.Describe(g, x.SteamAppId ?? g.SteamAppId),
            ["hero"] = HeroUrl(g.Id, art),
            ["hasHero"] = ArtOverrides.Get(g.Id, ArtKind.Banner) is not null || art?.HeroImage is not null || art?.HeaderImage is not null,
            ["logo"] = art?.LogoImage is not null ? WebFiles.Url("logo", g.Id, ArtVersion(g.Id, art)) : null,
            ["meta"] = string.Join("  ·  ", meta),
            ["api"] = x.Api,
            ["apiTip"] = x.ApiTip,
            ["exeLine"] = x.ExeLine,
            ["exeAlert"] = x.ExeAlert,
            ["notInstalled"] = offline,
            ["installing"] = g.Installing,
            ["mode"] = mode,
            ["lastPlayed"] = x.LastPlayed,
            ["playTime"] = x.PlayTime,
            ["playTip"] = x.PlayTip,
            ["download"] = dl,
            ["update"] = pending is not null && job is null,
            ["updateTip"] = L.F("A new version of {0} is out. Click to update it: only the files that changed are downloaded, in Downloads.", g.Title),
            ["hdr"] = new JsonObject
            {
                ["smart"] = smart,
                ["windowsOn"] = !smart && x.WindowsHdr == true,
                ["capable"] = x.HdrCapable != false,
                ["enabled"] = x.HdrCapable != false && state == GameRunState.Stopped && !(job is { IsUpdate: true }),
                ["tip"] = x.HdrCapable == false ? L.T("Smart HDR needs a display that can show HDR: none was found on this PC.")
                    : L.T("Smart HDR for this game: when it starts, Hybrid Launcher turns Windows HDR on (only if it is off), and turns it off again when the game closes, even if it crashes or is ended from Task Manager."),
            },
            ["args"] = s.LaunchArgs,
            ["argsShown"] = s.LaunchArgsInBar && !offline,
            ["argsOk"] = GameLauncher.SupportsArgs(g),
            ["fav"] = AppState.IsPinned(g.Id),
            ["cloud"] = offline ? null : GameCloud.Json(g),
            ["folder"] = offline ? null : new JsonObject
            {
                ["size"] = s.SizeBytes is { } b ? DiskUsage.Format(b) : L.T("Measuring…"),
                ["tip"] = L.T("Open the folder where mods go") + "\n" + L.F("Install folder: {0}", g.InstallDir),
                ["saves"] = x.SaveDir is null ? null : new JsonObject { ["size"] = x.SaveSize.Length > 0 ? x.SaveSize : L.T("Measuring…"), ["tip"] = L.T("Open the game's saves folder (from PCGamingWiki)") + "\n" + x.SaveDir },
                ["config"] = x.ConfigDir is null ? null : new JsonObject { ["size"] = x.ConfigSize.Length > 0 ? x.ConfigSize : L.T("Measuring…"), ["tip"] = L.T("Open the game's configuration folder (from PCGamingWiki)") + "\n" + x.ConfigDir },
            },
            ["ach"] = x.Ach is { } set ? new JsonObject
            {
                ["unlocked"] = set.UnlockedCount,
                ["total"] = set.Total,
                ["platinum"] = set.UnlockedCount == set.Total,
                ["summary"] = L.F("{0} of {1} unlocked ({2:P0})", set.UnlockedCount, set.Total, (double)set.UnlockedCount / set.Total),
            } : null,
            ["postGame"] = offline ? null : BuildPostGameSummary(g, x.Ach),
            ["links"] = links,
            ["tech"] = new JsonArray(x.Tech.Select(t => (JsonNode)t.DeepClone()).ToArray()),
            // What the user hid of the banner and the launch bar (Properties → Page), and the icons (Appearance → Icons).
            ["parts"] = new JsonObject
            {
                ["tags"] = Part(PageParts.Tags),
                ["playStats"] = Part(PageParts.PlayStats),
                ["hdr"] = Part(PageParts.Hdr),
                ["cloud"] = !offline && Part(PageParts.Cloud),
                ["gameFolder"] = Part(PageParts.GameFolder),
                ["saveFolder"] = Part(PageParts.SaveFolder),
                ["configFolder"] = Part(PageParts.ConfigFolder),
                ["ach"] = Part(PageParts.Achievements),
                ["modsPath"] = Part(PageParts.ModsPath) || x.ExeAlert,
                ["barIcons"] = Icons.Show(IconSpots.LaunchBar),
                ["bannerIcons"] = bannerIcons,
            },
            ["allLinks"] = allLinks,
            ["linksPartShown"] = linksPartShown,
            ["badges"] = badges,
            ["badgesHidden"] = AppState.Settings.HiddenPageParts.Contains(PageParts.InstalledMods),
            ["linksHidden"] = links.Count == 0,
            ["modProblems"] = x.ModProblems,
            ["tabs"] = tabs,
            ["tab"] = open,
        };
    }

    // ---------- tab content ----------

    static Task<JsonNode?> Section(string section)
    {
        var x = _x;
        if (Game() is not { } g) return Task.FromResult<JsonNode?>(null);
        lock (x.Sections)
        {
            if (!x.Sections.TryGetValue(section, out var task))
            {
                var ct = x.Cts.Token;
                x.Sections[section] = task = Task.Run(async () =>
                {
                    try { return await ReadSectionAsync(g, x, section, ct); }
                    catch (OperationCanceledException) { return null; }
                    catch (Exception ex) { Log.Warn($"Web game section {section}: {ex.Message}"); return null; }
                });
            }
            return task;
        }
    }

    static async Task<string?> AppIdAsync(Game g, Extra x, CancellationToken ct)
    {
        if (x.SteamAppId is { } id) return id;
        var art = x.Art ?? await GameInfo.GetAsync(g, ct);
        return art.SteamAppId ?? g.SteamAppId;
    }

    static string Plain(RichLine line) => string.Concat(line.Runs.Select(r => r.Text));

    internal static JsonArray Lines(IEnumerable<RichLine> lines, int max = 400)
    {
        var arr = new JsonArray();
        foreach (var l in lines.Take(max))
        {
            var runs = new JsonArray();
            foreach (var r in l.Runs)
                runs.Add((JsonNode)new JsonObject { ["t"] = r.Text, ["b"] = r.Bold, ["i"] = r.Italic, ["c"] = r.Code, ["l"] = r.Link });
            arr.Add((JsonNode)new JsonObject { ["runs"] = runs, ["level"] = l.Level, ["heading"] = l.Heading, ["image"] = l.Image, ["video"] = l.Video, ["videoAlt"] = l.VideoAlt });
        }
        return arr;
    }

    static JsonArray ReviewCardsJson(IEnumerable<SteamReview> list)
    {
        var arr = new JsonArray();
        foreach (var r in list)
            arr.Add((JsonNode)new JsonObject
            {
                ["author"] = r.Author,
                ["up"] = r.Recommended,
                ["hours"] = r.Hours,
                ["posted"] = r.Posted,
                ["text"] = r.Text,
                ["helpful"] = r.Helpful,
                ["url"] = r.Url,
                ["avatar"] = WebFiles.Img(r.Avatar, "media"),
                ["votesUp"] = r.VotesUp,
                ["earlyAccess"] = r.EarlyAccess,
            });
        return arr;
    }

    static string? ControllerText(StoreDetails s) =>
        s.XboxFull ? (s.DualSense ? L.T("Full, with DualSense") : L.T("Full"))
        : s.XboxPartial ? L.T("Partial")
        : s.DualSense || s.DualShock ? L.T("PlayStation pads") : null;

    static JsonArray Requirements(IEnumerable<Requirement> list)
    {
        var arr = new JsonArray();
        foreach (var r in list) arr.Add((JsonNode)new JsonObject { ["name"] = r.Name, ["value"] = r.Value });
        return arr;
    }

    static string StateText(string state) => state switch
    {
        "true" => L.T("Yes"), "false" => L.T("No"), "limited" => L.T("Limited"), "hackable" => L.T("Hackable"),
        "always on" => L.T("Always on"), "n/a" => L.T("Not applicable"), "unknown" or "" => L.T("Unknown"), _ => state,
    };

    static async Task<JsonNode?> ReadSectionAsync(Game g, Extra x, string section, CancellationToken ct)
    {
        var appId = await AppIdAsync(g, x, ct);
        if (section.StartsWith("post:", StringComparison.Ordinal))
        {
            // A post read in the app (DashboardView.ShowPost): its date, the build and whether this PC has it, and the text as blocks.
            if (appId is null) return null;
            var gid = section[5..];
            var all = await GameEvents.ForAppAsync(appId, ct);
            if (all.Count == 0) all = [.. (await GameNews.ForAppAsync(appId, g.Id, 30, ct)).Where(n => n.Official).Select(DashboardCards.FromNews)];
            // The Spotlight is the featured post with the notes posted beside it merged in (their text, outline and points): read it as that.
            var spot = GameEvents.Spotlight(all);
            if ((spot is not null && spot.Gid == gid ? spot : all.FirstOrDefault(e => e.Gid == gid)) is not { } post) return null;
            var installed = GameEvents.InstalledBuild(g);
            var blocks = post.Blocks();
            var arr = new JsonArray();
            foreach (var bl in blocks.Take(600))
                arr.Add((JsonNode)new JsonObject { ["k"] = bl.Kind.ToString(), ["t"] = bl.Text, ["l"] = bl.Level });
            int items = blocks.Count(bl => bl.Kind == NoteBlockKind.Item);
            int words = blocks.Where(bl => bl.Kind is NoteBlockKind.Item or NoteBlockKind.Paragraph or NoteBlockKind.Heading).Sum(bl => bl.Text.Count(c => c == ' ') + 1);
            var heads = new JsonArray();
            foreach (var h in blocks.Where(bl => bl.Kind == NoteBlockKind.Heading).Select(bl => bl.Text).Distinct().Take(16)) heads.Add((JsonNode)JsonValue.Create(h)!);
            var local = post.Date.ToLocalTime();
            string yourCopy = "", yourTone = "";
            if (installed is { } ins && post.BuildId is null && post.IsUpdate && ins.Updated is { } upd)
            {
                bool after = upd >= post.Date;
                yourCopy = after ? L.T("Your copy was updated after this post") : L.T("Your copy was last updated before this post");
                yourTone = after ? "good" : "partial";
            }
            return new JsonObject
            {
                ["gid"] = post.Gid, ["title"] = post.Title, ["summary"] = post.Summary, ["excerpt"] = post.Excerpt, ["url"] = post.Url, ["buildUrl"] = post.BuildUrl,
                ["kind"] = post.Kind.ToString(), ["kindName"] = DashboardCards.KindName(post.Kind), ["update"] = post.IsUpdate,
                ["when"] = local.ToString(local.Year == DateTime.Now.Year ? "d MMMM, HH:mm" : "d MMMM yyyy, HH:mm"),
                ["image"] = WebFiles.Img(post.Image ?? GameNews.SteamHeader(appId), "media"),
                ["build"] = post.BuildId, ["mine"] = post.BuildId is not null && installed?.BuildId == post.BuildId,
                ["changes"] = post.IsUpdate ? items : 0, ["minRead"] = words >= 300 ? Math.Max(1, (int)Math.Round(words / 220.0)) : 0,
                ["feed"] = new JsonArray([.. all.Select(e => (JsonNode)new JsonObject { ["gid"] = e.Gid, ["title"] = e.Title })]), ["yourCopy"] = yourCopy, ["yourTone"] = yourTone, ["headings"] = heads, ["blocks"] = arr,
                ["empty"] = post.Excerpt.Length > 0 ? post.Excerpt : L.T("This post has no text Hybrid Launcher can show. Open it on Steam."),
            };
        }
        switch (section)
        {
            case "about":
            {
                if (appId is null) return new JsonObject { ["short"] = x.Art?.Description ?? "", ["lines"] = new JsonArray() };
                var store = await StoreDetails.GetAsync(appId, ct);
                var deck = await DeckCompat.GetAsync(appId, ct);
                var gs = AppState.Settings.For(g.Id);
                return new JsonObject
                {
                    ["short"] = store?.ShortDescription ?? x.Art?.Description ?? "",
                    ["lines"] = store is null ? new JsonArray() : Lines(store.About),
                    ["developers"] = string.Join(", ", store?.Developers ?? []),
                    ["publishers"] = string.Join(", ", store?.Publishers ?? []),
                    ["genres"] = string.Join(", ", store?.Genres ?? []),
                    ["release"] = store?.ReleaseDate,
                    ["metacritic"] = store?.Metacritic,
                    ["website"] = store?.Website,
                    ["storeUrl"] = store?.StoreUrl,
                    // Details card (rc.9): Steam Deck, controller, the store's features, size and folder, and Will it run.
                    ["deck"] = RunInfo.Deck(deck),
                    ["deckLabel"] = RunInfo.DeckLabel(deck),
                    ["controller"] = store is null ? null : ControllerText(store),
                    ["features"] = new JsonArray([.. (store?.CategoryNames ?? []).Take(14).Select(c => (JsonNode)JsonValue.Create(c)!)]),
                    ["languages"] = store?.Languages.Count ?? 0,
                    ["size"] = gs.SizeBytes is { } sb ? DiskUsage.Format(sb) : null,
                    ["folder"] = g.NotInstalled ? null : g.InstallDir,
                    ["appId"] = appId,
                    ["runCheck"] = RunInfo.Card(store, !g.NotInstalled, g.NotInstalled ? Core.Accounts.Downloads.InstallRootFor(g.Store) : g.InstallDir),
                };
            }
            case "media":
            {
                if (appId is null) return new JsonObject { ["shots"] = new JsonArray(), ["movies"] = new JsonArray() };
                var store = await StoreDetails.GetAsync(appId, ct);
                var shots = new JsonArray();
                foreach (var sc in (store?.Screenshots ?? []).Take(24)) shots.Add((JsonNode)new JsonObject { ["thumb"] = WebFiles.Img(sc.Thumbnail, "media"), ["full"] = WebFiles.Img(sc.Full, "media") });
                var movies = new JsonArray();
                foreach (var m in (store?.Movies ?? []).Take(10))
                    movies.Add((JsonNode)new JsonObject
                    {
                        ["name"] = m.Name,
                        ["thumb"] = WebFiles.Img(m.Thumbnail, "media"),
                        ["hls"] = m.Hls,
                        ["dash"] = m.Dash,
                        ["mp4"] = m.Mp4Max,
                        ["mp4_480"] = m.Mp4_480,
                        ["webm"] = m.WebmMax,
                        ["webm_480"] = m.Webm_480,
                        ["url"] = $"https://store.steampowered.com/app/{appId}",
                    });
                return new JsonObject { ["shots"] = shots, ["movies"] = movies };
            }
            case "requirements":
            {
                if (appId is null) return new JsonObject { ["min"] = new JsonArray(), ["rec"] = new JsonArray() };
                var store = await StoreDetails.GetAsync(appId, ct);
                return new JsonObject { ["min"] = Requirements(store?.Minimum ?? []), ["rec"] = Requirements(store?.Recommended ?? []) };
            }
            case "news":
            {
                var arr = new JsonArray();
                if (appId is not null)
                    foreach (var n in await GameNews.ForAppAsync(appId, g.Id, 12, ct))
                        arr.Add((JsonNode)new JsonObject
                        {
                            ["title"] = n.Title, ["url"] = n.Url, ["date"] = n.Date.ToLocalTime().ToString("d MMM yyyy"), ["excerpt"] = n.Excerpt,
                            ["image"] = WebFiles.Img(n.Image, "media"), ["official"] = n.Official, ["patch"] = n.PatchNotes, ["source"] = n.Source,
                        });
                return new JsonObject { ["items"] = arr, ["history"] = appId is null ? null : GameNews.SteamDbPatches(appId) };
            }
            case "reviews":
            {
                if (appId is null) return null;
                var set = await SteamReviews.GetAsync(appId, ct);
                if (set is null) return null;
                var months = new JsonArray();
                foreach (var m in set.Months)
                    months.Add((JsonNode)new JsonObject { ["label"] = m.Label, ["up"] = m.Up, ["down"] = m.Down, ["share"] = Math.Round(m.Share, 3) });
                return new JsonObject
                {
                    ["label"] = L.T(set.Summary), ["recentLabel"] = L.T(set.RecentSummary), ["up"] = set.Up, ["down"] = set.Down,
                    ["recentUp"] = set.RecentUp, ["recentDown"] = set.RecentDown,
                    ["share"] = Math.Round(set.Share, 3), ["url"] = set.StorePage,
                    ["top"] = ReviewCardsJson(set.Top.Take(12)), ["recent"] = ReviewCardsJson(set.Recent.Take(12)),
                    ["months"] = months,
                };
            }
            case "events":
            {
                // DashboardCards.LoadNewsAsync: Steam's event feed (kinds, summaries, builds, outlines), else the plain news.
                if (appId is null) return new JsonObject { ["items"] = new JsonArray(), ["updates"] = new JsonArray() };
                var events = await GameEvents.ForAppAsync(appId, ct);
                if (events.Count == 0) events = [.. (await GameNews.ForAppAsync(appId, g.Id, 30, ct)).Where(n => n.Official).Select(DashboardCards.FromNews)];
                var spot = GameEvents.Spotlight(events);
                var installed = GameEvents.InstalledBuild(g);
                JsonObject Ev(GameEvent e)
                {
                    var outline = new JsonArray();
                    foreach (var o in e.Outline.Take(6)) outline.Add((JsonNode)new JsonObject { ["heading"] = o.Heading, ["first"] = o.First });
                    var points = new JsonArray();
                    foreach (var pt in e.Points.Take(4)) points.Add((JsonNode)JsonValue.Create(pt)!);
                    return new JsonObject
                    {
                        ["gid"] = e.Gid, ["title"] = e.Title, ["url"] = e.Url, ["kind"] = e.Kind.ToString(), ["kindName"] = DashboardCards.KindName(e.Kind),
                        ["update"] = e.IsUpdate, ["day"] = DashboardCards.DayName(e.Date.ToLocalTime()), ["summary"] = e.Summary.Length > 0 ? e.Summary : e.Excerpt,
                        ["image"] = WebFiles.Img(e.Image ?? GameNews.SteamHeader(appId), "media"), ["build"] = e.BuildId, ["buildUrl"] = e.BuildUrl, ["version"] = e.Version,
                        ["outline"] = outline, ["points"] = points,
                    };
                }
                var items = new JsonArray();
                foreach (var e in events.Take(40)) items.Add((JsonNode)Ev(e));
                var updates = new JsonArray();
                foreach (var u in events.Where(e => e.IsUpdate).Take(160))
                {
                    var local = u.Date.ToLocalTime();
                    updates.Add((JsonNode)new JsonObject
                    {
                        ["gid"] = u.Gid,
                        ["title"] = u.Title,
                        ["url"] = u.Url,
                        ["summary"] = u.Summary,
                        ["major"] = u.Kind == GameEventKind.MajorUpdate,
                        ["year"] = local.Year,
                        ["month"] = local.Month,
                        ["monthName"] = local.ToString("MMMM"),
                        ["histDate"] = local.ToString("d MMMM yyyy"),
                        ["histDay"] = local.ToString("ddd"),
                        ["histTime"] = local.ToString("HH:mm"),
                        ["build"] = u.BuildId,
                        ["buildUrl"] = u.BuildUrl,
                        ["mine"] = u.BuildId is { Length: > 0 } && installed?.BuildId == u.BuildId,
                    });
                }
                var installedObj = installed is { } mine ? new JsonObject
                {
                    ["buildId"] = mine.BuildId,
                    ["text"] = mine.Updated is { } at
                        ? L.F("Installed: build {0}, updated by Steam {1}", mine.BuildId, at.ToLocalTime().ToString("d MMMM yyyy, HH:mm"))
                        : L.F("Installed: build {0}", mine.BuildId),
                    ["url"] = $"https://steamdb.info/patchnotes/{mine.BuildId}/",
                } : null;
                return new JsonObject
                {
                    ["items"] = items,
                    ["spotlight"] = spot is null ? null : Ev(spot),
                    ["updates"] = updates,
                    ["installed"] = installedObj,
                    ["history"] = GameNews.SteamDbPatches(appId),
                };
            }
            case "controllers":
            {
                // GameInfoViews.FillControllersAsync: Steam's flags first, PCGamingWiki for the rest.
                var store = appId is null ? null : await StoreDetails.GetAsync(appId, ct);
                PcgwInfo? wiki = null;
                try { wiki = await Pcgw.GetAsync(g, appId, ct); } catch (Exception ex) { Log.Warn($"Web controllers: {ex.Message}"); }
                PcgwFeature? Input(string label) => wiki?.Input.FirstOrDefault(f => f.Label == label);
                Tones.Tone T(bool? yes) => yes switch { true => Tones.Tone.Good, false => Tones.Tone.Bad, _ => Tones.Tone.Unknown };
                string Y(bool? yes) => yes switch { true => L.T("Yes"), false => L.T("No"), _ => L.T("Unknown") };
                var rows = new JsonArray();
                var (xbox, xboxTone) = store is { XboxFull: true } ? (L.T("Full"), Tones.Tone.Good)
                    : store is { XboxPartial: true } ? (L.T("Partial"), Tones.Tone.Partial)
                    : Input("Xbox controllers") is { } xi ? Ui.State(xi)
                    : store is null ? (L.T("Unknown"), Tones.Tone.Unknown) : (L.T("No"), Tones.Tone.Bad);
                rows.Add((JsonNode)ToneRow(L.T("Xbox controllers"), xbox, xboxTone, logo: "xbox"));
                var models = wiki?.PlayStationModels.Select(m => m.Trim().ToUpperInvariant()).ToHashSet() ?? [];
                bool? ps = Input("PlayStation controllers") is { } pi ? pi.Yes ? true : pi.No ? false : null : null;
                bool? ds4 = store?.DualShock == true || models.Contains("DS4") ? true : store is not null || ps == false ? false : null;
                bool? ds5 = store?.DualSense == true || models.Contains("DS") || models.Contains("DS5") ? true : store is not null || ps == false ? false : null;
                rows.Add((JsonNode)ToneRow("DualShock 4", Y(ds4), T(ds4), logo: "ps"));
                rows.Add((JsonNode)ToneRow("DualSense", ds5 == true && store?.DualSenseBluetooth == true ? L.T("Yes, also Bluetooth") : Y(ds5), T(ds5), logo: "ps"));
                if (models.Contains("DSE")) rows.Add((JsonNode)ToneRow("DualSense Edge", L.T("Yes"), Tones.Tone.Good, logo: "ps"));
                var featureRows = new JsonArray();
                foreach (var (f, label) in new[] { (wiki?.AdaptiveTriggers, "Adaptive triggers"), (wiki?.Haptics, "Haptic feedback") })
                {
                    var (text, tone) = Ui.State(f);
                    featureRows.Add((JsonNode)ToneRow(L.T(label), text, tone, f?.Notes));
                }
                if (Input("PlayStation button prompts") is { } prompts)
                {
                    var (text, tone) = Ui.State(prompts);
                    featureRows.Add((JsonNode)ToneRow(L.T("PlayStation button prompts"), text, tone, prompts.Notes));
                }
                return new JsonObject
                {
                    ["rows"] = rows, ["features"] = featureRows, ["steamInput"] = appId is null ? null : GameLauncher.HasProtocol("steam") ? $"steam://currentcontrollerconfig/{appId}/" : $"https://store.steampowered.com/app/{appId}",
                    ["noWiki"] = wiki is null ? L.T("PCGamingWiki has no page for this game: DualSense features are unknown.") : null,
                };
            }
            case "hltb":
            {
                var t = await HowLongToBeat.GetAsync(GameNames.PlainOrClean(GameNames.LookupName(g)), ct);
                if (t is null) return null;
                var foot = new List<string>();
                if (t.Submissions > 0) foot.Add(L.N(t.Submissions, "From {0} player's times", "From {0} players' times"));
                if (!GameNames.SameGame(g.Name, t.Name)) foot.Add(L.F("As \"{0}\" on HowLongToBeat", t.Name));
                return new JsonObject
                {
                    ["main"] = t.Main, ["extra"] = t.MainExtra, ["complete"] = t.Completionist, ["all"] = t.AllStyles,
                    ["submissions"] = t.Submissions, ["url"] = t.Url, ["foot"] = foot.Count > 0 ? string.Join("  ·  ", foot) : null,
                };
            }
            case "scores":
            {
                var store = appId is not null ? await StoreDetails.GetAsync(appId, ct) : null;
                var mc = AppState.Settings.ShowMetacritic
                    ? await Metacritic.GetAsync(GameNames.PlainOrClean(GameNames.LookupName(g)), store?.MetacriticUrl, ct)
                    : null;
                var notes = new List<string>();
                if (mc is not null)
                {
                    if (mc.MetascorePlatform is { } platform) notes.Add(L.F("Metascore of the {0} version", platform));
                    if (mc.MustPlay) notes.Add(L.T("Must-play"));
                    if (!GameNames.SameGame(g.Name, mc.Title)) notes.Add(L.F("As \"{0}\" on Metacritic", mc.Title));
                }
                return new JsonObject
                {
                    ["metascore"] = mc?.Metascore ?? (AppState.Settings.ShowMetacritic ? store?.Metacritic : null),
                    ["criticVerdict"] = mc is { CriticVerdict.Length: > 0 } ? L.T(mc.CriticVerdict) : L.T("Critics"),
                    ["criticReviews"] = mc is { CriticReviews: > 0 } ? L.N(mc.CriticReviews, "{0} critic review", "{0} critic reviews") : "Metacritic",
                    ["userScore"] = mc?.UserScore is { } u ? Math.Round(u, 1) : null,
                    ["userRatings"] = mc is { UserRatings: > 0 } ? L.N(mc.UserRatings, "{0} rating", "{0} ratings") : null,
                    ["url"] = mc?.Url ?? $"https://www.metacritic.com/search/{Uri.EscapeDataString(GameNames.PlainOrClean(GameNames.LookupName(g)))}/",
                    ["notes"] = notes.Count > 0 ? string.Join("  ·  ", notes) : null,
                };
            }
            case "links":
            {
                var name = GameNames.PlainOrClean(GameNames.LookupName(g));
                var q = Uri.EscapeDataString(name);
                var groups = new JsonArray();
                JsonObject Item(string title, string desc, string url) => new() { ["title"] = title, ["desc"] = desc, ["url"] = url, ["host"] = Uri.TryCreate(url, UriKind.Absolute, out var u) ? u.Host.Replace("www.", "") : url };
                void Group(string title, string sub, params JsonObject[] items)
                {
                    var arr = new JsonArray();
                    foreach (var i in items) arr.Add((JsonNode)i);
                    groups.Add((JsonNode)new JsonObject { ["title"] = title, ["sub"] = sub, ["items"] = arr });
                }
                var store = new List<JsonObject>();
                if (g.Store != GameStore.Steam && StoreLinks.For(g, appId) is { } own && own.Uri.StartsWith("http", StringComparison.OrdinalIgnoreCase)
                    && !own.Uri.StartsWith("https://store.steampowered.com/app/", StringComparison.OrdinalIgnoreCase))
                    store.Add(Item(StoreLogos.Label(g.Store), L.T(own.What), own.Uri));
                if (appId is not null)
                {
                    store.Add(Item(L.T("Steam store page"), L.T("Price, reviews, DLC and updates"), $"https://store.steampowered.com/app/{appId}"));
                    store.Add(Item(L.T("Steam community hub"), L.T("Screenshots, artwork, videos and news"), $"https://steamcommunity.com/app/{appId}"));
                    store.Add(Item(L.T("Steam discussions"), L.T("The game's forums: bugs, fixes, questions"), $"https://steamcommunity.com/app/{appId}/discussions/"));
                    store.Add(Item(L.T("Steam guides"), L.T("Walkthroughs, achievement and settings guides"), $"https://steamcommunity.com/app/{appId}/guides/"));
                    store.Add(Item("SteamDB", L.T("Depots, patch history, player counts and prices"), $"https://steamdb.info/app/{appId}/"));
                    var details = await StoreDetails.GetAsync(appId, ct);
                    if (details?.Website is { Length: > 0 } site && Uri.TryCreate(site, UriKind.Absolute, out _))
                        store.Add(Item(L.T("Official website"), L.T("The publisher's page for the game"), site));
                }
                if (store.Count > 0) Group(L.T("Store and community"), L.T("The game's pages on its store and on Steam"), [.. store]);
                string nexus = "https://www.nexusmods.com/", wiki = CompatWiki.ListUrl;
                try { nexus = await NexusMods.PageForAsync(name, ct) ?? nexus; } catch { }
                try { wiki = await CompatWiki.PageForAsync(name, ct) ?? wiki; } catch { }
                Group(L.T("Mods and fixes"), L.T("Mods, community fixes and setup notes"),
                    Item("Nexus Mods", L.T("Mods for this game"), nexus),
                    Item("PCGamingWiki", L.T("Fixes, settings, file locations"), GameInfo.PcGamingWikiUrl(g, appId)),
                    Item(L.T("OptiScaler wiki"), L.T("Tested OptiScaler setup for this game"), wiki),
                    Item("ModDB", L.T("Mods, patches and add-ons"), $"https://www.moddb.com/games?filter=t&kw={q}"));
                var info = new List<JsonObject>
                {
                    Item("HowLongToBeat", L.T("How long the story and 100% take"), $"https://howlongtobeat.com/?q={q}"),
                    Item("Metacritic", L.T("Critic and user scores"), $"https://www.metacritic.com/search/{q}/"),
                    Item(L.T("YouTube: PC performance"), L.T("Benchmarks and best settings videos"), $"https://www.youtube.com/results?search_query={Uri.EscapeDataString(name + " PC performance")}"),
                    Item("Reddit", L.T("Discussions, tips and news"), $"https://www.reddit.com/search/?q={q}"),
                };
                if (appId is not null) info.Add(Item("ProtonDB", L.T("How it runs on Linux and Steam Deck"), $"https://www.protondb.com/app/{appId}"));
                Group(L.T("Reviews, guides and performance"), L.T("What others say and how it runs"), [.. info]);
                Group("OptiScaler", L.T("The project behind the mod Hybrid Launcher installs"),
                    Item(L.T("OptiScaler on GitHub"), L.T("Releases, source and issues"), "https://github.com/optiscaler/OptiScaler"),
                    Item(L.T("OptiScaler releases"), L.T("Every stable and nightly build"), "https://github.com/optiscaler/OptiScaler/releases"),
                    Item(L.T("Compatibility List"), L.T("Every game tested with OptiScaler"), CompatWiki.ListUrl));
                return new JsonObject { ["groups"] = groups };
            }
            case "pcgw":
            {
                var info = await Pcgw.GetAsync(g, appId, ct);
                if (info is null) return null;
                static (string Glyph, string Tint) PcgwSectionLook(string title) => title.Trim().ToLowerInvariant() switch
                {
                    "game info" or "introduction" => ("E946", "#8B94A8"),
                    "availability" => ("E719", "#22B8B0"),
                    "monetization" or "microtransactions" => ("E8C7", "#F2B82E"),
                    "dlc and expansion packs" or "dlc" => ("E7B8", "#F2B82E"),
                    "essential improvements" => ("E73E", "#3FC26A"),
                    "game data" => ("E8B7", "#5FA8FF"),
                    "video" => ("E7F4", "#F07F2A"),
                    "input" => ("E7FC", "#3FC26A"),
                    "audio" => ("E767", "#B9A3FF"),
                    "network" => ("E774", "#4FC3F7"),
                    "vr support" => ("E7F4", "#E05CB8"),
                    "issues unresolved" => ("E7BA", "#E5484D"),
                    "issues fixed" => ("E90F", "#3FC26A"),
                    "other information" or "api" or "middleware" => ("E946", "#5FA8FF"),
                    "system requirements" => ("E950", "#F07F2A"),
                    _ => ("E8F2", "#8B94A8"),
                };
                static string StateTone(string s) => s.Trim().ToLowerInvariant() switch
                {
                    "true" or "always on" or "complete" => "good",
                    "limited" or "hackable" or "partial" => "partial",
                    "false" or "deprecated" => "bad",
                    _ => "unknown",
                };
                JsonArray Features(IEnumerable<PcgwFeature> list)
                {
                    var arr = new JsonArray();
                    foreach (var f in list)
                        arr.Add((JsonNode)new JsonObject { ["label"] = f.Label, ["state"] = StateText(f.State), ["notes"] = f.Notes, ["tone"] = f.Yes ? "good" : f.Partial ? "partial" : f.No ? "bad" : "unknown" });
                    return arr;
                }
                JsonArray Topics(IEnumerable<PcgwTopic> list)
                {
                    var arr = new JsonArray();
                    foreach (var t in list.Take(40)) arr.Add((JsonNode)new JsonObject { ["title"] = t.Title, ["lines"] = Lines(t.Body, 60) });
                    return arr;
                }
                var chips = new JsonArray();
                foreach (var tag in Pcgw.UpscalerTags(string.Join(", ", info.UpscalingTech), info.Apis))
                    chips.Add((JsonNode)new JsonObject { ["text"] = tag, ["fg"] = false });
                foreach (var tag in Pcgw.FrameGenTags(info.FrameGenTech))
                    chips.Add((JsonNode)new JsonObject { ["text"] = tag, ["fg"] = true });
                foreach (var api in info.Apis.Take(4))
                    chips.Add((JsonNode)new JsonObject { ["text"] = api, ["fg"] = false, ["api"] = true });

                var pageArr = new JsonArray();
                int secNum = 0;
                foreach (var sec in info.Page)
                {
                    bool isIntro = string.Equals(sec.Title, "Introduction", StringComparison.OrdinalIgnoreCase);
                    string num = isIntro ? "" : (++secNum).ToString();
                    string secId = "pcgw-sec-" + (isIntro ? "intro" : num);
                    var (glyph, tint) = PcgwSectionLook(sec.Title);
                    var subs = new JsonArray();
                    var blocks = new JsonArray();
                    int subNum = 0;
                    foreach (var b in sec.Blocks)
                    {
                        var bo = new JsonObject
                        {
                            ["kind"] = b.Kind.ToString().ToLowerInvariant(),
                            ["title"] = b.Title,
                        };
                        if (b.Kind == PcgwBlockKind.Heading && !string.IsNullOrWhiteSpace(b.Title))
                        {
                            string sNum = num.Length > 0 ? $"{num}.{++subNum}" : (++subNum).ToString();
                            string subId = $"{secId}-sub-{subNum}";
                            bo["id"] = subId;
                            bo["number"] = sNum;
                            subs.Add((JsonNode)new JsonObject { ["id"] = subId, ["number"] = sNum, ["title"] = b.Title });
                        }
                        if (b.Lines.Count > 0) bo["lines"] = Lines(b.Lines, 80);
                        if (b.Fields.Count > 0)
                        {
                            var fa = new JsonArray();
                            foreach (var f in b.Fields)
                            {
                                fa.Add((JsonNode)new JsonObject
                                {
                                    ["label"] = f.Label,
                                    ["state"] = f.HasState ? StateText(f.State) : "",
                                    ["tone"] = f.HasState ? StateTone(f.State) : "",
                                    ["value"] = f.Value,
                                    ["notes"] = f.Notes,
                                    ["valueLines"] = f.ValueLines.Count > 0 ? Lines(f.ValueLines, 12) : null,
                                    ["noteLines"] = f.NoteLines.Count > 0 ? Lines(f.NoteLines, 24) : null,
                                });
                            }
                            bo["fields"] = fa;
                        }
                        if (b.Columns.Count > 0 || b.Rows.Count > 0)
                        {
                            var cols = new JsonArray();
                            foreach (var c in b.Columns) cols.Add((JsonNode)c);
                            var rows = new JsonArray();
                            for (int ri = 0; ri < b.Rows.Count; ri++)
                            {
                                var rArr = new JsonArray();
                                var richRow = ri < b.RichRows.Count ? b.RichRows[ri] : null;
                                for (int ci = 0; ci < b.Rows[ri].Count; ci++)
                                {
                                    var cellObj = new JsonObject { ["text"] = b.Rows[ri][ci] };
                                    if (richRow is not null && ci < richRow.Count)
                                        cellObj["lines"] = Lines([richRow[ci]], 4);
                                    rArr.Add((JsonNode)cellObj);
                                }
                                rows.Add((JsonNode)rArr);
                            }
                            bo["columns"] = cols;
                            bo["rows"] = rows;
                        }
                        blocks.Add((JsonNode)bo);
                    }
                    if (blocks.Count == 0) continue;
                    pageArr.Add((JsonNode)new JsonObject
                    {
                        ["id"] = secId,
                        ["number"] = num,
                        ["title"] = sec.Title,
                        ["glyph"] = glyph,
                        ["tint"] = tint,
                        ["subs"] = subs,
                        ["blocks"] = blocks,
                    });
                }

                JsonObject? boxObj = null;
                if (info.Infobox is { IsEmpty: false } bx)
                {
                    var rels = new JsonArray();
                    foreach (var (pl, dt) in bx.Releases) rels.Add((JsonNode)new JsonObject { ["platform"] = pl, ["date"] = dt });
                    var sc = new JsonArray();
                    foreach (var s in bx.Scores) sc.Add((JsonNode)new JsonObject { ["site"] = s.Site, ["score"] = s.Score, ["url"] = s.Url });
                    var tax = new JsonArray();
                    foreach (var (lbl, val) in bx.Taxonomy) tax.Add((JsonNode)new JsonObject { ["label"] = L.T(lbl), ["value"] = val });
                    var lnk = new JsonArray();
                    foreach (var l in bx.Links) lnk.Add((JsonNode)new JsonObject { ["site"] = l.Site == "Official site" ? L.T("Official site") : l.Site, ["url"] = l.Url });
                    boxObj = new JsonObject
                    {
                        ["developers"] = string.Join(", ", bx.Developers),
                        ["publishers"] = string.Join(", ", bx.Publishers),
                        ["engines"] = string.Join(", ", bx.Engines),
                        ["releases"] = rels,
                        ["scores"] = sc,
                        ["taxonomy"] = tax,
                        ["links"] = lnk,
                    };
                }

                var features = new List<PcgwFeature>();
                if (info.Upscaling is { } up) features.Add(up);
                if (info.FrameGen is { } fg) features.Add(fg);
                var paths = new JsonArray();
                foreach (var p in info.ConfigPaths.Take(8)) paths.Add((JsonNode)new JsonObject { ["kind"] = "config", ["platform"] = p.Platform, ["path"] = p.Path });
                foreach (var p in info.SavePaths.Take(8)) paths.Add((JsonNode)new JsonObject { ["kind"] = "saves", ["platform"] = p.Platform, ["path"] = p.Path });
                return new JsonObject
                {
                    ["title"] = info.Title, ["url"] = info.Url,
                    ["apis"] = string.Join(", ", info.Apis),
                    ["upscaling"] = string.Join(", ", info.UpscalingTech),
                    ["frameGen"] = string.Join(", ", info.FrameGenTech),
                    ["chips"] = chips,
                    ["openIssues"] = info.IssuesUnresolved.Count,
                    ["essentialCount"] = info.Improvements.Count,
                    ["fixedCount"] = info.IssuesFixed.Count,
                    ["upscalingState"] = info.Upscaling is { } us ? new JsonObject { ["text"] = StateText(us.State), ["tone"] = us.Yes ? "good" : us.Partial ? "partial" : us.No ? "bad" : "unknown" } : null,
                    ["frameGenState"] = info.FrameGen is { } fs ? new JsonObject { ["text"] = StateText(fs.State), ["tone"] = fs.Yes ? "good" : fs.Partial ? "partial" : fs.No ? "bad" : "unknown" } : null,
                    ["page"] = pageArr,
                    ["infobox"] = boxObj,
                    ["features"] = Features(features), ["video"] = Features(info.Video), ["input"] = Features(info.Input),
                    ["improvements"] = Topics(info.Improvements), ["unresolved"] = Topics(info.IssuesUnresolved), ["fixed"] = Topics(info.IssuesFixed),
                    ["paths"] = paths,
                };
            }
            case "wikis":
            {
                var wikiName = GameNames.PlainOrClean(GameNames.LookupName(g));
                OptiWikiEntry? opti = null;
                PcgwInfo? pcgw = null;
                try { opti = await CompatWiki.GetEntryAsync(wikiName, ct); } catch (Exception ex) { Log.Warn($"Web wikis opti: {ex.Message}"); }
                try { pcgw = await Pcgw.GetAsync(g, appId, ct); } catch (Exception ex) { Log.Warn($"Web wikis pcgw: {ex.Message}"); }
                JsonObject? optiObj = null;
                if (opti is not null)
                {
                    var facts = new List<string>();
                    if (opti.Get("Last Tested Version") is { IsEmpty: false } v) facts.Add(L.F("Tested with {0}", v.Text));
                    if (opti.Get("Filename") is { IsEmpty: false } fn) facts.Add(fn.Text);
                    if (opti.Get("GPU") is { IsEmpty: false } gpu) facts.Add(gpu.Text);
                    var chips = new JsonArray();
                    if (opti.Get("Upscaler Inputs") is { IsEmpty: false } ui)
                        foreach (var s in ui.Text.Split(',')) { var tr = s.Trim(); if (tr.Length > 0) chips.Add((JsonNode)new JsonObject { ["text"] = tr, ["fg"] = false }); }
                    if (opti.Get("FG Inputs") is { IsEmpty: false } fg)
                    {
                        var tr = fg.Text.TrimStart('-', ' ');
                        if (tr.Length > 0) chips.Add((JsonNode)new JsonObject { ["text"] = "FG: " + tr, ["fg"] = true });
                    }
                    string? note = null, noteTone = null;
                    if (opti.Get("Known Issues") is { IsEmpty: false } issues) { note = issues.Lines.FirstOrDefault()?.Text ?? issues.Text; noteTone = "partial"; }
                    else if (opti.Get("Settings") is { IsEmpty: false } settings) { note = settings.Lines.FirstOrDefault()?.Text ?? settings.Text; noteTone = "accent"; }
                    optiObj = new JsonObject { ["facts"] = string.Join("  ·  ", facts), ["chips"] = chips, ["note"] = note, ["tone"] = noteTone };
                }
                JsonObject? pcgwObj = null;
                if (pcgw is not null)
                {
                    var chips = new JsonArray();
                    foreach (var t in Pcgw.UpscalerTags(string.Join(", ", pcgw.UpscalingTech), pcgw.Apis))
                        chips.Add((JsonNode)new JsonObject { ["text"] = t, ["fg"] = false });
                    foreach (var t in Pcgw.FrameGenTags(pcgw.FrameGenTech))
                        chips.Add((JsonNode)new JsonObject { ["text"] = t, ["fg"] = true });
                    var counts = new List<string>();
                    if (pcgw.Improvements.Count > 0) counts.Add(L.N(pcgw.Improvements.Count, "{0} essential improvement", "{0} essential improvements"));
                    counts.Add(pcgw.IssuesUnresolved.Count == 0 ? L.T("no open issues") : L.N(pcgw.IssuesUnresolved.Count, "{0} open issue", "{0} open issues"));
                    if (pcgw.IssuesFixed.Count > 0) counts.Add(L.F("{0} fixed", pcgw.IssuesFixed.Count));
                    string? note = null, noteTone = null;
                    if (pcgw.IssuesUnresolved.FirstOrDefault() is { } issue) { note = issue.Title; noteTone = "bad"; }
                    else if (pcgw.Improvements.FirstOrDefault() is { } fix) { note = fix.Title; noteTone = "good"; }
                    pcgwObj = new JsonObject { ["counts"] = string.Join("  ·  ", counts), ["chips"] = chips, ["note"] = note, ["tone"] = noteTone };
                }
                return new JsonObject { ["opti"] = optiObj, ["pcgw"] = pcgwObj };
            }
            case "languages":
            {
                PcgwInfo? wiki = null;
                try { wiki = await Pcgw.GetAsync(g, appId, ct); } catch (Exception ex) { Log.Warn($"Web languages: {ex.Message}"); }
                var store = wiki is { Languages.Count: > 0 } || appId is null ? null : await StoreDetails.GetAsync(appId, ct);
                var raw = wiki is { Languages.Count: > 0 }
                    ? wiki.Languages.Where(l => !l.Fan || l.Interface == "true").Select(l => (l.Name, l.Interface, l.Audio, l.Subtitles, Notes: (l.Notes + (l.Fan ? " " + L.T("(fan translation)") : "")).Trim())).ToList()
                    : store?.Languages.Select(l => (l.Name, Interface: "true", Audio: l.FullAudio ? "true" : "", Subtitles: "", Notes: "")).ToList() ?? [];
                if (raw.Count == 0) return null;
                var mine = L.SystemUICulture;
                bool IsMine(string name) =>
                    name.Equals(mine.EnglishName, StringComparison.OrdinalIgnoreCase) || name.Equals(mine.Parent.EnglishName, StringComparison.OrdinalIgnoreCase)
                    || (mine.Parent.EnglishName.Length > 2 && name.StartsWith(mine.Parent.EnglishName, StringComparison.OrdinalIgnoreCase));
                raw = [.. raw.OrderByDescending(r => IsMine(r.Name))];
                int audio = raw.Count(r => r.Audio == "true");
                var summary = L.N(raw.Count, "{0} language", "{0} languages")
                    + (audio > 0 ? "  ·  " + L.F("{0} with full audio", audio) : "")
                    + (wiki is { Languages.Count: > 0 } ? "  ·  PCGamingWiki" : "  ·  " + L.T("Steam store"));
                var rows = new JsonArray();
                foreach (var r in raw)
                    rows.Add((JsonNode)new JsonObject
                    {
                        ["name"] = L.T(r.Name), ["yours"] = IsMine(r.Name), ["ui"] = r.Interface, ["audio"] = r.Audio, ["subs"] = r.Subtitles, ["notes"] = r.Notes,
                    });
                return new JsonObject { ["summary"] = summary, ["rows"] = rows };
            }
            case "opti":
                return await Task.Run(() => OptiSummary(g));
        }
        return null;
    }

    /// <summary>What is in the game folder for the OptiScaler and Mods tabs (read-only; installing is the classic page's).</summary>
    static JsonNode? OptiSummary(Game g)
    {
        var s = AppState.Settings.For(g.Id);
        var target = GameScanner.TargetDir(g, s);
        var m = s.Install;
        var detected = target is null ? null : OptiDetector.Detect(target);
        bool installed = m is not null && detected is not null;
        bool replaced = installed && OptiDetector.ReplacedSince(m!);
        string state = installed ? "installed" : m is not null ? "missing" : detected is not null ? "found" : "none";
        string headline = installed ? "OptiScaler " + (replaced ? CustomBuilds.Brief(detected!.Version) : m!.DisplayVersion)
            : m is not null ? L.T("OptiScaler's DLL is missing")
            : detected is not null ? L.F("OptiScaler {0} found (not installed by Hybrid Launcher)", CustomBuilds.Brief(detected.Version))
            : L.T("OptiScaler is not installed");
        string detail = replaced ? L.T("The DLL in the folder is not the one Hybrid Launcher installed.")
            : m is not null && detected is null ? L.F("Hybrid Launcher installed {0}, but its DLL is gone from the folder.", m.DisplayVersion)
            : detected is not null && m is null ? L.F("{0}. Installing here replaces it; the old files are backed up.", detected.FileName)
            : target is null ? L.T("Pick the game exe first (the gear beside Play → Change game exe).") : L.F("It goes in {0}", target);
        var files = new JsonArray();
        if (installed)
        {
            files.Add((JsonNode)new JsonObject { ["label"] = "DLL", ["value"] = m!.DllName });
            files.Add((JsonNode)new JsonObject { ["label"] = L.T("Installed"), ["value"] = m.InstalledAt.ToString("d MMM yyyy, HH:mm") });
        }
        var plugins = new JsonArray();
        try
        {
            if (target is not null && Directory.Exists(Path.Combine(target, "plugins")))
                foreach (var f in Directory.EnumerateFiles(Path.Combine(target, "plugins"), "*.asi")) plugins.Add((JsonNode)Path.GetFileName(f));
        }
        catch { }
        return new JsonObject
        {
            ["state"] = state, ["headline"] = headline, ["detail"] = detail, ["files"] = files, ["plugins"] = plugins,
            ["ini"] = target is not null && File.Exists(Path.Combine(target, "OptiScaler.ini")),
        };
    }

    static JsonNode Achievements()
    {
        var arr = new JsonArray();
        if (_x.Ach is { } set)
        {
            var ordered = set.Items.Where(a => a.Unlocked).OrderByDescending(a => a.UnlockedAt ?? DateTime.MinValue)
                .Concat(set.Items.Where(a => !a.Unlocked).OrderBy(a => a.Hidden).ThenByDescending(a => a.GlobalPercent ?? -1));
            foreach (var a in ordered)
            {
                bool secret = a.Hidden && !a.Unlocked;
                arr.Add((JsonNode)new JsonObject
                {
                    ["key"] = a.Key,
                    ["name"] = secret ? L.T("Hidden achievement") : a.Name,
                    ["desc"] = secret ? L.T("Details show up once you unlock it.") : a.Description,
                    ["realName"] = a.Name,
                    ["realDesc"] = a.Description,
                    ["unlocked"] = a.Unlocked,
                    ["secret"] = secret,
                    ["icon"] = secret ? null : WebFiles.Img(a.Unlocked ? a.IconUrl : a.IconGrayUrl ?? a.IconUrl, "ach"),
                    ["realIcon"] = WebFiles.Img(a.Unlocked ? a.IconUrl : a.IconGrayUrl ?? a.IconUrl, "ach"),
                    ["at"] = a.UnlockedAt is { } t ? t.ToLocalTime().ToString("d MMM yyyy, HH:mm") : null,
                    ["when"] = a.UnlockedAt is { } w ? DashboardCards.DayName(w.ToLocalTime()) + "  ·  " + w.ToLocalTime().ToString("HH:mm") : null,
                    ["tier"] = DashboardCards.TierName(a.GlobalPercent),
                    ["percent"] = a.GlobalPercent is { } p ? Math.Round(p, 1) : null,
                    ["points"] = a.Points,
                    ["progress"] = !a.Unlocked && !secret && a.ProgressMax is > 0 and var max
                        ? new JsonObject { ["now"] = Math.Clamp(a.ProgressNow ?? 0, 0, max), ["max"] = max } : null,
                });
            }
        }
        return new JsonObject { ["items"] = arr };
    }

    static async Task<JsonNode?> AchExportAsync()
    {
        if (_x.Ach is not { } set || Game() is not { } game || App.Window is not { } w) return new JsonObject { ["ok"] = false };
        try
        {
            var path = await Pickers.PickSaveAsync(w, $"{game.Title} achievements", ("CSV", ".csv"), ("JSON", ".json"));
            if (path is null) return new JsonObject { ["ok"] = false };
            HybridLauncher.Core.Achievements.AchievementHistory.ExportSet(set, game.Title, path);
            Log.Info($"Achievements of {game.Name} exported to {path}");
            return new JsonObject { ["ok"] = true, ["path"] = path };
        }
        catch (Exception ex)
        {
            App.Window?.ShowError(L.T("Export failed"), ex.Message, ex);
            return new JsonObject { ["ok"] = false };
        }
    }

    static JsonNode Dash()
    {
        var order = new JsonArray();
        foreach (var c in DashboardCards.Ordered().Where(c => !DashboardCards.Hidden(c.Id)))
            order.Add((JsonNode)new JsonObject { ["id"] = c.Id, ["wide"] = c.Wide, ["name"] = c.Name, ["open"] = !AppState.Settings.CollapsedCards.Contains("dash." + c.Id) });
        return new JsonObject { ["cards"] = order };
    }

    /// <summary>The Activity card's timeline (DashboardCards.ActivityEntries): sessions and unlocks, newest first, by day.</summary>
    static JsonNode Activity()
    {
        var arr = new JsonArray();
        if (Game() is not { } g) return new JsonObject { ["items"] = arr };
        var list = new List<(DateTime At, string Kind, string Title, string? Detail, string? Picture)>();
        foreach (var s in SessionLog.For(g).Take(60))
            list.Add((s.Start, "session", L.F("Played {0}", Playtime.FormatTime((long)Math.Round(s.Minutes))), L.F("From {0:HH:mm} to {1:HH:mm}", s.Start, s.Start.AddMinutes(s.Minutes)), null));
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        if (_x.Ach is { } set)
            foreach (var a in set.Items.Where(a => a.Unlocked && a.UnlockedAt is not null).OrderByDescending(a => a.UnlockedAt).Take(60))
            {
                seen.Add(a.Name);
                list.Add((a.UnlockedAt!.Value.ToLocalTime(), "ach", a.Name, a.GlobalPercent is { } p ? L.F("{0} · {1:0.#}% of players have it", a.Description, p) : a.Description, WebFiles.Img(a.IconUrl, "ach")));
            }
        string name = PlaytimeLedger.NormalName(g.Name);
        foreach (var u in Core.Achievements.AchievementHistory.All().Where(u => (u.GameId == g.Id || PlaytimeLedger.NormalName(u.Game) == name) && !seen.Contains(u.Name)).Take(60))
            list.Add((u.At.ToLocalTime(), "ach", u.Name, u.Description, WebFiles.Img(u.Icon, "ach")));
        foreach (var e in list.OrderByDescending(e => e.At))
            arr.Add((JsonNode)new JsonObject { ["day"] = DashboardCards.DayName(e.At), ["kind"] = e.Kind, ["title"] = e.Title, ["detail"] = e.Detail, ["picture"] = e.Picture, ["time"] = e.At.ToString("HH:mm") });
        return new JsonObject
        {
            ["items"] = arr,
            ["elsewhere"] = EpicTitles.AchievementsElsewhere(g.Id) is { } where ? L.F("{0} has no achievements on Epic Games: they are kept in {1}, which Hybrid Launcher cannot read.", g.Name, where) : null,
        };
    }

    static string ToneName(Tones.Tone t) => t switch { Tones.Tone.Good => "good", Tones.Tone.Partial => "partial", Tones.Tone.Bad => "bad", Tones.Tone.Accent => "accent", _ => "unknown" };

    static JsonObject ToneRow(string name, string value, Tones.Tone tone, string? note = null, string? logo = null) =>
        new() { ["name"] = name, ["value"] = value, ["tone"] = ToneName(tone), ["note"] = note, ["logo"] = logo };

    // ---------- notes and quick access (kept in the game's settings) ----------

    static JsonNode Notes(JsonObject a)
    {
        var gid = WebBridge.Str(a, "gameId");
        var g = gid.Length > 0 ? AppState.Games.FirstOrDefault(x => x.Id == gid) : Game();
        if (g is null) return new JsonObject { ["items"] = new JsonArray() };
        var s = AppState.Settings.For(g.Id);
        if (s.NoteSections.Count == 0 && s.Notes.Trim().Length > 0)
        {
            s.NoteSections.Add(new NoteSection { Title = L.T("Notes"), Text = s.Notes });
            s.Notes = "";
            SettingsStore.Save();
        }
        var id = WebBridge.Str(a, "id");
        switch (WebBridge.Str(a, "op"))
        {
            case "new":
                s.NoteSections.Insert(0, new NoteSection { Title = "", Text = "" });
                SettingsStore.Save();
                break;
            case "save":
                if (s.NoteSections.FirstOrDefault(n => n.Id == id) is { } note)
                {
                    note.Title = WebBridge.Str(a, "title");
                    note.Text = WebBridge.Str(a, "text");
                    note.Updated = DateTime.Now;
                    SettingsStore.Save();
                }
                return new JsonObject { ["ok"] = true };
            case "delete":
                s.NoteSections.RemoveAll(n => n.Id == id);
                SettingsStore.Save();
                break;
            case "move":
                {
                    int idx = s.NoteSections.FindIndex(n => n.Id == id);
                    int by = (int)WebBridge.Num(a, "by");
                    if (idx >= 0 && by != 0)
                    {
                        var item = s.NoteSections[idx];
                        s.NoteSections.RemoveAt(idx);
                        s.NoteSections.Insert(Math.Clamp(idx + by, 0, s.NoteSections.Count), item);
                        SettingsStore.Save();
                    }
                    break;
                }
            case "duplicate":
                if (s.NoteSections.FirstOrDefault(n => n.Id == id) is { } src)
                {
                    var baseTitle = string.IsNullOrWhiteSpace(src.Title) ? L.T("Notes") : src.Title;
                    s.NoteSections.Insert(0, new NoteSection { Title = baseTitle + " " + L.T("(copy)"), Text = src.Text });
                    SettingsStore.Save();
                }
                break;
        }
        var arr = new JsonArray();
        foreach (var n in s.NoteSections)
            arr.Add((JsonNode)new JsonObject { ["id"] = n.Id, ["title"] = n.Title, ["text"] = n.Text, ["updated"] = n.Updated.ToString("d MMM yyyy, HH:mm") });
        return new JsonObject { ["items"] = arr };
    }

    static async Task<JsonNode?> QuickAsync(JsonObject a)
    {
        var g = Game();
        if (g is null) return new JsonObject { ["items"] = new JsonArray(), ["suggested"] = new JsonArray() };
        var s = AppState.Settings.For(g.Id);
        int index = (int)WebBridge.Num(a, "index");

        void AddLink(string kind, string? path, string? label = null)
        {
            if (string.IsNullOrWhiteSpace(path)) return;
            if (s.QuickLinks.Any(l => string.Equals(l.Path, path, StringComparison.OrdinalIgnoreCase)))
            {
                App.Window?.ShowInfo(L.T("That one is already in Quick access."));
                return;
            }
            s.QuickLinks.Add(new QuickLink { Kind = kind, Path = path, Label = string.IsNullOrWhiteSpace(label) ? null : label });
            SettingsStore.Save();
        }

        switch (WebBridge.Str(a, "op"))
        {
            case "pickFolder":
                AddLink("folder", await Pickers.PickFolderAsync(App.Window!));
                break;
            case "pickExe":
                AddLink("exe", await Pickers.PickExeAsync(App.Window!));
                break;
            case "pickFile":
                AddLink("file", await Pickers.PickFileAsync(App.Window!, "*"));
                break;
            case "add":
            {
                var path = WebBridge.Str(a, "path").Trim();
                if (path.Length > 0)
                {
                    var kind = Directory.Exists(path) ? "folder" : path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) ? "exe" : "file";
                    AddLink(kind, path);
                }
                break;
            }
            case "addSuggested":
                AddLink(WebBridge.Str(a, "kind"), WebBridge.Str(a, "path"), WebBridge.Str(a, "label"));
                break;
            case "remove":
                if (index >= 0 && index < s.QuickLinks.Count) { s.QuickLinks.RemoveAt(index); SettingsStore.Save(); }
                break;
            case "move":
                if (index >= 0 && index < s.QuickLinks.Count)
                {
                    int by = (int)WebBridge.Num(a, "by");
                    var item = s.QuickLinks[index];
                    s.QuickLinks.RemoveAt(index);
                    s.QuickLinks.Insert(Math.Clamp(index + by, 0, s.QuickLinks.Count), item);
                    SettingsStore.Save();
                }
                break;
            case "label":
                if (index >= 0 && index < s.QuickLinks.Count)
                {
                    var label = WebBridge.Str(a, "label").Trim();
                    s.QuickLinks[index].Label = label.Length == 0 ? null : label;
                    SettingsStore.Save();
                }
                break;
            case "open":
                if (index >= 0 && index < s.QuickLinks.Count)
                {
                    var link = s.QuickLinks[index];
                    try
                    {
                        if (link.Kind == "folder") GameLauncher.OpenFolder(link.Path);
                        else if (link.Kind == "exe")
                            System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(link.Path) { UseShellExecute = true, WorkingDirectory = Path.GetDirectoryName(link.Path)! })?.Dispose();
                        else
                        {
                            if (!File.Exists(link.Path)) throw new FileNotFoundException(L.T("File not found."), link.Path);
                            GameLauncher.OpenUri(link.Path);
                        }
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not open it"), ex.Message, ex); }
                }
                break;
            case "openWith":
                if (index >= 0 && index < s.QuickLinks.Count && s.QuickLinks[index] is { Kind: not "folder" } ow)
                {
                    try { GameLauncher.OpenWith(ow.Path); }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not open it"), ex.Message, ex); }
                }
                break;
            case "openFolder":
                if (index >= 0 && index < s.QuickLinks.Count)
                {
                    var link = s.QuickLinks[index];
                    var dir = link.Kind == "folder" ? link.Path : Path.GetDirectoryName(link.Path);
                    if (!string.IsNullOrEmpty(dir)) GameLauncher.OpenFolder(dir);
                }
                break;
        }

        static (string Glyph, string Tint) QuickLook(string kind, string path) => kind switch
        {
            "folder" => ("E8B7", "#FFC857"),
            "exe" => ("E7FC", "#9A7CFF"),
            _ => Path.GetExtension(path).ToLowerInvariant() switch
            {
                ".ini" or ".cfg" or ".toml" or ".json" or ".xml" or ".yaml" => ("E9E9", "#5FA8FF"),
                ".txt" or ".md" or ".log" => ("E70B", "#B9A3FF"),
                _ => ("E8A5", "#8B94A8"),
            },
        };

        var arr = new JsonArray();
        foreach (var l in s.QuickLinks)
        {
            bool exists = l.Kind == "folder" ? Directory.Exists(l.Path) : File.Exists(l.Path);
            var (glyph, tint) = QuickLook(l.Kind, l.Path);
            string displayLabel = l.Label is { Length: > 0 } lbl ? L.T(lbl)
                : Path.GetFileName(Path.TrimEndingDirectorySeparator(l.Path)) is { Length: > 0 } n ? n : l.Path;
            string ext = Path.GetExtension(l.Path).TrimStart('.').ToUpperInvariant();
            string typeLabel = !exists ? L.T("Missing") : l.Kind switch
            {
                "folder" => L.T("Folder"),
                "exe" => L.T("Program"),
                _ => ext.Length > 0 ? L.F("{0} file", ext) : L.T("File"),
            };
            arr.Add((JsonNode)new JsonObject
            {
                ["kind"] = l.Kind,
                ["path"] = l.Path,
                ["label"] = displayLabel,
                ["typeLabel"] = typeLabel,
                ["glyph"] = glyph,
                ["tint"] = tint,
                ["exists"] = exists,
            });
        }

        var targetDir = GameScanner.TargetDir(g, s);
        var found = await Task.Run(() =>
        {
            var all = new List<(string Kind, string Path, string Label)>();
            all.AddRange(ModToolsInstalled());
            all.AddRange(ModToolsInGameFolder(g.InstallDir));
            if (targetDir is not null && !string.Equals(targetDir, g.InstallDir, StringComparison.OrdinalIgnoreCase))
                all.AddRange(ModToolsInGameFolder(targetDir));
            return all.DistinctBy(x => x.Path.ToLowerInvariant()).ToList();
        });

        var suggested = new JsonArray();
        foreach (var (kind, path, label) in found)
        {
            if (s.QuickLinks.Any(l => string.Equals(l.Path, path, StringComparison.OrdinalIgnoreCase))) continue;
            var (glyph, tint) = QuickLook(kind, path);
            suggested.Add((JsonNode)new JsonObject
            {
                ["kind"] = kind,
                ["path"] = path,
                ["label"] = label,
                ["displayLabel"] = L.T(label),
                ["glyph"] = glyph,
                ["tint"] = tint,
            });
        }
        return new JsonObject { ["items"] = arr, ["suggested"] = suggested };
    }

    static readonly (string Label, string[] Folders, string Exe)[] QuickTools =
    [
        ("Vortex", ["Black Tree Gaming Ltd/Vortex", "Vortex"], "Vortex.exe"),
        ("Mod Organizer 2", ["Mod Organizer 2", "ModOrganizer2", "MO2"], "ModOrganizer.exe"),
        ("Nexus Mods app", ["NexusMods.App", "Nexus Mods"], "NexusMods.App.exe"),
        ("r2modman", ["r2modman"], "r2modman.exe"),
        ("Thunderstore Mod Manager", ["Thunderstore Mod Manager", "Overwolf/Thunderstore"], "Thunderstore Mod Manager.exe"),
        ("Cheat Engine", ["Cheat Engine 7.6", "Cheat Engine 7.5", "Cheat Engine 7.4", "Cheat Engine"], "cheatengine-x86_64.exe"),
        ("WeMod", ["WeMod"], "WeMod.exe"),
        ("Special K", ["Special K"], "SKIF.exe"),
        ("MSI Afterburner", ["MSI Afterburner"], "MSIAfterburner.exe"),
        ("HWiNFO", ["HWiNFO64"], "HWiNFO64.exe"),
        ("Wabbajack", ["Wabbajack"], "Wabbajack.exe"),
    ];

    static readonly (string Relative, string Label)[] QuickGameFolders =
    [
        ("Mods", "Mods folder"), ("mods", "Mods folder"), ("Mod", "Mods folder"),
        ("BepInEx/plugins", "BepInEx plugins"), ("BepInEx/config", "BepInEx config"),
        ("UE4SS/Mods", "UE4SS mods"), ("ue4ss/Mods", "UE4SS mods"), ("Binaries/Win64/ue4ss/Mods", "UE4SS mods"), ("Binaries/Win64/Mods", "UE4SS mods"),
        ("red4ext/plugins", "RED4ext plugins"), ("archive/pc/mod", "Cyberpunk mods"), ("r6/scripts", "Redscript scripts"), ("bin/x64/plugins", "CET and plugins"),
        ("plugins", "Plugins folder"), ("scripts", "Scripts folder"), ("Plugins", "Plugins folder"),
        ("reshade-presets", "ReShade presets"), ("reshade-shaders", "ReShade shaders"), ("Presets", "Presets"),
    ];

    static readonly (string Relative, string Label)[] QuickGameFiles =
    [
        ("OptiScaler.log", "OptiScaler log"), ("ReShade.log", "ReShade log"), ("BepInEx/LogOutput.log", "BepInEx log"), ("UE4SS.log", "UE4SS log"),
        ("Binaries/Win64/UE4SS.log", "UE4SS log"), ("dxgi.log", "Special K log"), ("SpecialK.log", "Special K log"),
    ];

    static IEnumerable<(string Kind, string Path, string Label)> ModToolsInstalled()
    {
        string?[] roots =
        [
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles),
            Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86),
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs"),
            Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Overwolf"),
            "C:/Modding", "C:/Games/Modding",
        ];
        foreach (var (label, folders, exe) in QuickTools)
        {
            string? found = null;
            foreach (var root in roots)
            {
                if (string.IsNullOrEmpty(root)) continue;
                foreach (var folder in folders)
                {
                    try
                    {
                        var p = Path.Combine(root, folder, exe);
                        if (File.Exists(p)) { found = p; break; }
                        var dir = Path.Combine(root, folder);
                        if (Directory.Exists(dir))
                            found = Directory.EnumerateDirectories(dir).Select(d => Path.Combine(d, exe)).FirstOrDefault(File.Exists);
                        if (found is not null) break;
                    }
                    catch { }
                }
                if (found is not null) break;
            }
            if (found is not null) yield return ("exe", found, label);
        }
    }

    static IEnumerable<(string Kind, string Path, string Label)> ModToolsInGameFolder(string? dir)
    {
        if (string.IsNullOrEmpty(dir) || !Directory.Exists(dir)) yield break;
        foreach (var (rel, label) in QuickGameFolders)
        {
            var p = Path.Combine(dir, rel);
            if (Directory.Exists(p)) yield return ("folder", p, label);
        }
        foreach (var (rel, label) in QuickGameFiles)
        {
            var p = Path.Combine(dir, rel);
            if (File.Exists(p)) yield return ("file", p, label);
        }
    }

    static DateTime ToLocalSafe(DateTime dt) => dt.Kind == DateTimeKind.Utc ? dt.ToLocalTime() : dt;

    static JsonObject? BuildPostGameSummary(Game g, AchievementSet? achSet)
    {
        try
        {
            if (g.NotInstalled) return null;
            var now = DateTime.Now;
            var recentSession = SessionLog.For(g).FirstOrDefault(s => s.Minutes >= 0.5 && (now - s.Start).TotalDays <= 14);
            var unlockedWithTime = (achSet?.Items ?? [])
                .Where(a => a.Unlocked && a.UnlockedAt is not null)
                .Select(a => (Item: a, At: ToLocalSafe(a.UnlockedAt!.Value)))
                .OrderByDescending(x => x.At)
                .ThenBy(x => x.Item.GlobalPercent ?? 100)
                .ToList();

            var latestUnlock = unlockedWithTime.FirstOrDefault();
            bool useSession = recentSession is not null
                && (unlockedWithTime.Count == 0 || latestUnlock.At.Date <= recentSession.Start.Date.AddDays(1));

            List<(Achievement Item, DateTime At)> matched;
            string when;
            string duration;
            double minutes;
            string summaryKey;

            if (useSession && recentSession is not null)
            {
                var winStart = recentSession.Start.AddMinutes(-5);
                var winEnd = recentSession.Start.AddMinutes(recentSession.Minutes + 20);
                matched = unlockedWithTime
                    .Where(x => (x.At >= winStart && x.At <= winEnd) || x.At.Date == recentSession.Start.Date)
                    .Take(6)
                    .ToList();
                when = Playtime.FormatLast(recentSession.Start);
                minutes = Math.Round(recentSession.Minutes);
                duration = Playtime.FormatTime((long)minutes);
                summaryKey = $"s|{recentSession.Start.ToUniversalTime():O}|{matched.Count}";
            }
            else if (unlockedWithTime.Count > 0 && (now - latestUnlock.At).TotalDays <= 14)
            {
                var day = latestUnlock.At.Date;
                matched = unlockedWithTime.Where(x => x.At.Date == day).Take(6).ToList();
                when = Playtime.FormatLast(latestUnlock.At);
                duration = "";
                minutes = 0;
                summaryKey = $"a|{day:yyyy-MM-dd}|{matched.Count}|{matched[0].Item.Key}";
            }
            else
            {
                return null;
            }

            var arr = new JsonArray();
            foreach (var (a, at) in matched)
            {
                string tier = a.GlobalPercent switch { null or > 50 => "Bronze", > 30 => "Silver", _ => "Gold" };
                arr.Add((JsonNode)new JsonObject
                {
                    ["key"] = a.Key,
                    ["name"] = a.Name,
                    ["description"] = a.Description,
                    ["percent"] = a.GlobalPercent is { } p ? Math.Round(p, 1) : null,
                    ["tier"] = tier,
                    ["icon"] = WebFiles.Img(a.IconUrl, "ach"),
                    ["when"] = at.ToString("HH:mm"),
                });
            }

            return new JsonObject
            {
                ["key"] = summaryKey,
                ["when"] = when,
                ["duration"] = duration,
                ["minutes"] = minutes,
                ["unlockedCount"] = achSet?.UnlockedCount ?? 0,
                ["totalCount"] = achSet?.Total ?? 0,
                ["unlocks"] = arr,
            };
        }
        catch { return null; }
    }

    static readonly Dictionary<string, (DateTime At, JsonObject Data)> BpCache = new(StringComparer.OrdinalIgnoreCase);

    static Game? FindBpGame(string id) =>
        string.IsNullOrEmpty(id)
            ? null
            : AppState.FindAny(id) ?? (OwnedLibrary.Find(id) is { } o ? OwnedLibrary.AsGame(o) : null);

    static async Task<JsonNode?> BpCardAsync(JsonObject args)
    {
        var id = WebBridge.Str(args, "id");
        if (FindBpGame(id) is not { } g) return null;
        if (BpCache.TryGetValue(id, out var cached) && (DateTime.UtcNow - cached.At).TotalSeconds < 25)
            return cached.Data.DeepClone();

        var settings = AppState.Settings.For(g.Id);
        var art = await GameInfo.GetAsync(g, CancellationToken.None);
        var card = await Task.Run(() =>
        {
            var stats = Playtime.Get(g, settings);
            var mods = g.NotInstalled ? [] : Helpers.InstalledMods.Find(g, settings);
            var modArr = new JsonArray();
            foreach (var m in mods)
                modArr.Add((JsonNode)new JsonObject
                {
                    ["short"] = m.Short,
                    ["name"] = m.Name,
                    ["color"] = WebTheme.Css(m.Color),
                    ["detail"] = m.Detail,
                    ["tab"] = m.Tab,
                    ["version"] = m.Version,
                });

            AchievementSet? achSet = null;
            JsonObject? achObj = null;
            try
            {
                if (g is { Store: GameStore.Steam, SteamAppId: not null } or { EmulatorAppId: not null }
                    || g.Store is GameStore.Gog or GameStore.Epic || Core.Achievements.XboxAchievements.Applies(g))
                {
                    achSet = SteamAchievements.ReadFor(g);
                    if (achSet is { Total: > 0 })
                    {
                        int bronze = 0, silver = 0, gold = 0;
                        foreach (var item in achSet.Items)
                        {
                            if (!item.Unlocked) continue;
                            switch (item.GlobalPercent)
                            {
                                case null or >= 30: bronze++; break;
                                case >= 10: silver++; break;
                                default: gold++; break;
                            }
                        }
                        bool plat = achSet.UnlockedCount == achSet.Total;
                        achObj = new JsonObject
                        {
                            ["unlocked"] = achSet.UnlockedCount,
                            ["total"] = achSet.Total,
                            ["percent"] = (int)Math.Round(100.0 * achSet.UnlockedCount / achSet.Total),
                            ["bronze"] = bronze,
                            ["silver"] = silver,
                            ["gold"] = gold,
                            ["platinum"] = plat,
                        };
                    }
                }
            }
            catch { }

            string apiText = "";
            try
            {
                var exe = GameScanner.EffectiveExe(g, settings);
                var api = GraphicsApi.GetAsync(g, exe, art?.SteamAppId ?? g.SteamAppId, CancellationToken.None).GetAwaiter().GetResult();
                if (api.IsKnown) apiText = api.Display.ToUpperInvariant();
            }
            catch { }

            return new JsonObject
            {
                ["id"] = g.Id,
                ["title"] = g.Title,
                ["hero"] = HeroUrl(g.Id, art),
                ["hasHero"] = ArtOverrides.Get(g.Id, ArtKind.Banner) is not null || art?.HeroImage is not null || art?.HeaderImage is not null,
                ["logo"] = art?.LogoImage is not null ? WebFiles.Url("logo", g.Id, ArtVersion(g.Id, art)) : null,
                ["playTime"] = Playtime.FormatTime(stats.Minutes),
                ["lastPlayed"] = Playtime.FormatLast(stats.LastPlayed),
                ["minutes"] = Math.Round((double)stats.Minutes),
                ["mods"] = modArr,
                ["ach"] = achObj,
                ["postGame"] = BuildPostGameSummary(g, achSet),
                ["api"] = apiText,
                ["storeLabel"] = g.StoreLabel.ToUpperInvariant(),
                ["fav"] = AppState.IsPinned(g.Id),
                ["notInstalled"] = g.NotInstalled,
                ["installing"] = g.Installing,
            };
        });

        try
        {
            var hltb = await HowLongToBeat.GetAsync(g.Title, CancellationToken.None);
            if (hltb is { } h && (h.Main > 0 || h.MainExtra > 0 || h.Completionist > 0))
                card["hltb"] = new JsonObject { ["main"] = Math.Round(h.Main, 1), ["extra"] = Math.Round(h.MainExtra, 1), ["comp"] = Math.Round(h.Completionist, 1) };
        }
        catch { }

        BpCache[id] = (DateTime.UtcNow, card);
        return card.DeepClone();
    }

    static readonly Dictionary<string, (DateTime At, JsonObject Data)> BpDetailsCache = new(StringComparer.OrdinalIgnoreCase);

    static async Task<JsonNode?> BpDetailsAsync(JsonObject args)
    {
        var id = WebBridge.Str(args, "id");
        if (FindBpGame(id) is not { } g) return null;
        if (BpDetailsCache.TryGetValue(id, out var cached) && (DateTime.UtcNow - cached.At).TotalSeconds < 60)
            return cached.Data.DeepClone();

        var settings = AppState.Settings.For(g.Id);
        var art = await GameInfo.GetAsync(g, CancellationToken.None);
        var appId = art?.SteamAppId ?? g.SteamAppId;
        var store = appId is not null ? await StoreDetails.GetAsync(appId, CancellationToken.None) : null;
        DeckRating? deckRating = appId is not null ? await DeckCompat.GetAsync(appId, CancellationToken.None) : null;

        var details = await Task.Run(() =>
        {
            var achList = new JsonArray();
            try
            {
                if (g is { Store: GameStore.Steam, SteamAppId: not null } or { EmulatorAppId: not null }
                    || g.Store is GameStore.Gog or GameStore.Epic || Core.Achievements.XboxAchievements.Applies(g))
                {
                    var set = SteamAchievements.ReadFor(g);
                    if (set is { Total: > 0 })
                    {
                        foreach (var item in set.Items.OrderByDescending(i => i.Unlocked).ThenBy(i => i.GlobalPercent ?? 100).Take(60))
                        {
                            string tier = item.GlobalPercent switch { null or > 50 => "Bronze", > 30 => "Silver", _ => "Gold" };
                            achList.Add((JsonNode)new JsonObject
                            {
                                ["key"] = item.Key,
                                ["name"] = item.Name,
                                ["description"] = item.Hidden && !item.Unlocked ? L.T("Hidden achievement") : item.Description,
                                ["unlocked"] = item.Unlocked,
                                ["percent"] = item.GlobalPercent is { } p ? Math.Round(p, 1) : null,
                                ["tier"] = tier,
                                ["icon"] = WebFiles.Img(item.IconUrl, "ach"),
                            });
                        }
                    }
                }
            }
            catch { }

            var shots = new JsonArray();
            if (store is not null)
                foreach (var sc in store.Screenshots.Take(10))
                    shots.Add((JsonNode)new JsonObject { ["thumb"] = WebFiles.Img(sc.Thumbnail, "media"), ["full"] = WebFiles.Img(sc.Full, "media") });

            var techList = new JsonArray();
            if (!g.NotInstalled && !string.IsNullOrEmpty(g.InstallDir))
            {
                try
                {
                    var files = UpscalerFiles.Scan(g.InstallDir);
                    foreach (var grp in UpscalerFiles.Group([], files))
                    {
                        var label = grp.Upscaler is not null && grp.FrameGen is not null ? $"{grp.Upscaler} · {grp.FrameGen}" : grp.Upscaler ?? $"{grp.Family} {grp.FrameGen}";
                        techList.Add((JsonNode)new JsonObject { ["text"] = label, ["frameGen"] = grp.FrameGen is not null });
                    }
                }
                catch { }
            }

            return new JsonObject
            {
                ["id"] = g.Id,
                ["shortDesc"] = store?.ShortDescription ?? art?.Description ?? "",
                ["aboutLines"] = store is null ? new JsonArray() : Lines(store.About),
                ["requirements"] = new JsonObject
                {
                    ["min"] = Requirements(store?.Minimum ?? []),
                    ["rec"] = Requirements(store?.Recommended ?? []),
                },
                ["storeUrl"] = store?.StoreUrl ?? "",
                ["developers"] = string.Join(", ", store?.Developers ?? []),
                ["publishers"] = string.Join(", ", store?.Publishers ?? []),
                ["genres"] = string.Join(", ", store?.Genres ?? []),
                ["release"] = store?.ReleaseDate ?? "",
                ["metacritic"] = store?.Metacritic,
                ["size"] = settings.SizeBytes is { } b ? DiskUsage.Format(b) : "",
                ["runCheck"] = RunInfo.Card(store, !g.NotInstalled, g.NotInstalled ? Core.Accounts.Downloads.InstallRootFor(g.Store) : g.InstallDir),
                ["deck"] = deckRating is { } dr ? RunInfo.Deck(dr) : "",
                ["deckLabel"] = deckRating is { } dl ? RunInfo.DeckLabel(dl) : "",
                ["features"] = new JsonArray([.. (store?.CategoryNames ?? []).Take(10).Select(c => (JsonNode)JsonValue.Create(c)!)]),
                ["controller"] = store is null ? null : ControllerText(store),
                ["screenshots"] = shots,
                ["achievements"] = achList,
                ["tech"] = techList,
            };
        });

        BpDetailsCache[id] = (DateTime.UtcNow, details);
        return details.DeepClone();
    }

    static readonly Dictionary<string, (DateTime At, JsonObject Data)> BpFeedCache = new(StringComparer.OrdinalIgnoreCase);

    static JsonObject BuildBpEventJson(GameEvent e, string appId)
    {
        var outline = new JsonArray();
        foreach (var o in e.Outline.Take(6)) outline.Add((JsonNode)new JsonObject { ["heading"] = o.Heading, ["first"] = o.First });
        var points = new JsonArray();
        foreach (var pt in e.Points.Take(4)) points.Add((JsonNode)JsonValue.Create(pt)!);
        return new JsonObject
        {
            ["gid"] = e.Gid,
            ["title"] = e.Title,
            ["url"] = e.Url,
            ["kind"] = e.Kind.ToString(),
            ["kindName"] = DashboardCards.KindName(e.Kind),
            ["update"] = e.IsUpdate,
            ["day"] = DashboardCards.DayName(e.Date.ToLocalTime()),
            ["summary"] = e.Summary.Length > 0 ? e.Summary : e.Excerpt,
            ["image"] = WebFiles.Img(e.Image ?? GameNews.SteamHeader(appId), "media"),
            ["build"] = e.BuildId,
            ["buildUrl"] = e.BuildUrl,
            ["version"] = e.Version,
            ["outline"] = outline,
            ["points"] = points,
        };
    }

    static async Task<JsonNode?> BpFeedAsync(JsonObject args)
    {
        var id = WebBridge.Str(args, "id");
        if (FindBpGame(id) is not { } g) return null;
        lock (BpFeedCache)
        {
            if (BpFeedCache.TryGetValue(id, out var cached) && (DateTime.UtcNow - cached.At).TotalMinutes < 10)
                return cached.Data.DeepClone();
        }

        var feed = await Task.Run(async () =>
        {
            var art = await GameInfo.GetAsync(g, CancellationToken.None);
            var appId = art?.SteamAppId ?? g.SteamAppId;
            var ct = CancellationToken.None;

            var eventsTask = appId is null
                ? Task.FromResult<List<GameEvent>>([])
                : Task.Run(async () =>
                {
                    var list = await GameEvents.ForAppAsync(appId, ct);
                    if (list.Count == 0)
                        list = [.. (await GameNews.ForAppAsync(appId, g.Id, 30, ct)).Where(n => n.Official).Select(DashboardCards.FromNews)];
                    return list;
                });
            var storeTask = appId is not null ? StoreDetails.GetAsync(appId, ct) : Task.FromResult<StoreDetails?>(null);
            var reviewsTask = appId is not null ? SteamReviews.GetAsync(appId, ct) : Task.FromResult<SteamReviewSet?>(null);

            await Task.WhenAll(eventsTask, storeTask, reviewsTask);

            var events = await eventsTask;
            var store = await storeTask;
            var rev = await reviewsTask;
            var mc = AppState.Settings.ShowMetacritic
                ? await Metacritic.GetAsync(GameNames.PlainOrClean(GameNames.LookupName(g)), store?.MetacriticUrl, ct)
                : null;

            var spot = appId is not null ? GameEvents.Spotlight(events) : null;
            var newsArr = new JsonArray();
            if (appId is not null)
                foreach (var e in events.Take(12))
                    newsArr.Add((JsonNode)BuildBpEventJson(e, appId));

            JsonObject? scoresObj = null;
            var meta = mc?.Metascore ?? (AppState.Settings.ShowMetacritic ? store?.Metacritic : null);
            var userScore = mc?.UserScore is { } u ? Math.Round(u, 1) : (double?)null;
            if (meta is not null || userScore is not null)
            {
                var notes = new List<string>();
                if (mc is not null)
                {
                    if (mc.MetascorePlatform is { } platform) notes.Add(L.F("Metascore of the {0} version", platform));
                    if (mc.MustPlay) notes.Add(L.T("Must-play"));
                    if (!GameNames.SameGame(g.Name, mc.Title)) notes.Add(L.F("As \"{0}\" on Metacritic", mc.Title));
                }
                scoresObj = new JsonObject
                {
                    ["metascore"] = meta,
                    ["criticVerdict"] = mc is { CriticVerdict.Length: > 0 } ? L.T(mc.CriticVerdict) : L.T("Critics"),
                    ["criticReviews"] = mc is { CriticReviews: > 0 } ? L.N(mc.CriticReviews, "{0} critic review", "{0} critic reviews") : "Metacritic",
                    ["userScore"] = userScore,
                    ["userRatings"] = mc is { UserRatings: > 0 } ? L.N(mc.UserRatings, "{0} rating", "{0} ratings") : null,
                    ["url"] = mc?.Url ?? $"https://www.metacritic.com/search/{Uri.EscapeDataString(GameNames.PlainOrClean(GameNames.LookupName(g)))}/",
                    ["notes"] = notes.Count > 0 ? string.Join("  ·  ", notes) : null,
                };
            }

            var revObj = rev is not null && (rev.Up + rev.Down) >= 10
                ? new JsonObject
                {
                    ["label"] = L.T(rev.Summary),
                    ["recentLabel"] = L.T(rev.RecentSummary),
                    ["up"] = rev.Up,
                    ["down"] = rev.Down,
                    ["share"] = Math.Round(rev.Share, 3),
                    ["url"] = rev.StorePage,
                }
                : null;

            return new JsonObject
            {
                ["id"] = g.Id,
                ["spotlight"] = spot is null || appId is null ? null : BuildBpEventJson(spot, appId),
                ["news"] = newsArr,
                ["history"] = appId is null ? null : GameNews.SteamDbPatches(appId),
                ["scores"] = scoresObj,
                ["reviews"] = revObj,
            };
        });

        lock (BpFeedCache) BpFeedCache[id] = (DateTime.UtcNow, feed);
        return feed.DeepClone();
    }
}
