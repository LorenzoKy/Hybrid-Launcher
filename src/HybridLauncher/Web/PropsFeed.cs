using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Media;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// A game's Properties and its Artwork window on the web (GamePage.Menu's Properties, Controls/ArtworkDialog). The page asks
/// "props.get" { id } for the pages and rows, runs a row with "props.do" { id, action, arg }; the artwork window reads
/// "art.state", "art.assets", "art.search" and changes pictures with "art.do". Thumbnails and pictures are served by WebFiles
/// ("sgdb" for SteamGridDB thumbnails, "art" for the game's picture of a kind).
/// </summary>
internal static class PropsFeed
{
    public static void Register()
    {
        WebBridge.On("props.get", a => Task.FromResult<JsonNode?>(Props(WebBridge.Str(a, "id"))));
        WebBridge.On("props.do", async a => await DoAsync(WebBridge.Str(a, "id"), WebBridge.Str(a, "action"), WebBridge.Str(a, "arg")));
        WebBridge.On("props.pageInfo", a => Task.FromResult<JsonNode?>(PageInfo(WebBridge.Str(a, "id"))));
        WebBridge.On("props.pageSearch", async a => await PageSearchAsync(WebBridge.Str(a, "q")));
        WebBridge.On("props.pageSave", a => { PageSave(WebBridge.Str(a, "id"), WebBridge.Str(a, "appId"), WebBridge.Str(a, "name")); return Task.FromResult<JsonNode?>(new JsonObject { ["ok"] = true }); });
        WebBridge.On("art.state", async a => await ArtStateAsync(WebBridge.Str(a, "id")));
        WebBridge.On("art.assets", async a => await AssetsAsync(WebBridge.Str(a, "id"), WebBridge.Str(a, "kind"), (int)WebBridge.Num(a, "page"), WebBridge.Str(a, "types")));
        WebBridge.On("art.search", async a => await SearchAsync(WebBridge.Str(a, "text")));
        WebBridge.On("art.do", async a => await ArtDoAsync(WebBridge.Str(a, "id"), WebBridge.Str(a, "action"), WebBridge.Str(a, "kind"), a["files"] is JsonArray { Count: > 0 } dropped ? (string?)dropped[0] ?? "" : WebBridge.Str(a, "arg")));
        ArtOverrides.Changed += (id, _) => WebHost.Post("artChanged", new JsonObject { ["id"] = id });
    }

    /// <summary>Opens a game's Properties on the web page (the game menu's entry, the gear).</summary>
    public static void Show(string id, string page = "general") => WebHost.Post("props.show", new JsonObject { ["id"] = id, ["page"] = page });

    static Game? Find(string id) => AppState.FindAny(id);

    static JsonObject Row(string title, string detail, JsonObject control) => new() { ["title"] = title, ["detail"] = detail, ["control"] = control };
    static JsonObject Button(string label, string action, string arg = "", bool danger = false, bool enabled = true) =>
        new() { ["kind"] = "button", ["label"] = label, ["action"] = action, ["arg"] = arg, ["danger"] = danger, ["enabled"] = enabled };
    static JsonObject Switch(bool on, string action, bool enabled = true) => new() { ["kind"] = "switch", ["on"] = on, ["action"] = action, ["enabled"] = enabled };
    static JsonObject Slider(int value, int min, int max, string unit, string action, bool enabled = true) =>
        new() { ["kind"] = "slider", ["value"] = value, ["min"] = min, ["max"] = max, ["unit"] = unit, ["action"] = action, ["enabled"] = enabled };
    static JsonObject ComboCtl(string value, (string Value, string Label)[] options, string action, bool enabled = true)
    {
        var arr = new JsonArray();
        foreach (var (v, l) in options) arr.Add((JsonNode)new JsonObject { ["value"] = v, ["label"] = l });
        return new JsonObject { ["kind"] = "combo", ["value"] = value, ["options"] = arr, ["action"] = action, ["enabled"] = enabled };
    }
    static JsonObject Heading(string text) => new() { ["heading"] = text };
    static JsonObject Note(string text) => new() { ["note"] = text };

