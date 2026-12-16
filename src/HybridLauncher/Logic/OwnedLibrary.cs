using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Helpers;

namespace HybridLauncher;

/// <summary>The launcher libraries, loaded once per session and shared by the Downloads tab and the library's "not installed" filter.</summary>
public static class OwnedLibrary
{
    static readonly Dictionary<GameStore, OwnedList> Lists = [];
    static Task? _loading;

    public static event Action? Loaded;

    public static IReadOnlyDictionary<GameStore, OwnedList> All => Lists;

    /// <summary>
    /// The linked launchers' lists were read (true also when none is linked, or none answered). "Some list in" was the test
    /// before: with every launcher unlinked it never became true and the Library asked again on each redraw, in a loop
    /// (2.1-rc.3 audit). Linking or unlinking a launcher makes it false again, so the next look reads the lists anew.
    /// </summary>
    public static bool IsLoaded => _loaded;

    static bool _loaded;

    // Only the launchers Hybrid Launcher downloads from itself (1.4.0-rc.20): Xbox, Ubisoft Connect, EA app and Rockstar can only
    // install through their own app, and listed here they showed just the games already installed.
    public static readonly GameStore[] Stores = [GameStore.Steam, GameStore.Epic, GameStore.Gog];

    public static bool Linked(GameStore store) => store switch
    {
        GameStore.Steam => AppState.Settings.Accounts.Steam,
        GameStore.Epic => AppState.Settings.Accounts.Epic,
        GameStore.Gog => AppState.Settings.Accounts.Gog,
        GameStore.Ubisoft => AppState.Settings.Accounts.Ubisoft,
        GameStore.Ea => AppState.Settings.Accounts.Ea,
        GameStore.Rockstar => AppState.Settings.Accounts.Rockstar,
        _ => AppState.Settings.Accounts.Xbox,
    };

    public static void SetLinked(GameStore store, bool on)
    {
        var a = AppState.Settings.Accounts;
        if (Linked(store) != on) _loaded = false;
        switch (store)
        {
            case GameStore.Steam: a.Steam = on; break;
            case GameStore.Epic: a.Epic = on; break;
            case GameStore.Gog: a.Gog = on; break;
            case GameStore.Ubisoft: a.Ubisoft = on; break;
            case GameStore.Ea: a.Ea = on; break;
            case GameStore.Rockstar: a.Rockstar = on; break;
            default: a.Xbox = on; break;
        }
    }

    /// <summary>
    /// A launcher whose library cannot be read (Xbox, Ubisoft Connect, EA app, Rockstar): its installed games, as owned games
    /// with the cover the Library already found, so they show under its chip like any other launcher's.
    /// </summary>
    static async Task<OwnedList> InstalledOnlyAsync(OwnedList list)
    {
        var games = new List<OwnedGame>();
        foreach (var g in AppState.Games.Where(g => g.Store == list.Store && !g.Installing && !g.NotInstalled).ToList())
        {
            string? cover = null;
            try { cover = AppState.Settings.Games.TryGetValue(g.Id, out var gs) && gs.CustomCover is { } c && File.Exists(c) ? c : await HybridLauncher.Core.Media.GameInfo.GetCoverAsync(g); }
            catch { }
            games.Add(new OwnedGame(g.Store, g.Id, g.Title, cover, null, "", null));
        }
        return list with { Games = games };
    }

    /// <summary>Loads every linked launcher's list (once; again with <paramref name="force"/>).</summary>
    public static Task LoadAsync(bool force = false)
    {
        if (!force && (_loading is { IsCompleted: false } || IsLoaded)) return _loading ?? Task.CompletedTask;
        _loading = LoadCore();
        return _loading;
    }

    static async Task LoadCore()
    {
        var accounts = AppState.Settings.Accounts;
        var tasks = Stores.Where(Linked).Select(s => OwnedGames.LoadAsync(s, accounts, CancellationToken.None)).ToList();
        var results = await Task.WhenAll(tasks);
        for (int i = 0; i < results.Length; i++)
            if (OwnedGames.InstalledOnly(results[i].Store)) results[i] = await InstalledOnlyAsync(results[i]);
        if (TestOwnedCount() is int fake and > 0)
        {
            // Self-test only: a Steam library of that many games (issue 9 had 15,000), names and ids that match no real game.
            var games = Enumerable.Range(0, fake).Select(i => new OwnedGame(GameStore.Steam, $"steam:{90_000_000 + i}", $"Test game {i:00000}", null, null, "", null)).ToList();
            results = [.. results.Where(r => r.Store != GameStore.Steam), new OwnedList(GameStore.Steam, games, "test")];
        }
        Lists.Clear();
        foreach (var r in results) Lists[r.Store] = r;
        var byId = new Dictionary<string, OwnedGame>(StringComparer.OrdinalIgnoreCase);
        foreach (var r in results)
            foreach (var g in r.Games) byId.TryAdd(g.Id, g);
        _byId = byId;
        _version++;
        _loaded = true;
        Loaded?.Invoke();
    }

    /// <summary>HL_TEST_OWNED=&lt;count&gt;, honoured only with a scratch data folder (HL_DATA): the self-test's big library.</summary>
    static int? TestOwnedCount() =>
        !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HL_DATA")) && int.TryParse(Environment.GetEnvironmentVariable("HL_TEST_OWNED"), out var n) ? Math.Clamp(n, 0, 50_000) : null;

    /// <summary>Every owned game of the linked launchers (hidden ones left out).</summary>
    public static IEnumerable<OwnedGame> Owned() =>
        Lists.Values.Where(l => Linked(l.Store)).SelectMany(l => l.Games).Where(g => !AppState.Settings.HiddenGames.Contains(g.Id));

