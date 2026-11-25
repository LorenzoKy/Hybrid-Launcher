using System.Collections.Concurrent;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Media;

/// <summary>
/// Persistent, deduplicated disk cache for remote viewable images (achievement icons, screenshots, news/event banners)
/// under <see cref="AppInfo.ImageCacheDir"/>. Parallel requests for the same URL share one HTTP fetch, only genuine
/// 404/410 responses are remembered as missing, and cached files are returned immediately offline.
/// </summary>
public static class MediaCache
{
    static readonly string[] Extensions = [".png", ".jpg", ".jpeg", ".webp", ".gif", ".avif"];
    static readonly ConcurrentDictionary<string, Task<string?>> InFlight = new(StringComparer.Ordinal);
    static readonly ConcurrentDictionary<string, byte> Queued = new(StringComparer.Ordinal);
    static readonly SemaphoreSlim BgGate = new(4, 4);
    static readonly TimeSpan MissingTtl = TimeSpan.FromDays(7);

    // Dedicated image client so thumbnails and achievement icons never queue behind API calls or share a single HTTP/2 stream.
    static readonly HttpClient ImageClient = CreateImageClient();

    static HttpClient CreateImageClient()
    {
        var handler = new SocketsHttpHandler
        {
            AutomaticDecompression = DecompressionMethods.All,
            PooledConnectionLifetime = TimeSpan.FromMinutes(3),
            ConnectTimeout = TimeSpan.FromSeconds(8),
            EnableMultipleHttp2Connections = true,
            MaxConnectionsPerServer = 8,
        };
        var client = new HttpClient(handler) { Timeout = Timeout.InfiniteTimeSpan };
        client.DefaultRequestHeaders.UserAgent.ParseAdd(AppInfo.UserAgent);
        return client;
    }

    public static string DirFor(string kind) =>
        string.IsNullOrEmpty(kind) ? AppInfo.ImageCacheDir : AppInfo.Ensure(Path.Combine(AppInfo.ImageCacheDir, kind));

    public static string KeyOf(string url) =>
        Convert.ToHexStringLower(SHA1.HashData(Encoding.UTF8.GetBytes(url)))[..20];

    /// <summary>Finds an already cached file on disk without hitting the network, updating its LRU timestamp.</summary>
    public static string? TryCachedPath(string? url, string kind = "media")
    {
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return null;
        var dir = DirFor(kind);
        var stem = KeyOf(url);
        var hinted = ExtFromUrl(url);
        if (hinted is not null)
        {
            var exact = Path.Combine(dir, stem + hinted);
            if (File.Exists(exact)) { CacheJanitor.Touch(exact); return exact; }
        }
        foreach (var ext in Extensions)
        {
            if (ext == hinted) continue;
            var candidate = Path.Combine(dir, stem + ext);
            if (File.Exists(candidate)) { CacheJanitor.Touch(candidate); return candidate; }
        }
        return null;
    }

    /// <summary>Returns the cached file on disk or downloads and stores it once (shared across concurrent callers).</summary>
    public static async Task<string?> GetOrFetchAsync(string? url, string kind = "media", CancellationToken ct = default)
    {
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return null;
        if (TryCachedPath(url, kind) is { } cached) return cached;
        if (Http.IsLikelyOffline) return null;

        var dir = DirFor(kind);
        var stem = KeyOf(url);
        var missing = Path.Combine(dir, stem + ".missing");
        if (File.Exists(missing) && DateTime.UtcNow - File.GetLastWriteTimeUtc(missing) < MissingTtl) return null;

        var cacheKey = $"{kind}|{url}";
        var task = InFlight.GetOrAdd(cacheKey, _ => FetchAsync(url, dir, stem, missing));
        _ = task.ContinueWith(_ => InFlight.TryRemove(new KeyValuePair<string, Task<string?>>(cacheKey, task)), TaskScheduler.Default);
        return await task.WaitAsync(ct).ConfigureAwait(false);
    }

    /// <summary>Fire-and-forget bounded disk caching so viewed remote images are available offline on subsequent opens.</summary>
    public static void EnqueueBackground(string? url, string kind = "media")
    {
        if (string.IsNullOrWhiteSpace(url) || !url.StartsWith("http", StringComparison.OrdinalIgnoreCase)) return;
        if (Http.IsLikelyOffline || TryCachedPath(url, kind) is not null) return;
        var cacheKey = $"{kind}|{url}";
        if (!Queued.TryAdd(cacheKey, 0)) return;
        _ = Task.Run(async () =>
        {
            var acquired = false;
            try
            {
                await BgGate.WaitAsync().ConfigureAwait(false);
                acquired = true;
                if (!Http.IsLikelyOffline && TryCachedPath(url, kind) is null)
                    await GetOrFetchAsync(url, kind, CancellationToken.None).ConfigureAwait(false);
            }
            catch { }
            finally
            {
                if (acquired) BgGate.Release();
                Queued.TryRemove(cacheKey, out _);
            }
        });
    }