    static JsonNode? Props(string id)
    {
        if (Find(id) is not { } game) return null;
        var s = AppState.Settings.For(game.Id);
        var pages = new JsonArray();
        void Page(string pid, string title, JsonArray items) => pages.Add((JsonNode)new JsonObject { ["id"] = pid, ["title"] = title, ["items"] = items });

        // General — ordered cleanly: Launch & shortcuts → Display & visuals → Store & metadata
        var general = new JsonArray();
        if (!game.NotInstalled)
        {
            bool running = GameSessions.IsActive(game.Id);
            bool globalBri = AppState.Settings.AutoBrightness;
            int globalPct = Math.Clamp(AppState.Settings.GameBrightness, 0, 100);

            general.Add((JsonNode)Heading(L.T("Launch & shortcuts")));
            bool canPass = GameLauncher.SupportsArgs(game);
            general.Add((JsonNode)Note(canPass
                ? L.T("Optional command-line arguments passed when launching this game.")
                : L.T("Xbox / Game Pass games cannot receive launch arguments.")));
            general.Add((JsonNode)new JsonObject { ["input"] = s.LaunchArgs ?? "", ["placeholder"] = L.T("Launch arguments, e.g. -dx12 -skipintro"), ["action"] = "args", ["enabled"] = canPass });
            general.Add((JsonNode)Row(L.T("Show on launch bar"), L.T("Quick-edit launch arguments right beside Play."), Switch(s.LaunchArgsInBar, "argsInBar")));
            general.Add((JsonNode)Row(L.T("Desktop shortcut"), L.T("Launches through Hybrid Launcher with Smart HDR, playtime and Stop."), Button(L.T("Create"), "shortcut")));

            general.Add((JsonNode)Heading(L.T("Display & visuals")));
            general.Add((JsonNode)Row(L.T("Smart HDR"), L.T("Turns Windows HDR on when the game starts and off when it closes."), Switch(s.SmartHdr, "hdr", !running)));

            if (globalBri)
            {
                string mode = s.AutoBrightnessOverride switch { true => "custom", false => "off", _ => "global" };
                general.Add((JsonNode)Row(
                    L.T("Auto SDR brightness"),
                    s.SmartHdr ? L.T("Skipped while Smart HDR is active.") : L.F("Global setting is on ({0}%). Override for this game if needed.", globalPct),
                    ComboCtl(mode, [
                        ("global", L.F("Global ({0}%)", globalPct)),
                        ("custom", L.T("Custom level")),
                        ("off", L.T("Off for this game")),
                    ], "autoBrightnessMode", !running && !s.SmartHdr)));
                if (mode == "custom" && !s.SmartHdr)
                {
                    general.Add((JsonNode)Row(
                        L.T("Game brightness"),
                        L.T("Applied in SDR while running; previous brightness is restored on exit."),
                        Slider(Math.Clamp(s.GameBrightness, 0, 100), 0, 100, "%", "brightness", !running)));
                }
            }
            else
            {
                bool on = s.AutoBrightnessOverride ?? s.AutoBrightness;
                general.Add((JsonNode)Row(
                    L.T("Auto SDR brightness"),
                    s.SmartHdr ? L.T("Skipped while Smart HDR is active.") : L.T("Sets SDR monitor brightness on launch and restores it on exit."),
                    Switch(on, "autoBrightness", !running && !s.SmartHdr)));
                if (on && !s.SmartHdr)
                {
                    general.Add((JsonNode)Row(
                        L.T("Game brightness"),
                        L.T("Applied in SDR while running; previous brightness is restored on exit."),
                        Slider(Math.Clamp(s.GameBrightness, 0, 100), 0, 100, "%", "brightness", !running)));
                }
            }
        }
        general.Add((JsonNode)Heading(L.T("Store & metadata")));
        general.Add((JsonNode)Row(L.T("Matched store page"), L.T("Source for artwork, overview and wiki. Pick another if the match is wrong."), Button(L.T("Choose…"), "choosePage")));
        Page("general", L.T("General"), general);

        // Installed files
        if (!game.NotInstalled)
        {
            var files = new JsonArray();
            var exeDir = GameScanner.TargetDir(game, s) ?? game.InstallDir;
            files.Add((JsonNode)Heading(L.T("Installation")));
            files.Add((JsonNode)Note(L.F("Size of installation: {0}", s.SizeBytes is { } b ? DiskUsage.Format(b) : "…")));
            files.Add((JsonNode)Row(L.T("Game folder"), exeDir, Button(L.T("Browse…"), "open", exeDir)));
            if (!string.Equals(Path.TrimEndingDirectorySeparator(exeDir), Path.TrimEndingDirectorySeparator(game.InstallDir), StringComparison.OrdinalIgnoreCase))
                files.Add((JsonNode)Row(L.T("Install folder"), game.InstallDir, Button(L.T("Browse…"), "open", game.InstallDir)));
            files.Add((JsonNode)Heading(L.T("Executable")));
            var exe = GameScanner.EffectiveExe(game, s);
            files.Add((JsonNode)Row(exe is null ? L.T("No exe found") : Path.GetFileName(exe), (exe ?? "") + "\n" + L.T("The exe that starts the game; mods go next to it."), Button(L.T("Change…"), "changeExe")));
            if (s.ExeOverride is not null) files.Add((JsonNode)Row(L.T("Use the detected exe"), "", Button(L.T("Use the detected exe"), "resetExe")));
            Page("files", L.T("Installed files"), files);
        }

        // Library
        var library = new JsonArray();
        if (!game.NotInstalled)
        {
            library.Add((JsonNode)Heading(L.T("Visibility & pinning")));
            library.Add((JsonNode)Row(L.T("Favorite"), L.T("Favorite games sit at the top of the list."), Switch(AppState.IsPinned(game.Id), "fav")));
            library.Add((JsonNode)Row(L.T("Hide from the list"), L.T("Show it again from Settings."), Button(L.T("Hide"), "hide")));
        }
        library.Add((JsonNode)Heading(L.T("Details")));
        library.Add((JsonNode)Row(L.T("Store"), game.StoreLabel, new JsonObject { ["kind"] = "none" }));
        library.Add((JsonNode)ArtRow(game));
        Page("library", L.T("Library"), library);

        // Customization
        // The artwork picker is drawn at the top of this page by the page itself (components/Artwork.tsx).
        var custom = new JsonArray { (JsonNode)Heading(L.T("Page parts")),
            (JsonNode)Note(L.T("The parts of the banner and the launch bar shown for this game. Parts hidden for every game are changed in Settings.")) };
        foreach (var (key, label) in PageParts.All)
        {
            bool everywhere = PageParts.HiddenEverywhere(AppState.Settings, key);
            custom.Add((JsonNode)Row(L.T(label), everywhere ? L.T("(hidden in every game)") : "", Switch(!everywhere && !s.HiddenPageParts.Contains(key), "part:" + key, !everywhere)));
        }
        custom.Add((JsonNode)new JsonObject { ["link"] = L.T("Customize tabs & Home cards…"), ["action"] = "customizeLayout" });
        custom.Add((JsonNode)new JsonObject { ["link"] = L.T("Choose for every game…"), ["action"] = "partsEverywhere" });
        Page("custom", L.T("Customization"), custom);

        return new JsonObject { ["id"] = game.Id, ["title"] = game.Title, ["pages"] = pages, ["close"] = L.T("Close (Esc)") };
    }

