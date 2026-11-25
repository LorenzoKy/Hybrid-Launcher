namespace HybridLauncher.Core;

/// <summary>
/// Keeps Hybrid Launcher's cache small. Game pages load from it (store data, wiki pages, reviews, art), so it is kept, but bounded:
///  • leftovers of interrupted downloads and unpacks (.tmp, .part, work folders) go after a day;
///  • text data no game page has needed for 60 days goes (it is fetched again when needed);
///  • pictures past the budget go oldest first, until the whole cache is back under it.
/// Runs once in the background at start; the Downloads folder (installers the user may reuse) is left alone.
/// </summary>
public static class CacheJanitor
{
    /// <summary>The choices offered in Settings → Storage, in GB.</summary>
    public static readonly int[] BudgetChoices = [1, 2, 4, 8, 16];

    /// <summary>
    /// The cache's budget on disk (Settings → Storage, 2 GB by default). A game page needs a few MB (its art, its data): 2 GB
    /// keeps every page of a large library ready, with its screenshots, so pages open from the disk instead of the network.
    /// </summary>
    public static long Budget => Math.Clamp(SettingsStore.Current.CacheBudgetGb, 1, 64) * 1024L * 1024 * 1024;

    /// <summary>Trimmed down to this, so it does not run again at every start.</summary>
    static long Target => Budget / 10 * 8;

