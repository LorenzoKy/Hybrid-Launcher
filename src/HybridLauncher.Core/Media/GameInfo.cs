using System.Text.Json;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Media;

public sealed class GameArt
{
    public string? HeroImage { get; init; }
    public string? HeaderImage { get; init; }

    /// <summary>The game's title logo (transparent PNG), drawn on the banner like Steam's library does.</summary>
    public string? LogoImage { get; init; }
    public string? Description { get; init; }
    public string? Developer { get; init; }
    public string? ReleaseDate { get; init; }
    public string? SteamAppId { get; init; }
}

/// <summary>Banner and overview from the public Steam store API (also used to find art for non-Steam games by name).</summary>
public static class GameInfo
{
    const string AssetBase = "https://shared.cloudflare.steamstatic.com/store_item_assets/steam/apps/";

    // The library grid asks for many covers at once: a few downloads at a time.
    static readonly SemaphoreSlim CoverGate = new(4, 4);

    /// <summary>
    /// The portrait cover (Steam's 600x900 library capsule) for the library grid, or the landscape header when the game has
    /// none. Non-Steam games are looked up by name. Null when nothing is found.
    /// </summary>
    public static async Task<string?> GetCoverAsync(Game game, CancellationToken ct = default)
    {
        await CoverGate.WaitAsync(ct);
        try
        {
            var appId = await SteamAppIdAsync(game, ct);
            if (appId is null) return null;
            if (SteamScanner.CustomGridArt(appId, ArtKind.Cover) is { } gridCover) return gridCover;
            var assets = await AssetsAsync(appId, ct);
            var localAssets = SteamScanner.CachedAppAssets(appId);
            var coverFile = assets?.Cover ?? localAssets?.Cover2x ?? localAssets?.Cover;
            if (coverFile is not null)
            {
                var url = assets?.Format is { } f ? AssetRoot + f.Replace("${FILENAME}", coverFile) : $"{AssetBase}{appId}/{coverFile}";
                if (await CacheArtAsync(url, $"{appId}-cover", ".jpg", ct) is { } hit) return hit;
            }
            return await CacheArtAsync($"{AssetBase}{appId}/library_600x900.jpg", $"{appId}-cover", ".jpg", ct)
                ?? SteamScanner.LibraryCacheArt(appId, ArtKind.Cover)
                ?? await CacheImageAsync($"{AssetBase}{appId}/header.jpg", $"{appId}-header.jpg", ct);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Cover for {game.Name} failed: {ex.Message}");
            return null;
        }
        finally
        {
            CoverGate.Release();
        }
    }

    // The art found this session, per game: a switch back to a game (or one the pointer rested on in the list, see Warm) shows its
    // banner at once instead of reading and parsing the store's JSON from disk again. Only complete answers are kept, so a game
    // looked at while offline is asked again later. Bounded: the oldest go first.
    static readonly Dictionary<string, GameArt> Known = new(StringComparer.OrdinalIgnoreCase);
    static readonly Queue<string> KnownOrder = new();
    const int KnownMax = 1024;

    /// <summary>The art of a game: from this session's memory when it was already found, else from the cache or the store.</summary>
    public static async Task<GameArt> GetAsync(Game game, CancellationToken ct = default)
    {
        // The cache janitor or Steam's own custom grid may have added/removed a picture since: then it is looked up again.
        lock (Known) if (Known.TryGetValue(game.Id, out var known) && Exists(known.HeroImage) && Exists(known.LogoImage)) return ArtOverrides.Apply(game, known);
        var art = await LoadAsync(game, ct);
        if (art.SteamAppId is not null && art.HeroImage is not null)
            lock (Known)
            {
                if (Known.ContainsKey(game.Id)) Known[game.Id] = art;
                else if (Known.TryAdd(game.Id, art))
                {
                    KnownOrder.Enqueue(game.Id);
                    while (KnownOrder.Count > KnownMax) Known.Remove(KnownOrder.Dequeue());
                }
            }
        return ArtOverrides.Apply(game, art);
    }