    static JsonObject ArtRow(Game game)
    {
        int own = new[] { ArtKind.Cover, ArtKind.Banner, ArtKind.Logo, ArtKind.Icon }.Count(k => ArtOverrides.Get(game.Id, k) is not null);
        return Row(L.T("Artwork"), own == 0
            ? L.T("The cover, banner, logo and icon come from the store. Pick others from SteamGridDB or your own pictures.")
            : L.N(own, "{0} picture of your own. Change them from SteamGridDB or your own files.", "{0} pictures of your own. Change them from SteamGridDB or your own files."),
            Button(L.T("Edit artwork…"), "artwork"));
    }

    static async Task<JsonNode?> DoAsync(string id, string action, string arg)
    {
        if (Find(id) is not { } game) return null;
        var s = AppState.Settings.For(game.Id);
        try
        {
            switch (action)
            {
                case "hdr":
                    s.SmartHdr = arg == "1";
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                case "autoBrightness":
                {
                    bool on = arg == "1";
                    s.AutoBrightness = on;
                    s.AutoBrightnessOverride = on ? true : false;
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                }
                case "autoBrightnessMode":
                    s.AutoBrightnessOverride = arg switch
                    {
                        "custom" => true,
                        "off" => false,
                        _ => null,
                    };
                    if (arg == "custom") s.AutoBrightness = true;
                    else if (arg == "off") s.AutoBrightness = false;
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                case "brightness":
                    if (int.TryParse(arg, out var pct))
                    {
                        s.GameBrightness = Math.Clamp(pct, 0, 100);
                        SettingsStore.Save();
                    }
                    break;
                case "shortcut":
                {
                    bool existed = Shortcuts.Exists(game);
                    await Shortcuts.CreateDesktopAsync(game, s);
                    App.Window?.ShowInfo(existed ? L.F("The desktop shortcut for {0} was updated.", game.Title)
                        : L.F("{0} is on the desktop: the shortcut starts it through Hybrid Launcher.", game.Title));
                    break;
                }
                case "args":
                    s.LaunchArgs = arg.Trim();
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                case "argsInBar":
                    s.LaunchArgsInBar = arg == "1";
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                case "open":
                    if (arg.Length > 0) GameLauncher.OpenFolder(arg);
                    break;
                case "changeExe":
                    if (s.Install is not null) { App.Window?.ShowError(L.T("Uninstall OptiScaler first"), L.T("It is installed next to the current exe. Remove it, change the exe, then install again.")); break; }
                    if (App.Window is not null && await Pickers.PickExeAsync(App.Window) is { } exe) { s.ExeOverride = exe; SettingsStore.Save(); GameFeed.Changed(); }
                    break;
                case "resetExe":
                    if (s.Install is not null) { App.Window?.ShowError(L.T("Uninstall OptiScaler first"), L.T("It is installed next to the current exe.")); break; }
                    s.ExeOverride = null;
                    SettingsStore.Save();
                    GameFeed.Changed();
                    break;
                case "fav":
                    AppState.SetPinned(game.Id, arg == "1");
                    break;
                case "hide":
                    AppState.Settings.HiddenGames.Add(game.Id);
                    SettingsStore.Save();
                    App.Window?.RefreshList();
                    App.Window?.RefreshLibrary();
                    App.Window?.ShowInfo(L.F("{0} is hidden. Show it again from Settings.", game.Title));
                    break;
                case "partsEverywhere":
                    App.Window?.OpenSettings("appearance");
                    break;
                case "choosePage":
                    break;
                default:
                    if (action.StartsWith("part:", StringComparison.Ordinal))
                    {
                        var key = action[5..];
                        if (arg == "1") s.HiddenPageParts.Remove(key); else s.HiddenPageParts.Add(key);
                        SettingsStore.Save();
                        GameFeed.Changed();
                    }
                    break;
            }
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
        return Props(id);
    }

    static JsonObject? PageInfo(string id)
    {
        if (Find(id) is not { } g) return null;
        var s = AppState.Settings.For(g.Id);
        return new JsonObject
        {
            ["id"] = g.Id,
            ["title"] = g.Title,
            ["autoName"] = GameNames.PlainOrClean(g.Name),
            ["current"] = string.IsNullOrWhiteSpace(s.PageAppId) ? "auto" : s.PageAppId,
            ["pageName"] = s.PageName ?? "",
        };
    }

    static async Task<JsonNode?> PageSearchAsync(string q)
    {
        var arr = new JsonArray();
        var text = q.Trim();
        if (text.Length == 0) return new JsonObject { ["hits"] = arr, ["empty"] = true };
        try
        {
            var hits = await GameInfo.SearchStoreAsync(text, CancellationToken.None);
            foreach (var h in hits)
                arr.Add((JsonNode)new JsonObject { ["id"] = h.Id, ["name"] = h.Name, ["detail"] = L.F("Steam app {0}", h.Id), ["image"] = h.Image });
            return new JsonObject { ["hits"] = arr, ["empty"] = hits.Count == 0 };
        }
        catch (Exception ex)
        {
            return new JsonObject { ["hits"] = arr, ["error"] = ex.Message };
        }
    }

    static void PageSave(string id, string appId, string name)
    {
        if (Find(id) is not { } game) return;
        var s = AppState.Settings.For(game.Id);
        s.PageAppId = appId == "auto" ? null : appId;
        var trimmed = name.Trim();
        s.PageName = trimmed.Length == 0 ? null : trimmed;
        SettingsStore.Save();
        LibraryFeed.ForgetCover(game.Id);
        GameFeed.ForgetArt(game.Id);
        GameFeed.Shown(game.Id);
        WebHost.Post("artChanged", new JsonObject { ["id"] = game.Id });
    }

    // ---------- artwork ----------

    static readonly (ArtKind Kind, string Name, string Hint, string Glyph)[] Kinds =
    [
        (ArtKind.Cover, "Cover", "The library tile (portrait, 2:3)", ""),
        (ArtKind.Banner, "Banner", "The wide picture at the top of the game's page", ""),
        (ArtKind.Logo, "Logo", "The title drawn on the banner", ""),
        (ArtKind.Icon, "Icon", "The small picture in the game list", ""),
    ];

    static async Task<string?> StoreArtAsync(Game game, ArtKind k, CancellationToken ct)
    {
        try
        {
            return k switch
            {
                ArtKind.Cover => await GameInfo.GetCoverAsync(game, ct),
                ArtKind.Banner => (await GameInfo.GetAsync(game, ct)).HeroImage,
                ArtKind.Logo => (await GameInfo.GetAsync(game, ct)).LogoImage,
                _ => game.IconPath is { } icon && Path.GetExtension(icon).ToLowerInvariant() is ".png" or ".jpg" or ".jpeg" or ".ico" or ".webp" ? icon : null,
            };
        }
        catch { return null; }
    }

    /// <summary>The file shown for a kind now: the user's pick or the store's (WebFiles "art").</summary>
    public static async Task<string?> ArtFileAsync(string id, string kind)
    {
        if (Find(id) is not { } game) return null;
        if (kind.Equals("AnimatedCover", StringComparison.OrdinalIgnoreCase))
            return ArtOverrides.GetAnimatedCover(game.Id);
        if (!Enum.TryParse<ArtKind>(kind, out var k)) return null;
        var path = ArtOverrides.Get(game.Id, k) ?? await StoreArtAsync(game, k, CancellationToken.None);
        if (path is null) return null;
        if (Uri.TryCreate(path, UriKind.Absolute, out var u) && u.IsFile) path = u.LocalPath;
        return File.Exists(path) ? path : null;
    }

    static readonly Dictionary<string, SgdbGame?> Matches = new(StringComparer.OrdinalIgnoreCase);

    static async Task<JsonNode?> ArtStateAsync(string id)
    {
        if (Find(id) is not { } game) return null;
        var kinds = new JsonArray();
        long v = DateTime.UtcNow.Ticks;
        foreach (var (kind, name, hint, glyph) in Kinds)
        {
            var over = ArtOverrides.Get(game.Id, kind);
            bool mine = over is not null;
            string? sizeText = null;
            if (over is not null && File.Exists(over))
            {
                try
                {
                    long len = new FileInfo(over).Length;
                    sizeText = len >= 1024 * 1024 ? $"{len / (1024.0 * 1024.0):0.#} MB" : $"{Math.Max(1, len / 1024)} KB";
                }
                catch { }
            }
            string srcUrl = WebFiles.CoverVideoUrl(over)
                ?? ($"https://{WebHost.FilesHost}/art/{Uri.EscapeDataString(game.Id)}?k={kind}&v={v}"
                    + (over is not null && over.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) ? "&ext=.webm" : ""));
            kinds.Add((JsonNode)new JsonObject
            {
                ["kind"] = kind.ToString(),
                ["name"] = L.T(name),
                ["hint"] = L.T(hint),
                ["glyph"] = glyph,
                ["mine"] = mine,
                ["source"] = mine ? L.T("Your pick") : L.T("From the store"),
                ["size"] = sizeText,
                ["pick"] = mine && SettingsOf(game)?.SgdbPicks.TryGetValue(kind.ToString(), out var pickId) == true ? pickId : null,
                ["src"] = srcUrl,
            });
        }
        string match = "";
        if (SteamGridDb.HasKey && Matches.TryGetValue(game.Id, out var m) && m is not null)
            match = m.Year is { } y ? $"{m.Name} ({y})" : m.Name;
        var animOver = ArtOverrides.GetAnimatedCover(game.Id);
        string? animSrc = animOver is null ? null : (WebFiles.CoverVideoUrl(animOver)
            ?? ($"https://{WebHost.FilesHost}/art/{Uri.EscapeDataString(game.Id)}?k=AnimatedCover&v={v}"
                + (animOver.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) ? "&ext=.webm" : "")));
        var gs = SettingsOf(game);
        return new JsonObject
        {
            ["title"] = game.Title,
            ["kinds"] = kinds,
            ["animatedCover"] = new JsonObject
            {
                ["has"] = animOver is not null,
                ["src"] = animSrc,
                ["only"] = gs?.AnimatedCoverOnly == true,
                ["pick"] = animOver is not null && gs?.SgdbPicks.TryGetValue("AnimatedCover", out var animPick) == true ? animPick : null,
            },
            ["hasKey"] = SteamGridDb.HasKey,
            ["match"] = match,
            ["keyPage"] = SteamGridDb.KeyPage,
            ["words"] = new JsonObject
            {
                ["artwork"] = L.T("Artwork"), ["done"] = L.T("Done"), ["chooseFile"] = L.T("Choose a file…"), ["useStore"] = L.T("Use the store's"),
                ["fromSgdb"] = L.T("From SteamGridDB"), ["community"] = L.T("Pictures by the SteamGridDB community."), ["changeKey"] = L.T("Change the SteamGridDB key"),
                ["search"] = L.T("Search another game"), ["searchTip"] = L.T("Not this game? Search SteamGridDB"), ["keyBox"] = L.T("Paste your SteamGridDB API key"),
                ["saveKey"] = L.T("Save key"), ["getKey"] = L.T("Get a free key"), ["more"] = L.T("Loading more pictures…"),
                ["keyText"] = L.T("SteamGridDB shares thousands of covers, banners, logos and icons made by its community. It asks for a free API key of your own: sign in on steamgriddb.com, open Preferences → API, and paste the key here. It stays on this PC."),
                ["drop"] = L.T("Or drop a picture on the preview."),
                ["sgdb"] = L.T("SteamGridDB"), ["matched"] = L.T("Matched to {0}"), ["notThis"] = L.T("Not this game?"), ["cancel"] = L.T("Cancel"),
                ["choose"] = L.T("Click to choose a picture, or drop one here"), ["dropNow"] = L.T("Drop to use this picture"), ["useDefault"] = L.T("Use the default picture"),
                ["noResults"] = L.T("No pictures of this kind on SteamGridDB yet."), ["retry"] = L.T("Try again"), ["applied"] = L.T("Artwork updated"),
                ["animated"] = L.T("Animated"), ["close"] = L.T("Close"),
            },
        };
    }

    static GameSettings? SettingsOf(Game game) => AppState.Settings.Games.TryGetValue(game.Id, out var gs) ? gs : null;

    static void SetPick(Game game, ArtKind k, long? assetId)
    {
        var gs = SettingsOf(game);
        if (gs is null) return;
        if (assetId is { } a) gs.SgdbPicks[k.ToString()] = a; else gs.SgdbPicks.Remove(k.ToString());
        SettingsStore.Save();
    }

    static async Task<SgdbGame?> MatchAsync(Game game)
    {
        if (Matches.TryGetValue(game.Id, out var known) && known is not null) return known;
        bool chosen = AppState.Settings.Games.TryGetValue(game.Id, out var pgs) && pgs.SgdbGameId is not null;
        string? steamAppId = chosen ? null : await GameInfo.SteamAppIdAsync(game, CancellationToken.None);
        var m = await SteamGridDb.FindAsync(game, steamAppId);
        if (m is not null) { Matches[game.Id] = m; SteamGridDb.Prefetch(m.Id); }
        return m;
    }

    static async Task<JsonNode?> AssetsAsync(string id, string kind, int page, string types = "static")
    {
        if (Find(id) is not { } game || !Enum.TryParse<ArtKind>(kind, out var k)) return null;
        try
        {
            if (!SteamGridDb.HasKey) return new JsonObject { ["needKey"] = true };
            var m = await MatchAsync(game);
            if (m is null) return new JsonObject { ["noMatch"] = true, ["status"] = L.T("SteamGridDB has no game by this name. Search for it.") };
            var assets = await SteamGridDb.AssetsAsync(m.Id, k, page, types: string.IsNullOrEmpty(types) ? "static" : types);
            var list = new JsonArray();
            foreach (var a in assets)
                list.Add((JsonNode)new JsonObject
                {
                    ["id"] = a.Id,
                    ["url"] = a.Url,
                    ["w"] = a.Width,
                    ["h"] = a.Height,
                    ["thumb"] = $"https://{WebHost.FilesHost}/sgdb/x?u={Uri.EscapeDataString(a.Thumb)}",
                    ["tip"] = a.Author is { } by ? L.F("{0} × {1}, by {2}", a.Width, a.Height, by) : $"{a.Width} × {a.Height}",
                    ["author"] = a.Author is { } au ? L.F("by {0}", au) : null,
                    ["animated"] = a.Animated,
                    ["isVideo"] = a.Thumb.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) || a.Url.EndsWith(".webm", StringComparison.OrdinalIgnoreCase),
                });
            return new JsonObject
            {
                ["assets"] = list,
                ["more"] = assets.Count >= 50,
                ["match"] = m.Year is { } y ? $"{m.Name} ({y})" : m.Name,
            };
        }
        catch (SteamGridDb.KeyRefusedException) { return new JsonObject { ["needKey"] = true, ["status"] = L.T("SteamGridDB refused the key. Paste it again.") }; }
        catch (Exception ex)
        {
            Log.Warn($"SteamGridDB for {game.Name}: {ex.Message}");
            return new JsonObject { ["status"] = L.F("SteamGridDB could not be reached: {0}", ex.Message) };
        }
    }

    static async Task<JsonNode?> SearchAsync(string text)
    {
        if (text.Trim().Length < 2) return new JsonArray();
        try
        {
            var found = await SteamGridDb.SearchAsync(text.Trim());
            return new JsonArray(found.Take(12).Select(g => (JsonNode)new JsonObject { ["id"] = g.Id, ["name"] = g.Year is { } y ? $"{g.Name} ({y})" : g.Name, ["plain"] = g.Name }).ToArray());
        }
        catch { return new JsonArray(); }
    }

    static async Task<JsonNode?> ArtDoAsync(string id, string action, string kind, string arg)
    {
        if (Find(id) is not { } game) return null;
        Enum.TryParse<ArtKind>(kind, out var k);
        try
        {
            switch (action)
            {
                case "coverMode":
                {
                    if (!AppState.Settings.Games.TryGetValue(game.Id, out var gs)) AppState.Settings.Games[game.Id] = gs = new GameSettings();
                    gs.AnimatedCoverOnly = arg == "only";
                    SettingsStore.Save();
                    LibraryFeed.ForgetCover(game.Id);
                    WebHost.Post("artChanged", new JsonObject { ["id"] = game.Id });
                    break;
                }
                case "useAnim":
                {
                    var bar = arg.IndexOf('|');
                    long? assetId = bar > 0 && long.TryParse(arg[..bar], out var aid) ? aid : null;
                    var file = await SteamGridDb.DownloadAsync(game.Id, ArtKind.Cover, bar > 0 ? arg[(bar + 1)..] : arg);
                    ArtOverrides.SetAnimatedCover(game.Id, file);
                    var gs = AppState.Settings.For(game.Id);
                    if (assetId is { } a) gs.SgdbPicks["AnimatedCover"] = a; else gs.SgdbPicks.Remove("AnimatedCover");
                    SettingsStore.Save();
                    LibraryFeed.ForgetCover(game.Id);
                    break;
                }
                case "saveWebmAnim":
                {
                    var bar = arg.IndexOf('|');
                    long? assetId = bar > 0 && long.TryParse(arg[..bar], out var aid) ? aid : null;
                    var b64 = bar > 0 ? arg[(bar + 1)..] : arg;
                    var bytes = Convert.FromBase64String(b64);
                    if (!SteamGridDb.IsPicture(bytes)) throw new InvalidDataException(L.T("The download is not a picture."));
                    var target = ArtOverrides.NewAnimatedCoverFile(game.Id, ".webm");
                    await File.WriteAllBytesAsync(target, bytes);
                    ArtOverrides.SetAnimatedCover(game.Id, target);
                    var gs = AppState.Settings.For(game.Id);
                    if (assetId is { } a) gs.SgdbPicks["AnimatedCover"] = a; else gs.SgdbPicks.Remove("AnimatedCover");
                    SettingsStore.Save();
                    LibraryFeed.ForgetCover(game.Id);
                    break;
                }
                case "resetAnim":
                {
                    ArtOverrides.SetAnimatedCover(game.Id, null);
                    SettingsOf(game)?.SgdbPicks.Remove("AnimatedCover");
                    SettingsStore.Save();
                    LibraryFeed.ForgetCover(game.Id);
                    break;
                }
                case "fileAnim":
                {
                    string? picked = arg.Length > 0 ? arg : App.Window is null ? null : await Pickers.PickFileAsync(App.Window, ".webm", ".gif", ".webp", ".png", ".jpg", ".jpeg");
                    if (picked is null || !File.Exists(picked)) break;
                    if (Path.GetExtension(picked).ToLowerInvariant() is not (".webm" or ".gif" or ".webp" or ".png" or ".jpg" or ".jpeg"))
                        return new JsonObject { ["status"] = L.T("Pick an animated or image file (WebM, GIF, WebP, PNG or JPEG).") };
                    ArtOverrides.ImportAnimatedCover(game.Id, picked);
                    SettingsOf(game)?.SgdbPicks.Remove("AnimatedCover");
                    SettingsStore.Save();
                    LibraryFeed.ForgetCover(game.Id);
                    break;
                }
                case "use":
                {
                    // arg: "assetId|url"
                    var bar = arg.IndexOf('|');
                    long? assetId = bar > 0 && long.TryParse(arg[..bar], out var aid) ? aid : null;
                    var file = await SteamGridDb.DownloadAsync(game.Id, k, bar > 0 ? arg[(bar + 1)..] : arg);
                    ArtOverrides.Set(game.Id, k, file);
                    SetPick(game, k, assetId);
                    Log.Info($"Artwork for {game.Name}: SteamGridDB {k}");
                    break;
                }
                case "saveWebm":
                {
                    // arg: "assetId|base64Webm" (full-resolution WebM transcoded client-side via WebCodecs)
                    var bar = arg.IndexOf('|');
                    long? assetId = bar > 0 && long.TryParse(arg[..bar], out var aid) ? aid : null;
                    var b64 = bar > 0 ? arg[(bar + 1)..] : arg;
                    var bytes = Convert.FromBase64String(b64);
                    if (!SteamGridDb.IsPicture(bytes)) throw new InvalidDataException(L.T("The download is not a picture."));
                    var target = ArtOverrides.NewFile(game.Id, k, ".webm");
                    await File.WriteAllBytesAsync(target, bytes);
                    ArtOverrides.Set(game.Id, k, target);
                    SetPick(game, k, assetId);
                    Log.Info($"Artwork for {game.Name}: SteamGridDB {k} (GPU WebM, {bytes.Length / 1024} KB)");
                    break;
                }
                case "reset":
                    ArtOverrides.Set(game.Id, k, null);
                    SetPick(game, k, null);
                    break;
                case "file":
                {
                    // arg: a file dropped on the preview, or empty to pick one.
                    string? picked = arg.Length > 0 ? arg : App.Window is null ? null : await Pickers.PickFileAsync(App.Window, ".png", ".jpg", ".jpeg", ".webp", ".gif", ".webm", ".bmp");
                    if (picked is null || !File.Exists(picked)) break;
                    if (Path.GetExtension(picked).ToLowerInvariant() is not (".png" or ".jpg" or ".jpeg" or ".webp" or ".gif" or ".webm" or ".bmp"))
                        return new JsonObject { ["status"] = L.T("That file is not a picture (PNG, JPEG, WebP, GIF, WebM or BMP).") };
                    ArtOverrides.Import(game.Id, k, picked);
                    SetPick(game, k, null);
                    break;
                }
                case "game":
                {
                    // arg: "sgdbId|name"
                    var bar = arg.IndexOf('|');
                    if (bar < 0 || !long.TryParse(arg[..bar], out var sid)) break;
                    if (!AppState.Settings.Games.TryGetValue(game.Id, out var gs)) AppState.Settings.Games[game.Id] = gs = new GameSettings();
                    gs.SgdbGameId = sid;
                    gs.SgdbGameName = arg[(bar + 1)..];
                    SettingsStore.Save();
                    Matches[game.Id] = new SgdbGame(sid, arg[(bar + 1)..], null);
                    SteamGridDb.Prefetch(sid);
                    break;
                }
                case "key":
                {
                    var key = arg.Trim();
                    if (key.Length == 0) break;
                    bool ok = await SteamGridDb.CheckKeyAsync(key);
                    if (!ok) return new JsonObject { ["status"] = L.T("SteamGridDB refused the key. Check it and paste it again.") };
                    AppState.Settings.SteamGridDbKey = key;
                    SettingsStore.Save();
                    SteamGridDb.ForgetAnswers();
                    Matches.Clear();
                    break;
                }
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"Artwork for {game.Name}: {ex.Message}");
            return new JsonObject { ["status"] = L.F("The picture could not be downloaded: {0}", ex.Message) };
        }
        return await ArtStateAsync(id);
    }
}
