using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// Downloads as the web page draws it, with DownloadsPage's words and rules: the download in progress (hero), the queue, the
/// updates found, the finished ones, the linked accounts and the install folders ("downloads" event, sent at every change of
/// a download while the page shows), and every game owned on the linked launchers ("downloads.owned", sent only once the
/// page's Your games bar is open, and again when the lists change). Filtering, sorting and search of those games run in
/// the page.
/// </summary>
internal static class DownloadsFeed
{
    // DownloadsPage's key in CollapsedCards: Your games open (closed by default since 2.2).
    const string GamesOpenKey = "downloads.games.open";
    static bool _shown, _signingIn;
    static int _loadingCount;
    // The library's figures, counted when the lists change (not at every step of a download: 15,000 games each time).
    static (int Owned, int Installed, int Launchers)? _stats;

    public static void Register()
    {
        Downloads.Changed += Changed;
        GameUpdater.Changed += Changed;
        OwnedLibrary.Loaded += () => { _stats = null; Changed(); OwnedChanged(); };
        AppState.GamesChanged += () => { _stats = null; Changed(); OwnedChanged(); };

        WebBridge.On("dl.pause", a => Job(a, Downloads.Pause));
        WebBridge.On("dl.resume", a => Job(a, Downloads.Resume));
        WebBridge.On("dl.startNow", a => Job(a, Downloads.StartNow));
        WebBridge.On("dl.remove", a => Job(a, Downloads.Remove));
        WebBridge.On("dl.cancel", a => { if (Downloads.Find(WebBridge.Str(a, "id")) is { } j) _ = CancelAsync(j); });
        WebBridge.On("dl.retry", a => { if (OwnedLibrary.Find(WebBridge.Str(a, "id")) is { } g) OwnedLibrary.Install(g, Changed); });
        WebBridge.On("dl.clear", _ => Downloads.ClearFinished());
        WebBridge.On("dl.updateAll", _ => GameUpdater.StartAll());
        WebBridge.On("dl.update", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (GameSessions.IsActive(id)) { App.Window?.ShowError(L.F("{0} is running", AppState.Find(id)?.Title ?? id), L.T("Close the game first: it updates once it is closed.")); return; }
            GameUpdater.StartAvailable(id);
        });
        WebBridge.On("dl.check", async _ =>
        {
            await GameUpdater.CheckNowAsync(evenIfOff: true, start: AppState.Settings.AutoUpdateGames);
            Changed();
            return null;
        });
        WebBridge.On("dl.reload", a => { _ = ReloadAsync(true); });
        WebBridge.On("dl.open", a => OpenPage(WebBridge.Str(a, "id")));
        WebBridge.On("dl.play", async a =>
        {
            if (AppState.Find(WebBridge.Str(a, "id")) is { Installing: false } game)
            {
                try { await AppState.LaunchAsync(game); }
                catch (Exception ex) { App.Window?.ShowError(L.T("The game did not start"), ex.Message, ex); }
            }
            return null;
        });
        WebBridge.On("dl.launcher", a =>
        {
            if (Downloads.Find(WebBridge.Str(a, "id")) is not { } j) return;
            Ui.Open(j.Store switch
            {
                GameStore.Steam => "steam://open/downloads",
                GameStore.Epic => "com.epicgames.launcher://library",
                GameStore.Gog => "goggalaxy://",
                _ => "msxbox://",
            });
        });
        WebBridge.On("dl.games", a =>
        {
            bool open = WebBridge.Bool(a, "open");
            if (open) AppState.Settings.CollapsedCards.Add(GamesOpenKey); else AppState.Settings.CollapsedCards.Remove(GamesOpenKey);
            SettingsStore.Save();
            if (open) PushOwned();
            Changed();
        });
        WebBridge.On("dl.owned", a => { PushOwned(); if (!OwnedLibrary.IsLoaded) _ = ReloadAsync(false); });
        WebBridge.On("owned.install", a => { if (OwnedLibrary.Find(WebBridge.Str(a, "id")) is { } g) OwnedLibrary.Install(g, Changed); });
        WebBridge.On("owned.open", a => { if (OwnedLibrary.Find(WebBridge.Str(a, "id")) is { } g) OwnedLibrary.Open(g); });
        WebBridge.On("owned.menu", a => { if (OwnedLibrary.Find(WebBridge.Str(a, "id")) is { } g) WebBridge.ShowMenu(g.Id, true, a); });
        WebBridge.On("acct.link", a =>
        {
            if (!Enum.TryParse<GameStore>(WebBridge.Str(a, "store"), out var store)) return;
            OwnedLibrary.SetLinked(store, WebBridge.Bool(a, "on"));
            SettingsStore.Save();
            _ = ReloadAsync(true);
        });
        WebBridge.On("acct.sign", async a =>
        {
            if (!Enum.TryParse<GameStore>(WebBridge.Str(a, "store"), out var store) || _signingIn) return null;
            // One sign-in at a time (2.1-rc.10 audit: a second click opened a second dialog).
            _signingIn = true;
            try
            {
                if (OwnedGames.Direct(store))
                {
                    AccountSignIn.SignOut(store);
                    App.Window?.RefreshList();
                    App.Window?.RefreshLibrary();
                }
                else
                {
                    if (await AccountSignIn.RunAsync(store) is null) return null;
                    if (store == GameStore.Steam) FriendsFeed.LoadQuietly();
                }
                await ReloadAsync(true);
            }
            finally { _signingIn = false; }
            return null;
        });
        WebBridge.On("root.change", async a =>
        {
            if (!Enum.TryParse<GameStore>(WebBridge.Str(a, "store"), out var store) || App.Window is null) return null;
            if (await Pickers.PickFolderAsync(App.Window) is not { } dir) return null;
            AppState.Settings.InstallRoots[store.ToString()] = dir;
            SettingsStore.Save();
            Changed();
            return null;
        });
        WebBridge.On("root.reset", a =>
        {
            AppState.Settings.InstallRoots.Remove(WebBridge.Str(a, "store"));
            SettingsStore.Save();
            Changed();
        });
    }

    static void Job(JsonObject a, Action<DownloadJob> run)
    {
        if (Downloads.Find(WebBridge.Str(a, "id")) is { } j) run(j);
    }

    static void OpenPage(string id)
    {
        if (AppState.Find(id) is null && OwnedLibrary.Find(id) is { } owned) OwnedLibrary.Open(owned);
        else App.Window?.OpenGame(id);
    }

    public static void Shown()
    {
        _shown = true;
        Downloads.Watch();
        Push();
        if (GamesOpen) PushOwned();
        _ = ReloadAsync(false);
        // 2.1.4: updates checked when Downloads opens (if the last check is a few minutes old), in the background.
        WebFeeds.Later("dl.stale", () => _ = GameUpdater.CheckIfStaleAsync());
    }

    public static void Hidden() => _shown = false;

    static bool GamesOpen => AppState.Settings.CollapsedCards.Contains(GamesOpenKey);

    static void Changed()
    {
        if (_shown) WebFeeds.Later("downloads", () => Push());
        App.Window?.UpdateDownloadsBadge();
    }

    static void OwnedChanged()
    {
        if ((_shown && GamesOpen) || ShellFeed.IsBigPicture) WebFeeds.Later("downloads.owned", PushOwned);
    }

    static async Task ReloadAsync(bool force)
    {
        _loadingCount++;
        Changed();
        try { await OwnedLibrary.LoadAsync(force); }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not read the launcher libraries"), ex.Message, ex); }
        finally
        {
            _loadingCount = Math.Max(0, _loadingCount - 1);
            _stats = null;
            Changed();
            OwnedChanged();
        }
    }

    // ---------- the state ----------

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("DownloadsFeed.Push");
        WebFeeds.Send("downloads", Build(), force);
    }

    static (int Owned, int Installed, int Launchers) Stats()
    {
        if (_stats is { } s) return s;
        if (!OwnedLibrary.IsLoaded) return default;
        var installedIds = OwnedLibrary.InstalledIds();
        int owned = 0, installed = 0;
        foreach (var g in OwnedLibrary.Owned())
        {
            owned++;
            if (installedIds.Contains(g.Id)) installed++;
        }
        int launchers = OwnedLibrary.All.Keys.Count(x => OwnedLibrary.Linked(x) && (!OwnedGames.InstalledOnly(x) || OwnedLibrary.All[x].Games.Count > 0));
        _stats = (owned, installed, launchers);
        return _stats.Value;
    }

    static JsonObject Build()
    {
        var jobs = Downloads.All;
        // Steam's order: the one downloading, one getting ready (or reconnecting), the queue in its order, then the paused ones.
        var live = jobs.Where(j => j.State is DownloadState.Downloading or DownloadState.Waiting or DownloadState.Paused)
            .OrderBy(j => j.State == DownloadState.Downloading ? 0 : j.State == DownloadState.Waiting && !j.Queued ? 1 : j.Queued ? 2 : 3).ToList();
        var done = jobs.Where(j => j.State is DownloadState.Done or DownloadState.Failed).Reverse().ToList();
        var pending = GameUpdater.Available;
        var stats = Stats();

        // The header's line: what is going on first.
        int active = Downloads.ActiveCount, updates = pending.Count;
        var parts = new List<string>();
        if (active > 0) parts.Add(L.N(active, "{0} download", "{0} downloads"));
        if (updates > 0) parts.Add(L.N(updates, "{0} update available", "{0} updates available"));
        if (parts.Count == 0) parts.Add(!OwnedLibrary.IsLoaded ? L.T("Reading your launchers…") : L.F("{0} games on {1} launchers", stats.Owned, stats.Launchers));

        string summary;
        if (!OwnedLibrary.IsLoaded) summary = L.T("Reading your launchers…");
        else if (!OwnedLibrary.Stores.Any(OwnedLibrary.Linked)) summary = L.T("No launcher is linked yet: open Accounts at the top right.");
        else summary = L.N(stats.Owned, "{0} game you own", "{0} games you own") + "  ·  " + L.F("{0} installed", stats.Installed)
            + "  ·  " + L.F("{0} ready to install", stats.Owned - stats.Installed);

        var liveArray = new JsonArray();
        for (int i = 0; i < live.Count; i++) liveArray.Add((JsonNode)JobJson(live[i], hero: i == 0));
        var doneArray = new JsonArray();
        foreach (var j in done) doneArray.Add((JsonNode)JobJson(j, hero: false));
        var pendingArray = new JsonArray();
        foreach (var p in pending)
            pendingArray.Add((JsonNode)new JsonObject
            {
                ["id"] = p.Id, ["name"] = p.Name,
                ["cover"] = AppState.Find(p.Id) is not null ? WebFiles.Url("cover", p.Id) : null,
            });

        var linkedLogos = new JsonArray();
        foreach (var s in OwnedLibrary.Stores.Where(OwnedLibrary.Linked)) linkedLogos.Add((JsonNode)s.ToString());
        var gameLogos = new JsonArray();
        foreach (var s in OwnedLibrary.All.Keys.Where(OwnedLibrary.Linked).OrderBy(s => s)) gameLogos.Add((JsonNode)s.ToString());

        return new JsonObject
        {
            ["count"] = string.Join("  ·  ", parts),
            ["loading"] = _loadingCount > 0,
            ["canCheck"] = GameUpdater.CanCheck,
            ["checking"] = GameUpdater.Checking,
            ["idle"] = IdleText(),
            ["live"] = liveArray,
            ["done"] = doneArray,
            ["pending"] = pendingArray,
            ["linked"] = linkedLogos,
            ["games"] = new JsonObject { ["open"] = GamesOpen, ["summary"] = summary, ["logos"] = gameLogos },
            ["accounts"] = Accounts(),
            ["roots"] = Roots(),
        };
    }

    static string IdleText()
    {
        if (GameUpdater.Checking) return L.T("Checking your games for updates…");
        if (!GameUpdater.CanCheck) return L.T("Games you install show up here while they download.");
        if (GameUpdater.LastChecked is { } at) return L.F("Your games are up to date. Last checked at {0}.", at.ToLocalTime().ToString("t"));
        return L.T("Games you install or update show up here while they download.");
    }

    // 2.1.4: Steam's own library hero (3840 x 1240, what Steam's downloads page shows) before the account's wide picture.
    static string? Wide(DownloadJob j) =>
        j.Id.StartsWith("steam:") ? $"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{j.Id[6..]}/library_hero.jpg" : OwnedLibrary.Find(j.Id)?.Wide;

    static string? WideFallback(DownloadJob j) => j.Id.StartsWith("steam:") ? OwnedLibrary.Find(j.Id)?.Wide : null;

    static string Time(TimeSpan t) => t.TotalHours >= 1 ? $"{(int)t.TotalHours} h {t.Minutes} min" : t.TotalMinutes >= 1 ? $"{t.Minutes} min" : $"{t.Seconds} s";

    /// <summary>One download as DownloadsPage.JobView shows it (its words computed here, in the app's language).</summary>
    static JsonObject JobJson(DownloadJob j, bool hero)
    {
        bool liveJob = j.State is DownloadState.Downloading or DownloadState.Paused or DownloadState.Waiting;
        string tone = j.CancelRequested && j.State != DownloadState.Failed ? "bad" : j.State switch
        {
            DownloadState.Downloading => "accent",
            DownloadState.Paused when j.Direct && j.Error is not null => "bad",
            DownloadState.Paused => "partial",
            DownloadState.Waiting when j.Error is not null => "partial",
            DownloadState.Done => "good",
            DownloadState.Failed => "bad",
            _ => "unknown",
        };
        string barTone = j.State == DownloadState.Paused && j.Error is not null ? "bad" : j.State == DownloadState.Paused || j.Queued ? "partial" : "accent";

        List<string> Words(bool forHero)
        {
            var w = new List<string>();
            if (j.Total > 0) w.Add(L.F("{0} of {1}", DiskUsage.Format(j.Done), DiskUsage.Format(j.Total)));
            else if (j.Done > 0) w.Add(DiskUsage.Format(j.Done));
            if (!forHero && j.State == DownloadState.Downloading && j.Speed > 0) w.Add($"{DiskUsage.Format((long)j.Speed)}/s");
            if (!forHero && j.Remaining is { } r) w.Add(L.F("{0} left", Time(r)));
            if (j.Direct)
            {
                if (j.Queued) w.Add(L.T("starts when the download before it finishes"));
                else if (j.Preparing) w.Add(L.F("reading the file list from {0}", StoreLogos.Label(j.Store)));
                else if (j.Error is not null) w.Add(j.Error);
                else if (j.State == DownloadState.Paused) w.Add(L.T("Resume goes on where it stopped"));
                else if (j.Folder is not null && j.State != DownloadState.Done) w.Add(j.Folder);
            }
            else
            {
                if (j.State == DownloadState.Waiting) w.Add(L.T("confirm the install in the launcher"));
                if (j.State == DownloadState.Paused) w.Add(L.T("paused or waiting its turn in the launcher"));
                if (j.State == DownloadState.Failed && j.NotConfirmed) w.Add(L.T("install was not confirmed or was cancelled in the launcher"));
                else if (j.State == DownloadState.Failed && j.CancelRequested) w.Add(L.T("cancelled in the launcher"));
            }
            if (!forHero) w.Insert(0, StoreLogos.Label(j.Store));
            return w;
        }

        string? cover = j.Cover is { } c && Uri.TryCreate(c, UriKind.Absolute, out var u) && !u.IsFile ? c : j.Cover is not null ? WebFiles.Url("job", j.Id) : null;
        var o = new JsonObject
        {
            ["id"] = j.Id,
            ["name"] = j.Name,
            ["store"] = j.Store.ToString(),
            ["storeLabel"] = StoreLogos.Label(j.Store),
            ["cover"] = cover,
            ["state"] = j.State.ToString().ToLowerInvariant(),
            ["stateText"] = OwnedLibrary.StateText(j),
            ["tone"] = tone,
            ["barTone"] = barTone,
            ["fraction"] = Math.Round(j.Fraction, 4),
            ["indeterminate"] = j.State == DownloadState.Waiting && !j.Queued || j.State == DownloadState.Downloading && j.Total <= 0,
            ["percent"] = j.Total > 0 ? $"{j.Fraction * 100:0}%" : "",
            ["words"] = string.Join("  ·  ", Words(hero)),
            ["live"] = liveJob,
            ["direct"] = j.Direct,
            ["queued"] = j.Queued,
            ["cancelling"] = j.CancelRequested,
            ["error"] = j.Error is not null,
            ["canPlay"] = j.State == DownloadState.Done && AppState.Find(j.Id) is { Installing: false },
            ["canRetry"] = j.State == DownloadState.Failed && OwnedLibrary.Find(j.Id) is not null,
            ["launcherLabel"] = L.F("Open in {0}", StoreLogos.Label(j.Store)),
        };
        if (hero)
        {
            o["wide"] = Wide(j);
            o["wideFallback"] = WideFallback(j);
            o["speed"] = j.State == DownloadState.Downloading && j.Speed > 0 ? $"{DiskUsage.Format((long)j.Speed)}/s" : "—";
            o["net"] = j.State == DownloadState.Downloading && j.NetSpeed > 1024
                ? $"{j.NetSpeed * 8 / 1_000_000:0.0} Mb/s"
                : "—";
            o["left"] = j.Remaining is { } left ? Time(left) : "—";
            o["peak"] = j.Peak > 0 ? $"{DiskUsage.Format((long)j.Peak)}/s" : "—";
            double[] samples;
            lock (j.History) samples = [.. j.History];
            o["history"] = new JsonArray(samples.Select(x => (JsonNode?)Math.Round(x)).ToArray());
            o["peakValue"] = Math.Max(j.Peak, samples.DefaultIfEmpty(0).Max());
            o["span"] = Downloads.HistorySpan;
        }
        return o;
    }

    /// <summary>Asks first (a download that has data on disk), then cancels; what went wrong shows as a message (JobView.CancelAsync).</summary>
    static async Task CancelAsync(DownloadJob job)
    {
        try
        {
            if (job.State != DownloadState.Waiting || job.Store == GameStore.Steam)
            {
                string text = job.Direct
                    ? L.T("The download stops and its folder is deleted.")
                    : job.Store == GameStore.Steam
                    ? L.T("Steam closes for a moment while Hybrid Launcher deletes what was downloaded, then it opens again in the background. Other downloads pick up where they were.")
                    : L.F("{0} keeps its downloads to itself: it opens, and you cancel the install there.", StoreLogos.Label(job.Store));
                if (job.Done > 0) text += "\n\n" + L.F("{0} downloaded so far will be deleted.", DiskUsage.Format(job.Done));
                if (!await WebDialogs.ConfirmAsync(L.F("Cancel the download of {0}?", job.Name), text, L.T("Cancel download"))) return;
            }
            var message = await Downloads.CancelAsync(job);
            if (message is null) App.Window?.ShowInfo(L.F("The download of {0} was cancelled.", job.Name));
            else if (job.Store == GameStore.Steam) App.Window?.ShowError(L.T("Could not cancel the download"), message);
            else App.Window?.ShowInfo(message);
        }
        catch (Exception ex)
        {
            Log.Error("Cancel download", ex);
            App.Window?.ShowError(L.T("Could not cancel the download"), ex.Message, ex);
        }
    }

    // ---------- accounts and install folders ----------

    static JsonArray Accounts()
    {
        var list = new JsonArray();
        foreach (var store in OwnedLibrary.Stores)
        {
            OwnedLibrary.All.TryGetValue(store, out var owned);
            bool linked = OwnedLibrary.Linked(store);
            int installed = AppState.Games.Count(g => g.Store == store && !g.Installing);
            string detail = !linked ? L.T("Not linked: its games are not listed here.")
                : owned is null ? L.T("Reading…")
                : OwnedGames.InstalledOnly(store) ? L.F("{0} installed", installed) + (owned.Problem is { } xp ? $". {xp}" : "")
                : L.F("{0} owned, {1} installed", owned.Games.Count, installed) + $"  ·  {owned.Source}" + (owned.Problem is { } p ? $"  ·  {p}" : "");
            bool canSign = !OwnedGames.InstalledOnly(store);
            bool signedIn = canSign && OwnedGames.Direct(store);
            list.Add((JsonNode)new JsonObject
            {
                ["store"] = store.ToString(),
                ["label"] = StoreLogos.Label(store) + (owned?.Account is { } who ? $"  ·  {who}" : ""),
                ["linked"] = linked,
                ["detail"] = detail,
                ["canSign"] = canSign,
                ["signedIn"] = signedIn,
                ["signLabel"] = signedIn ? L.T("Sign out") : L.T("Sign in to download directly"),
                ["signTip"] = signedIn ? L.T("Hybrid Launcher forgets this account's sign-in. Games it installed stay.")
                    : L.F("Sign in to {0} in Hybrid Launcher: every game you own is listed, and Hybrid Launcher downloads and uninstalls them itself, without the launcher.", StoreLogos.Label(store)),
                ["signedLine"] = signedIn ? L.T("Signed in: Hybrid Launcher downloads and uninstalls these games itself.") : null,
            });
        }
        return list;
    }

    static JsonArray Roots()
    {
        var list = new JsonArray();
        foreach (var store in new[] { GameStore.Steam, GameStore.Epic, GameStore.Gog })
        {
            bool chosen = AppState.Settings.InstallRoots.ContainsKey(store.ToString());
            list.Add((JsonNode)new JsonObject
            {
                ["store"] = store.ToString(),
                ["label"] = StoreLogos.Label(store) + (chosen ? "" : "  ·  " + L.T("launcher's folder")),
                ["path"] = Downloads.InstallRootFor(store),
                ["chosen"] = chosen,
                ["launcherRoot"] = Downloads.LauncherRoot(store),
                ["changeTip"] = L.F("The folder {0} games downloaded by Hybrid Launcher go in (one folder per game)", StoreLogos.Label(store)),
            });
        }
        return list;
    }

    // ---------- your games ----------

    /// <summary>Every game owned on the linked launchers (hidden ones left out), for Your games; filtered in the page.</summary>
    static void PushOwned()
    {
        using var __perf = UiPerf.Scope("DownloadsFeed.Owned");
        var installed = OwnedLibrary.InstalledIds();
        var items = new JsonArray();
        var owned = OwnedLibrary.Owned().ToList();
        // Size, "runs on this PC" and Steam Deck for the filters, filled in the background (RunInfo).
        RunInfo.Ensure(owned, PushOwned);
        foreach (var g in owned)
        {
            var facts = RunInfo.FactsOf(g.Id);
            items.Add((JsonNode)new JsonObject
            {
                ["id"] = g.Id, ["name"] = g.Name, ["store"] = g.Store.ToString(),
                ["cover"] = WebFiles.Url("owned", g.Id, Core.Media.ArtOverrides.Get(g.Id, Core.Media.ArtKind.Cover) is { } art ? ((uint)art.GetHashCode()).ToString("x") : null),
                ["installed"] = installed.Contains(g.Id),
                // For the page's filters (Favorites, a collection): the same lists the library's filters use.
                ["fav"] = GameCollections.IsFavorite(g.Id),
                ["cols"] = new JsonArray(GameCollections.All.Where(c => c.Games.Contains(g.Id, StringComparer.OrdinalIgnoreCase)).Select(c => (JsonNode?)c.Id).ToArray()),
                ["sizeGb"] = facts?.SizeGb is { } sz ? Math.Round(sz, 1) : null,
                ["run"] = facts is null ? null : RunInfo.Verdict(facts.Run),
                ["deck"] = facts is null ? null : RunInfo.Deck(facts.Deck),
            });
        }
        var (factsDone, factsTotal) = RunInfo.Progress(owned);
        var collections = new JsonArray();
        foreach (var c in GameCollections.All)
            collections.Add((JsonNode)new JsonObject { ["id"] = c.Id, ["name"] = c.Name, ["color"] = WebTheme.Css(LibraryRules.CollectionColor(c.Id)) });
        var stores = new JsonArray();
        foreach (var s in OwnedLibrary.All.Keys.Where(OwnedLibrary.Linked).OrderBy(s => s))
        {
            var list = OwnedLibrary.All[s];
            stores.Add((JsonNode)new JsonObject
            {
                ["store"] = s.ToString(), ["label"] = StoreLogos.Label(s),
                ["installedOnly"] = OwnedGames.InstalledOnly(s),
                ["problem"] = list.Problem,
            });
        }
        bool anyLinked = OwnedLibrary.Stores.Any(s => s != GameStore.Xbox && OwnedLibrary.Linked(s));
        WebFeeds.Send("downloads.owned", new JsonObject { ["loaded"] = OwnedLibrary.IsLoaded, ["anyLinked"] = anyLinked, ["items"] = items, ["stores"] = stores, ["collections"] = collections, ["factsDone"] = factsDone, ["factsTotal"] = factsTotal });
    }
}