    /// <summary>
    /// The pointer rests on a game in the list: its art is looked up in the background, so a click shows the banner at once.
    /// Nothing happens for a game already known; a lookup that fails is only logged.
    /// </summary>
    public static void Warm(Game game)
    {
        lock (Known) if (Known.ContainsKey(game.Id)) return;
        _ = Task.Run(async () =>
        {
            try { await GetAsync(game); }
            catch (Exception ex) { Log.Warn($"Art warm-up for {game.Name}: {ex.Message}"); }
        });
    }

    static bool Exists(string? image) => image is null || !Path.IsPathRooted(image) || File.Exists(image);

    /// <summary>
    /// A game's Steam banner or logo changed on the store since it was cached (2.3-rc.3): the new one is in the cache and in
    /// <see cref="GetAsync"/>'s answer; a page showing the game puts it in place. Raised on a pool thread with the game's id.
    /// </summary>
    public static event Action<string>? ArtChanged;

    /// <summary>The art found for a game this session (with the user's own pictures), or null: no network, no disk.</summary>
    public static GameArt? KnownArt(Game game)
    {
        lock (Known) return Known.TryGetValue(game.Id, out var art) ? ArtOverrides.Apply(game, art) : null;
    }

    /// <summary>How old the store's art list may be before a look at a game asks Steam again, in the background.</summary>
    static readonly TimeSpan AssetsRecheck = TimeSpan.FromHours(12);
    static readonly HashSet<string> Rechecked = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// The store's art list is older than <see cref="AssetsRecheck"/>: asked again off the page's way (the banner never waits
    /// for it). When it names another banner or logo than the one shown, the game's art is looked up again and
    /// <see cref="ArtChanged"/> raised. Once per game and session.
    /// </summary>
    static void RecheckLater(Game game, string appId, string? format, string? hero, string? logo)
    {
        var file = Path.Combine(AppInfo.CacheDir, "store", $"assets-{appId}.json");
        try { if (File.Exists(file) && DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < AssetsRecheck) return; }
        catch { return; }
        lock (Rechecked) if (!Rechecked.Add(appId)) return;
        _ = Task.Run(async () =>
        {
            try
            {
                var fresh = await AssetsAsync(appId, CancellationToken.None, force: true);
                if (fresh is null || (fresh.Format == format && fresh.Hero == hero && fresh.Logo == logo)) return;
                var art = await LoadAsync(game, CancellationToken.None);
                lock (Known)
                {
                    if (!Known.TryGetValue(game.Id, out var old)) return;
                    if (art.HeroImage is null || old.HeroImage == art.HeroImage && old.LogoImage == art.LogoImage) return;
                    Known[game.Id] = art;
                }
                Log.Info($"Steam art of {game.Name} changed on the store: new banner or logo in place");
                ArtChanged?.Invoke(game.Id);
            }
            catch (Exception ex) { Log.Warn($"Art recheck for {game.Name}: {ex.Message}"); }
        });
    }

    /// <summary>
    /// A picture of Steam's art cached under a name that carries its address (2.3-rc.3). The store's art list names each picture
    /// by a hash and a time ("…/b9cb…/library_hero.jpg?t=1794339458"): when a game's banner or logo changes, the address does
    /// too, so the new picture is fetched instead of the old one being shown for good (the user's Apex Legends kept its old
    /// banner). A picture cached before 2.3 under the plain name is kept when it is newer than the art's time on the store.
    /// The new picture failing to download, the last one cached is used.
    /// </summary>
    static async Task<string?> CacheArtAsync(string url, string baseName, string ext, CancellationToken ct)
    {
        var dir = AppInfo.ImageCacheDir;
        var name = $"{baseName}-{OptiNameHash(url)[..10]}{ext}";
        var path = Path.Combine(dir, name);
        if (File.Exists(path)) { CacheJanitor.Touch(path); return path; }
        var legacy = Path.Combine(dir, baseName + ext);
        // Its creation time is when it was downloaded (the janitor moves the write time to mark a picture as used).
        if (File.Exists(legacy) && !ChangedSince(url, File.GetCreationTimeUtc(legacy)))
        {
            try { File.Copy(legacy, path, overwrite: false); return path; }
            catch { return legacy; }
        }
        var got = await CacheImageAsync(url, name, ct);
        if (got is not null) return got;
        try
        {
            return Directory.EnumerateFiles(dir, baseName + "-*" + ext).Append(legacy).Where(File.Exists)
                .OrderByDescending(File.GetLastWriteTimeUtc).FirstOrDefault();
        }
        catch { return null; }
    }