    static readonly string[] Kept = ["downloads", "webview", "achievements"];
    static volatile HashSet<string> _protectedAppIds = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// Registers Steam app IDs of installed / recently played games whose covers, banners, logos, and metadata
    /// stay protected longest during budget trimming.
    /// </summary>
    public static void SetProtectedAppIds(IEnumerable<string?> appIds)
    {
        var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var id in appIds) if (!string.IsNullOrWhiteSpace(id)) set.Add(id);
        _protectedAppIds = set;
    }

    public static Task RunAsync(CancellationToken ct = default) => Task.Run(() =>
    {
        try { Trim(ct); }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Cache trim: {ex.Message}"); }
    }, ct);

    /// <summary>The cache's size on disk (the Downloads folder left out).</summary>
    public static long Size() => Files().Sum(f => f.Length);

    static IEnumerable<FileInfo> Files()
    {
        var root = new DirectoryInfo(AppInfo.CacheDir);
        foreach (var f in root.EnumerateFiles()) yield return f;
        foreach (var d in root.EnumerateDirectories())
        {
            if (Kept.Contains(d.Name, StringComparer.OrdinalIgnoreCase)) continue;
            IEnumerable<FileInfo> files;
            try { files = d.EnumerateFiles("*", SearchOption.AllDirectories).ToList(); }
            catch { continue; }
            foreach (var f in files) yield return f;
        }
    }

    static void Trim(CancellationToken ct)
    {
        var now = DateTime.UtcNow;
        long freed = 0;
        bool Delete(FileInfo f)
        {
            try
            {
                long size = f.Length;
                f.Delete();
                freed += size;
                return true;
            }
            catch { return false; }
        }

        // Work folders of finished installs and unpacks.
        foreach (var name in new[] { "work", "renodx-unpack" })
        {
            var dir = Path.Combine(AppInfo.CacheDir, name);
            if (!Directory.Exists(dir)) continue;
            foreach (var sub in Directory.GetDirectories(dir))
                try { if (now - Directory.GetLastWriteTimeUtc(sub) > TimeSpan.FromDays(1)) Directory.Delete(sub, recursive: true); } catch { }
        }

        var files = Files().ToList();
        var keep = new List<FileInfo>();
        foreach (var f in files)
        {
            ct.ThrowIfCancellationRequested();
            var age = now - f.LastWriteTimeUtc;
            bool leftover = f.Name.EndsWith(".tmp", StringComparison.OrdinalIgnoreCase) || f.Name.EndsWith(".part", StringComparison.OrdinalIgnoreCase);
            bool image = IsImage(f);
            if ((leftover && age > TimeSpan.FromDays(1)) || (!image && age > TimeSpan.FromDays(180) && Expires(f) && !IsOfflineAchievementCache(f)))
            {
                if (Delete(f)) continue;
            }
            keep.Add(f);
        }

        long total = keep.Sum(f => f.Length);
        if (total > Budget)
        {
            // Tiered LRU: evict transient thumbnails/screenshots and uninstalled owned covers before touching
            // installed games' art or achievement icons.
            foreach (var f in keep.Where(IsImage).OrderBy(EvictionTier).ThenBy(f => f.LastWriteTimeUtc))
            {
                if (total <= Target) break;
                ct.ThrowIfCancellationRequested();
                long size = f.Length;
                if (Delete(f)) total -= size;
            }
        }
        if (freed > 0) Log.Info($"Cache trimmed: {DiskUsage.Format(freed)} freed, {DiskUsage.Format(total)} kept");
    }

    static int EvictionTier(FileInfo f)
    {
        var dir = f.DirectoryName ?? "";
        if (dir.EndsWith("\\web-pictures", StringComparison.OrdinalIgnoreCase) || dir.EndsWith("\\media", StringComparison.OrdinalIgnoreCase))
            return 0;
        if (f.Name.StartsWith("owned-", StringComparison.OrdinalIgnoreCase))
            return 1;
        if (dir.EndsWith("\\ach", StringComparison.OrdinalIgnoreCase))
            return 3;
        var dash = f.Name.IndexOf('-');
        if (dash > 0 && _protectedAppIds.Contains(f.Name[..dash]))
            return 4;
        return 2;
    }

    static bool IsOfflineAchievementCache(FileInfo f)
    {
        var dir = f.DirectoryName ?? "";
        if (dir.EndsWith("\\gog", StringComparison.OrdinalIgnoreCase) || dir.EndsWith("\\epic", StringComparison.OrdinalIgnoreCase)
            || dir.EndsWith("\\xbox", StringComparison.OrdinalIgnoreCase) || dir.EndsWith("\\achievements", StringComparison.OrdinalIgnoreCase))
            return f.Name.StartsWith("ach", StringComparison.OrdinalIgnoreCase) || f.Name.Equals("titles.json", StringComparison.OrdinalIgnoreCase)
                || f.Name.Equals("namespaces.json", StringComparison.OrdinalIgnoreCase) || f.Name.Equals("playtime.json", StringComparison.OrdinalIgnoreCase);
        if (dir.EndsWith("\\steam", StringComparison.OrdinalIgnoreCase))
            return f.Name.StartsWith("achievement", StringComparison.OrdinalIgnoreCase);
        return false;
    }

    /// <summary>Empties the cache of the game pages (the Downloads folder stays); pages fetch what they need again.</summary>
    public static Task<long> ClearAsync() => Task.Run(() =>
    {
        long freed = 0;
        foreach (var f in Files().ToList())
            try { long size = f.Length; f.Delete(); freed += size; } catch { }
        Media.OwnedCovers.ForgetAll();
        Media.SteamGridDb.ForgetAnswers();
        Log.Info($"Cache emptied: {DiskUsage.Format(freed)} freed");
        return freed;
    });

    static bool IsImage(FileInfo f) => f.Extension.ToLowerInvariant() is ".jpg" or ".jpeg" or ".png" or ".webp" or ".avif" or ".gif";

    // Lists Hybrid Launcher reads as a whole (OptiScaler releases, the RenoDX and Luma lists, the GOG database...) sit at the top of the
    // cache and are refreshed by their own code: only per-game files in sub-folders expire here.
    static bool Expires(FileInfo f) => !string.Equals(f.DirectoryName?.TrimEnd('\\'), AppInfo.CacheDir.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase);

    /// <summary>Marks a cached picture as just used, so the trim keeps the ones pages still show.</summary>
    public static void Touch(string path)
    {
        try
        {
            var f = new FileInfo(path);
            if (f.Exists && DateTime.UtcNow - f.LastWriteTimeUtc > TimeSpan.FromDays(1)) f.LastWriteTimeUtc = DateTime.UtcNow;
        }
        catch { }
    }
}