    // Every owned game by id, and the lists' version (2.1.2: a Steam library of 15,000 games was searched one by one and sorted
    // by name again on every call, many times per redraw).
    static Dictionary<string, OwnedGame> _byId = new(StringComparer.OrdinalIgnoreCase);
    static int _version;
    static (int Version, string Key, List<OwnedGame> Games)? _sorted;

    public static OwnedGame? Find(string id) => _byId.GetValueOrDefault(id);

    /// <summary>Owned games of linked launchers that are not installed (nor hidden), name order.</summary>
    public static List<OwnedGame> NotInstalled()
    {
        // The name order is kept while the lists, the launchers linked and the hidden games stay the same.
        var hidden = AppState.Settings.HiddenGames;
        var hash = new HashCode();
        foreach (var id in hidden.Order(StringComparer.OrdinalIgnoreCase)) hash.Add(id, StringComparer.OrdinalIgnoreCase);
        var key = $"{string.Join(",", Lists.Keys.Where(Linked).Order())}|{hidden.Count}|{hash.ToHashCode()}|{System.Globalization.CultureInfo.CurrentCulture.Name}";
        if (_sorted is not { } s || s.Version != _version || s.Key != key)
        {
            s = (_version, key, Owned().OrderBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase).ToList());
            _sorted = s;
        }
        var installed = InstalledIds();
        return s.Games.Where(g => !installed.Contains(g.Id)).ToList();
    }

    public static HashSet<string> InstalledIds() =>
        AppState.Games.Where(g => !g.Installing && !g.NotInstalled).Select(g => g.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);

    /// <summary>The page-only game of an owned one: Download in place of Play, store art and overview, no folder.</summary>
    public static Game AsGame(OwnedGame g) => new()
    {
        Id = g.Id,
        Name = g.Name,
        Store = g.Store,
        InstallDir = "",
        SteamAppId = g.Store == GameStore.Steam && g.Id.StartsWith("steam:", StringComparison.OrdinalIgnoreCase) ? g.Id[6..] : null,
        // The Epic link carries the game's namespace, where its achievements live (EpicStats.NamespaceOf).
        EpicLaunchUri = g is { Store: GameStore.Epic, Namespace: { } ns, CatalogItemId: { } cat } && g.Id.StartsWith("epic:", StringComparison.Ordinal)
            ? $"com.epicgames.launcher://apps/{Uri.EscapeDataString(ns)}%3A{Uri.EscapeDataString(cat)}%3A{Uri.EscapeDataString(g.Id[5..])}?action=launch&silent=true" : null,
        NotInstalled = true,
    };

    /// <summary>Opens the game's page: the installed game when it is on this PC, its Download page otherwise.</summary>
    public static void Open(OwnedGame g)
    {
        if (AppState.Find(g.Id) is null) AppState.AddOwned(AsGame(g));
        App.Window?.OpenGame(g.Id);
    }

    /// <summary>
    /// Installs a game: Hybrid Launcher downloads it itself when its account is signed in (into the install folder of Downloads →
    /// Accounts), else the launcher's own install page opens and Hybrid Launcher follows it.
    /// </summary>
    public static async void Install(OwnedGame game, Action? started = null)
    {
        try
        {
            if (OwnedGames.Direct(game.Store))
            {
                // Steam's install window first: where it goes and the space it needs. A folder in Program Files asks Windows once
                // for the right to write; the progress then shows on the game's page and in Downloads (no message on top).
                if (await InstallDialog.ShowAsync(game)) started?.Invoke();
                return;
            }
            Downloads.Start(game);
            App.Window?.ShowInfo(L.F("{0} opened the install of {1}. Confirm there; the progress shows in Downloads.", StoreLogos.Label(game.Store), game.Name));
            started?.Invoke();
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not open the launcher"), ex.Message, ex); }
    }

    /// <summary>A download's state in a few words, the same on the covers, the Downloads tab and the game's page.</summary>
    public static string StateText(DownloadJob j) => j.CancelRequested && j.State != DownloadState.Failed ? L.T("Cancelling…") : j.State switch
    {
        DownloadState.Downloading when j.Checking => L.F("Checking files ({0} of {1})", j.Checked, j.CheckTotal),
        DownloadState.Downloading when j.IsVerify => L.T("Repairing"),
        DownloadState.Downloading when j.IsUpdate => L.T("Updating"),
        DownloadState.Downloading => L.T("Downloading"),
        DownloadState.Waiting when j.Queued => L.T("Queued"),
        DownloadState.Waiting when j.Direct && j.Error is not null => L.T("Reconnecting"),
        DownloadState.Waiting when j.Direct && j.IsVerify => L.T("Reading the file list"),
        DownloadState.Waiting when j.Direct && j.IsUpdate => L.T("Preparing the update"),
        DownloadState.Waiting when j.Direct => L.T("Preparing"),
        DownloadState.Waiting => L.T("Waiting for the launcher"),
        DownloadState.Paused when j.Direct => j.Error is null ? L.T("Paused") : L.T("Stopped by an error"),
        DownloadState.Paused => L.T("Paused or queued"),
        DownloadState.Done when j.IsVerify => j.Repaired > 0 ? L.N(j.Repaired, "Verified: {0} file repaired", "Verified: {0} files repaired") : L.T("Verified: every file is fine"),
        DownloadState.Done when j.IsUpdate => L.T("Updated"),
        DownloadState.Done => L.T("Installed"),
        DownloadState.Failed when j.NotConfirmed => L.T("Not confirmed"),
        _ => j.CancelRequested ? L.T("Cancelled") : L.T("Stopped"),
    };
}