    /// <summary>Whether a cached picture is a Steam portrait cover ("1172470-cover.jpg", or with its version "1172470-cover-ab12….jpg").</summary>
    public static bool IsSteamCover(string path)
    {
        var name = Path.GetFileNameWithoutExtension(path);
        int i = name.IndexOf("-cover", StringComparison.OrdinalIgnoreCase);
        return i > 0 && (i + 6 == name.Length || name[i + 6] == '-') && path.EndsWith(".jpg", StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Whether the art's address says it was changed on the store after <paramref name="cachedUtc"/> ("?t=" seconds).</summary>
    static bool ChangedSince(string url, DateTime cachedUtc)
    {
        int i = url.IndexOf("?t=", StringComparison.Ordinal);
        if (i < 0 || !long.TryParse(url.AsSpan(i + 3), out var t)) return false;
        return DateTimeOffset.FromUnixTimeSeconds(t).UtcDateTime > cachedUtc;
    }

    static async Task<GameArt> LoadAsync(Game game, CancellationToken ct)
    {
        try
        {
            var appId = await SteamAppIdAsync(game, ct);
            if (appId is null) return new GameArt();

            var json = await Http.GetCachedAsync($"https://store.steampowered.com/api/appdetails?appids={appId}&l=english",
                Path.Combine("store", $"app-{appId}.json"), TimeSpan.FromDays(14), ct: ct);

            string? desc = null, dev = null, date = null, header = null, shot = null;
            if (json is not null)
            {
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.TryGetProperty(appId, out var app) && app.TryGetProperty("data", out var data))
                {
                    desc = data.TryGetProperty("short_description", out var d) ? System.Net.WebUtility.HtmlDecode(d.GetString()) : null;
                    header = data.TryGetProperty("header_image", out var h) ? h.GetString() : null;
                    if (data.TryGetProperty("developers", out var devs) && devs.ValueKind == JsonValueKind.Array)
                        dev = string.Join(", ", devs.EnumerateArray().Select(x => x.GetString()));
                    if (data.TryGetProperty("release_date", out var rd) && rd.TryGetProperty("date", out var dd)) date = dd.GetString();
                    // The first screenshot (1920 px): the banner of a game with no library hero, instead of the 460 px header.
                    if (data.TryGetProperty("screenshots", out var shots) && shots.ValueKind == JsonValueKind.Array)
                        shot = shots.EnumerateArray().Select(x => x.TryGetProperty("path_full", out var f) ? f.GetString() : null).FirstOrDefault(x => x is not null);
                }
            }

            // Newer games keep their art under a hashed folder the fixed address does not reach: the store's asset list says where,
            // and Steam's own appinfo.vdf + local librarycache fill in assets the store browse API omits (such as library_logo).
            var assets = await AssetsAsync(appId, ct);
            var localAssets = SteamScanner.CachedAppAssets(appId);
            string Asset(string file) => assets?.Format is { } f ? AssetRoot + f.Replace("${FILENAME}", file) : $"{AssetBase}{appId}/{file}";

            var gridHero = SteamScanner.CustomGridArt(appId, ArtKind.Banner);
            var gridLogo = SteamScanner.CustomGridArt(appId, ArtKind.Logo);

            var logoFile = assets?.Logo ?? localAssets?.Logo2x ?? localAssets?.Logo;
            var heroFile = assets?.Hero ?? localAssets?.Hero2x ?? localAssets?.Hero;

            Task<string?> ResolveLogoAsync() => gridLogo is not null
                ? Task.FromResult<string?>(gridLogo)
                : CacheLogoAsync(appId, logoFile, localAssets?.Logo, Asset, ct);

            Task<string?> ResolveHeroAsync() => gridHero is not null
                ? Task.FromResult<string?>(gridHero)
                : CacheHeroAsync(appId, heroFile, localAssets?.Hero, shot, header, Asset, ct);

            var logoTask = ResolveLogoAsync();
            var hero = await ResolveHeroAsync();
            var logo = await logoTask;
            RecheckLater(game, appId, assets?.Format, assets?.Hero, assets?.Logo);

            return new GameArt { HeroImage = hero, HeaderImage = header, LogoImage = logo, Description = desc, Developer = dev, ReleaseDate = date, SteamAppId = appId };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Art for {game.Name} failed: {ex.Message}");
            return new GameArt();
        }
    }

    static async Task<string?> CacheLogoAsync(string appId, string? logoFile, string? localLogo, Func<string, string> assetUrl, CancellationToken ct)
    {
        if (logoFile is not null)
        {
            if (await CacheArtAsync(assetUrl(logoFile), $"{appId}-logo", ".png", ct) is { } got) return got;
            if (localLogo is not null && !string.Equals(localLogo, logoFile, StringComparison.OrdinalIgnoreCase)
                && await CacheArtAsync(assetUrl(localLogo), $"{appId}-logo", ".png", ct) is { } alt) return alt;
        }
        if (SteamScanner.LibraryCacheArt(appId, ArtKind.Logo) is { } localCache) return localCache;
        return await CacheImageAsync($"{AssetBase}{appId}/logo.png", $"{appId}-logo-flat.png", ct);
    }

    static async Task<string?> CacheHeroAsync(string appId, string? heroFile, string? localHero, string? shot, string? header, Func<string, string> assetUrl, CancellationToken ct)
    {
        if (heroFile is not null && await CacheArtAsync(assetUrl(heroFile), $"{appId}-hero", ".jpg", ct) is { } got) return got;
        if (localHero is not null && !string.Equals(localHero, heroFile, StringComparison.OrdinalIgnoreCase)
            && await CacheArtAsync(assetUrl(localHero), $"{appId}-hero", ".jpg", ct) is { } alt) return alt;
        if (SteamScanner.LibraryCacheArt(appId, ArtKind.Banner) is { } localCache) return localCache;
        return await CacheArtAsync($"{AssetBase}{appId}/library_hero.jpg", $"{appId}-hero-flat", ".jpg", ct)
            ?? (shot is not null ? await CacheImageAsync(shot, $"{appId}-shot.jpg", ct) : null)
            ?? await CacheImageAsync(header ?? $"{AssetBase}{appId}/header.jpg", $"{appId}-header.jpg", ct);
    }

    const string AssetRoot = "https://shared.fastly.steamstatic.com/store_item_assets/";

    sealed record StoreAssets(string? Format, string? Hero, string? Logo, string? Cover);

    /// <summary>The store's own list of a game's art (IStoreBrowseService): file names and the folder they are in. Null when unknown.</summary>
    static async Task<StoreAssets?> AssetsAsync(string appId, CancellationToken ct, bool force = false)
    {
        try
        {
            var input = $"{{\"ids\":[{{\"appid\":{appId}}}],\"context\":{{\"language\":\"english\",\"country_code\":\"US\"}},\"data_request\":{{\"include_assets\":true}}}}";
            var json = await Http.GetCachedAsync("https://api.steampowered.com/IStoreBrowseService/GetItems/v1?input_json=" + Uri.EscapeDataString(input),
                Path.Combine("store", $"assets-{appId}.json"), TimeSpan.FromDays(14), force: force, ct: ct);
            if (json is null) return null;
            using var doc = JsonDocument.Parse(json);
            if (!doc.RootElement.TryGetProperty("response", out var r) || !r.TryGetProperty("store_items", out var items) || items.GetArrayLength() == 0
                || !items[0].TryGetProperty("assets", out var a)) return null;
            string? Get(string k) => a.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() : null;
            return new StoreAssets(Get("asset_url_format"), Get("library_hero_2x") ?? Get("library_hero"), Get("library_logo_2x") ?? Get("library_logo"),
                Get("library_capsule_2x") ?? Get("library_capsule"));
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Store assets of {appId}: {ex.Message}");
            return null;
        }
    }

    /// <summary>
    /// The Steam app id behind a game's page: the page the user picked (⋯ → Choose the game's page), the store's own id,
    /// else a search by its name.
    /// </summary>
    public static async Task<string?> SteamAppIdAsync(Game game, CancellationToken ct)
    {
        if (GameNames.PickedAppId(game) is { } picked) return picked.Length > 0 ? picked : null;
        return game.SteamAppId ?? game.EmulatorAppId ?? await FindSteamAppIdAsync(GameNames.LookupName(game), ct);
    }

    /// <summary>The Steam app id of a game by its name; then by its plain name ("… Complete Edition - Amazon Prime" left out).</summary>
    public static async Task<string?> FindSteamAppIdAsync(string name, CancellationToken ct) =>
        KnownSteamIds.TryGetValue(GameNames.Clean(name), out var known) ? known
        : await FindSteamAppIdCoreAsync(name, ct) ?? (GameNames.Plain(name) is { } plain ? await FindSteamAppIdCoreAsync(plain, ct) : null);

    // Games whose Steam page exists but that Steam's store search no longer lists (2.1: "Grand Theft Auto V Legacy" gives no
    // hits since Rockstar split it from Enhanced, so its page, news and cover were all empty).
    static readonly Dictionary<string, string> KnownSteamIds = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Grand Theft Auto V Legacy"] = "271590",
    };