    /// <summary>Background bounded prefetch for achievement icons, screenshots, and spotlight images.</summary>
    public static async Task PrefetchAsync(IEnumerable<string?> urls, string kind, int maxCount = 200, CancellationToken ct = default)
    {
        if (Http.IsLikelyOffline) return;
        var list = urls.Where(u => !string.IsNullOrWhiteSpace(u) && u.StartsWith("http", StringComparison.OrdinalIgnoreCase))
            .Select(u => u!)
            .Distinct(StringComparer.Ordinal)
            .Where(u => TryCachedPath(u, kind) is null)
            .Take(maxCount)
            .ToList();
        if (list.Count == 0) return;

        using var gate = new SemaphoreSlim(4, 4);
        var tasks = list.Select(async u =>
        {
            await gate.WaitAsync(ct).ConfigureAwait(false);
            try
            {
                if (ct.IsCancellationRequested || Http.IsLikelyOffline) return;
                await GetOrFetchAsync(u, kind, ct).ConfigureAwait(false);
            }
            catch (OperationCanceledException) { }
            catch { }
            finally { gate.Release(); }
        });
        await Task.WhenAll(tasks).ConfigureAwait(false);
    }

    static async Task<string?> FetchAsync(string url, string dir, string stem, string missing)
    {
        try
        {
            using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(8));
            using var resp = await ImageClient.GetAsync(url, cts.Token).ConfigureAwait(false);
            if (!resp.IsSuccessStatusCode)
            {
                if (resp.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Gone)
                    try { await File.WriteAllTextAsync(missing, "").ConfigureAwait(false); } catch { }
                return null;
            }
            var mediaType = resp.Content.Headers.ContentType?.MediaType;
            var bytes = await resp.Content.ReadAsByteArrayAsync(cts.Token).ConfigureAwait(false);
            if (bytes.Length == 0) return null;
            var sniffed = SniffImageExtension(bytes);
            if (sniffed is null && mediaType?.StartsWith("image/", StringComparison.OrdinalIgnoreCase) != true)
                return null;

            Http.NoteOnline();
            var ext = sniffed ?? ExtFromMediaType(mediaType) ?? ExtFromUrl(url) ?? ".png";
            var path = Path.Combine(dir, stem + ext);
            var tmp = $"{path}.{Guid.NewGuid():N}.tmp";
            await File.WriteAllBytesAsync(tmp, bytes).ConfigureAwait(false);
            try { File.Move(tmp, path, overwrite: true); }
            catch when (File.Exists(path))
            {
                try { File.Delete(tmp); } catch { }
            }
            try { if (File.Exists(missing)) File.Delete(missing); } catch { }
            return path;
        }
        catch (HttpRequestException ex)
        {
            // Only real DNS / connection transport failures trigger the short cooldown, never HTTP 4xx/5xx or single image timeouts.
            if (ex.HttpRequestError is HttpRequestError.NameResolutionError or HttpRequestError.ConnectionError)
                Http.NoteNetworkFailure();
            return null;
        }
        catch (TaskCanceledException)
        {
            return null;
        }
        catch (Exception ex)
        {
            Log.Warn($"Media cache {url}: {ex.Message}");
            return null;
        }
    }

    static string? ExtFromUrl(string url)
    {
        try
        {
            var ext = Path.GetExtension(new Uri(url).AbsolutePath).ToLowerInvariant();
            return ext is ".png" or ".jpg" or ".jpeg" or ".webp" or ".gif" or ".avif" ? ext : null;
        }
        catch (UriFormatException) { return null; }
    }

    static string? ExtFromMediaType(string? mt) => mt?.ToLowerInvariant() switch
    {
        "image/png" => ".png",
        "image/jpeg" or "image/jpg" => ".jpg",
        "image/webp" => ".webp",
        "image/gif" => ".gif",
        "image/avif" => ".avif",
        _ => null,
    };

    /// <summary>Validates image headers directly from bytes so captive-portal HTML never slips into the image cache.</summary>
    public static string? SniffImageExtension(byte[] b)
    {
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47) return ".png";
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF) return ".jpg";
        if (b.Length >= 6 && b[0] == 'G' && b[1] == 'I' && b[2] == 'F') return ".gif";
        if (b.Length >= 12 && b[0] == 'R' && b[1] == 'I' && b[2] == 'F' && b[3] == 'F' && b[8] == 'W' && b[9] == 'E' && b[10] == 'B' && b[11] == 'P') return ".webp";
        if (b.Length >= 12 && b[4] == 'f' && b[5] == 't' && b[6] == 'y' && b[7] == 'p' && b[8] == 'a' && b[9] == 'v' && b[10] == 'i' && b[11] == 'f') return ".avif";
        return null;
    }
}