    /// <summary>Steam store search: the games it lists for <paramref name="term"/> (id, name, small capsule picture).</summary>
    public static async Task<List<(string Id, string Name, string? Image)>> SearchStoreAsync(string term, CancellationToken ct)
    {
        var list = new List<(string, string, string?)>();
        var json = await StoreSearchAsync(GameNames.Clean(term), ct);
        if (json is null) return list;
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("items", out var items)) return list;
        foreach (var item in items.EnumerateArray())
            list.Add((item.GetProperty("id").ToString(), item.GetProperty("name").GetString() ?? "", item.TryGetProperty("tiny_image", out var img) ? img.GetString() : null));
        return list;
    }

    static Task<string?> StoreSearchAsync(string name, CancellationToken ct) =>
        Http.GetCachedAsync($"https://store.steampowered.com/api/storesearch/?term={Uri.EscapeDataString(name)}&l=english&cc=US",
            Path.Combine("store", $"search-{OptiNameHash(ExeLocator.Normalize(name))}.json"), TimeSpan.FromDays(14), ct: ct);

    /// <summary>
    /// The store search's hit with exactly this name, else one that is the same game in another edition ("Control" →
    /// "CONTROL Ultimate Edition"). Never a game whose name only starts the same ("CONTROL Resonant").
    /// </summary>
    static async Task<string?> FindSteamAppIdCoreAsync(string name, CancellationToken ct)
    {
        name = GameNames.Clean(name);
        var key = ExeLocator.Normalize(name);
        if (key.Length < 2) return null;
        var json = await StoreSearchAsync(name, ct);
        if (json is null) return null;

        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("items", out var items)) return null;
        string? edition = null, remaster = null;
        foreach (var item in items.EnumerateArray())
        {
            var itemName = item.GetProperty("name").GetString() ?? "";
            var id = item.GetProperty("id").ToString();
            if (ExeLocator.Normalize(itemName) == key) return id;
            if (edition is null && GameNames.SameGame(name, itemName)) edition = id;
            if (remaster is null && GameNames.IsRemasterOf(itemName, name)) remaster = id;
        }
        // A folder named "Yakuza 5" holding "Yakuza 5 Remastered": the remaster is a game of its own, with its own pages, and
        // the one on this PC when the store has no other.
        return edition ?? remaster;
    }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, Task<string?>> ImageInFlight = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Downloads an image once into the image cache (deduplicated across callers). Returns the local path, or null.</summary>
    public static async Task<string?> CacheImageAsync(string url, string fileName, CancellationToken ct)
    {
        var path = Path.Combine(AppInfo.ImageCacheDir, fileName);
        if (File.Exists(path)) { CacheJanitor.Touch(path); return path; }
        if (Http.IsLikelyOffline) return null;
        var missing = path + ".missing";
        if (File.Exists(missing) && DateTime.UtcNow - File.GetLastWriteTimeUtc(missing) < TimeSpan.FromDays(7)) return null;

        var task = ImageInFlight.GetOrAdd(path, _ => FetchImageAsync(url, path, missing));
        _ = task.ContinueWith(_ => ImageInFlight.TryRemove(new KeyValuePair<string, Task<string?>>(path, task)), TaskScheduler.Default);
        return await task.WaitAsync(ct).ConfigureAwait(false);
    }

    static async Task<string?> FetchImageAsync(string url, string path, string missing)
    {
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            using var resp = await Http.Client.GetAsync(url, cts.Token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                // Only genuinely removed/missing URLs (404/410) are remembered for a week; busy CDNs (429/5xx) or 403 retry later.
                if (resp.StatusCode is System.Net.HttpStatusCode.NotFound or System.Net.HttpStatusCode.Gone)
                    try { await File.WriteAllTextAsync(missing, "").ConfigureAwait(false); } catch { }
                return null;
            }
            var mediaType = resp.Content.Headers.ContentType?.MediaType;
            var bytes = await resp.Content.ReadAsByteArrayAsync(cts.Token).ConfigureAwait(false);
            if (bytes.Length == 0 || (MediaCache.SniffImageExtension(bytes) is null && mediaType?.StartsWith("image/", StringComparison.OrdinalIgnoreCase) != true))
                return null;
            Http.NoteOnline();
            var tmp = $"{path}.{Guid.NewGuid():N}.tmp";
            await File.WriteAllBytesAsync(tmp, bytes).ConfigureAwait(false);
            try { File.Move(tmp, path, overwrite: true); }
            catch (Exception) when (File.Exists(path))
            {
                try { File.Delete(tmp); } catch { }
            }
            try { if (File.Exists(missing)) File.Delete(missing); } catch { }
            return path;
        }
        catch (HttpRequestException ex)
        {
            if (ex.StatusCode is null) Http.NoteNetworkFailure();
            Log.Warn($"Image {url} failed: {ex.Message}");
            return null;
        }
        catch (TaskCanceledException)
        {
            Http.NoteNetworkFailure();
            return null;
        }
        catch (Exception ex)
        {
            Log.Warn($"Image {url} failed: {ex.Message}");
            return null;
        }
    }

    public static string PcGamingWikiUrl(Game game, string? steamAppId) => steamAppId is not null
        ? $"https://www.pcgamingwiki.com/api/appid.php?appid={steamAppId}"
        : $"https://www.pcgamingwiki.com/w/index.php?search={Uri.EscapeDataString(game.Name)}";

    static string OptiNameHash(string s) => Convert.ToHexStringLower(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(s)))[..12];
}
