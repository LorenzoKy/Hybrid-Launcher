using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Media;
using Microsoft.Web.WebView2.Core;
using Windows.Graphics.Imaging;
using Windows.Storage.Streams;

namespace HybridLauncher.Web;

/// <summary>
/// Pictures on this PC for the web pages, by what they show and never by path: https://hl.files/cover/{game id} (an
/// installed game's cover, the user's own first), /owned/{id} (a game owned but not installed), /hero/{id} and /logo/{id}
/// (the Last played banner), /job/{id} (a download's cover when it is a file). The page adds ?v=… when the picture may have
/// changed (Edit artwork), so the browser's cache can keep the rest for the session. The file is found and read off the
/// UI thread (snappy rule 5); a game without that picture answers 404 and the page keeps its placeholder.
/// ?w=… asks for the picture that wide (the cover's width on screen): a bigger picture is scaled down once and kept in
/// cache\web-pictures, as the XAML pages decode their covers at the size they show (DecodePixelWidth). The browser would
/// otherwise hold every cover at its full size in memory.
/// </summary>
internal static class WebFiles
{
    const string PngHeaders = "Content-Type: image/png\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl";

    public static string Url(string kind, string id, string? version = null) =>
        $"https://{WebHost.FilesHost}/{kind}/{Uri.EscapeDataString(id)}" + (string.IsNullOrEmpty(version) ? "" : $"?v={Uri.EscapeDataString(version)}");

    /// <summary>Native WebView2 virtual-host URL for a .webm file in DataRoot\covers\, giving Chromium native Range/206 GPU video playback.</summary>
    public static string? CoverVideoUrl(string? path)
    {
        if (string.IsNullOrEmpty(path) || !path.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) || !File.Exists(path)) return null;
        try
        {
            var coversDir = Path.GetFullPath(Path.Combine(AppInfo.DataRoot, "covers"));
            var full = Path.GetFullPath(path);
            if (!full.StartsWith(coversDir, StringComparison.OrdinalIgnoreCase)) return null;
            return $"https://{WebHost.CoversHost}/{Uri.EscapeDataString(Path.GetFileName(full))}";
        }
        catch { return null; }
    }

    /// <summary>
    /// Returns the native hl.covers URL when a .webm lives in DataRoot\covers, or falls back to an hl.files URL with
    /// a .webm hint in the query string when the .webm lives elsewhere (e.g. a real-data copy or imported path), so
    /// the web UI always detects it as video and streams it with HTTP 206 Range.
    /// </summary>
    public static string HeroOrVideoUrl(string kind, string id, string? path, string? version = null)
    {
        if (CoverVideoUrl(path) is { } direct) return direct;
        var baseUrl = Url(kind, id, version);
        if (!string.IsNullOrEmpty(path) && path.EndsWith(".webm", StringComparison.OrdinalIgnoreCase) && File.Exists(path))
            return baseUrl + (baseUrl.Contains('?') ? "&ext=.webm" : "?ext=.webm");
        return baseUrl;
    }

    /// <summary>
    /// Serves disk-cached viewable images instantaneously via https://hl.files/img/cache (works offline), or lets
    /// Chromium load uncached online URLs natively while caching them onto disk in the background so every
    /// opened image is immediately visible now and available offline afterward.
    /// </summary>
    public static string? Img(string? url, string kind = "media")
    {
        if (string.IsNullOrWhiteSpace(url)) return null;
        if (!url.StartsWith("http://", StringComparison.OrdinalIgnoreCase) && !url.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
            return url;
        if (MediaCache.TryCachedPath(url, kind) is not null)
            return $"https://{WebHost.FilesHost}/img/cache?k={Uri.EscapeDataString(kind)}&u={Uri.EscapeDataString(url)}";
        if (Core.Net.Http.IsLikelyOffline) return null;
        MediaCache.EnqueueBackground(url, kind);
        return url;
    }

    public static async void Serve(CoreWebView2Environment env, CoreWebView2WebResourceRequestedEventArgs e)
    {
        var deferral = e.GetDeferral();
        try
        {
            var uri = new Uri(e.Request.Uri);
            var parts = uri.AbsolutePath.Trim('/').Split('/', 2);
            if (parts.Length == 1 && parts[0] == "appicon")
            {
                var appIcon = Path.Combine(AppContext.BaseDirectory, "Assets", "AppIcon.png");
                if (!File.Exists(appIcon)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
                var bytes = await File.ReadAllBytesAsync(appIcon);
                var appStream = new MemoryStream(bytes);
                e.Response = env.CreateWebResourceResponse(appStream, 200, "OK",
                    "Content-Type: image/png\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (parts.Length == 2 && parts[0] == "sysfont")
            {
                // Windows' own Segoe UI Variable (the font WinUI draws with), read from the Fonts folder as one variable font:
                // Chromium only sees its named instances under local(), so weight 500 fell on Semibold and the optical size
                // never followed the text size. Only that file, by name; nothing is shipped with the app.
                var fontName = Path.GetFileName(Uri.UnescapeDataString(parts[1]));
                var fontPath = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Fonts), fontName);
                if (!fontName.Equals("SegUIVar.ttf", StringComparison.OrdinalIgnoreCase) || !File.Exists(fontPath))
                { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
                var fontBytes = await File.ReadAllBytesAsync(fontPath);
                e.Response = env.CreateWebResourceResponse(new MemoryStream(fontBytes), 200, "OK",
                    "Content-Type: font/ttf\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (parts.Length == 2 && parts[0] == "backdrop")
            {
                // The window's painted background (Helpers/BackdropPainter), the same pixels the XAML pages sit on: the
                // browser paints its own canvas opaque, so the web pages draw this under everything themselves. ?w=&h= is
                // the size asked for (device pixels); it is painted at most 1280 wide and stretched, which the dither survives.
                int bw = 960, bh = 540;
                foreach (var pair in uri.Query.TrimStart('?').Split('&'))
                {
                    if (pair.StartsWith("w=", StringComparison.Ordinal) && int.TryParse(pair[2..], out var qw)) bw = Math.Clamp(qw, 64, 1280);
                    if (pair.StartsWith("h=", StringComparison.Ordinal) && int.TryParse(pair[2..], out var qh)) bh = Math.Clamp(qh, 64, 1280);
                }
                var recipe = Helpers.BackdropPainter.For(Helpers.Palettes.Get(AppState.Settings.Palette));
                var png = await Task.Run(async () => await Helpers.BackdropPainter.PngAsync(recipe, bw, bh));
                e.Response = env.CreateWebResourceResponse(new MemoryStream(png), 200, "OK",
                    "Content-Type: image/png\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (parts.Length == 2 && parts[0] == "bpsound")
            {
                // The user's own Big Picture sound for one kind (BpSounds), only from its folder, by kind name.
                if (BpSounds.FileOf(Uri.UnescapeDataString(parts[1])) is not { } snd) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
                var sndBytes = await File.ReadAllBytesAsync(snd);
                e.Response = env.CreateWebResourceResponse(new MemoryStream(sndBytes), 200, "OK",
                    $"Content-Type: {BpSounds.Mime(snd)}\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (parts.Length == 2 && parts[0] == "brand")
            {
                // The brands' own marks (Assets\Brands), for the banner's links: only those files, by name.
                var name = Uri.UnescapeDataString(parts[1]);
                var brand = Path.Combine(AppContext.BaseDirectory, "Assets", "Brands", Path.GetFileName(name));
                if (name.Contains("..") || !File.Exists(brand)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
                var brandBytes = await File.ReadAllBytesAsync(brand);
                e.Response = env.CreateWebResourceResponse(new MemoryStream(brandBytes), 200, "OK",
                    $"Content-Type: {ContentType(brand)}\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (parts.Length != 2) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", ""); return; }
            var kind = parts[0];
            var id = Uri.UnescapeDataString(parts[1]);
            int width = 0;
            foreach (var pair in uri.Query.TrimStart('?').Split('&'))
                if (pair.StartsWith("w=", StringComparison.Ordinal) && int.TryParse(pair[2..], out var w)) width = Math.Clamp(w, 32, 3840);
            if (kind == "icon")
            {
                var iconLoader = IconResolver(id);
                var iconData = iconLoader is null ? null : await Task.Run(iconLoader);
                if (iconData is not { } ic)
                {
                    e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
                    return;
                }
                var icStream = new MemoryStream(ic.Bytes);
                e.Response = env.CreateWebResourceResponse(icStream, 200, "OK",
                    $"Content-Type: {ContentType(ic.Ext)}\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (kind == "img")
            {
                string? q(string key) => uri.Query.TrimStart('?').Split('&').Where(p => p.StartsWith(key + "=", StringComparison.Ordinal)).Select(p => Uri.UnescapeDataString(p[(key.Length + 1)..])).FirstOrDefault();
                var remote = q("u");
                var folder = q("k") == "ach" ? "ach" : "media";
                var found = await Task.Run(async () =>
                {
                    try { return MediaCache.TryCachedPath(remote, folder) ?? await MediaCache.GetOrFetchAsync(remote, folder, CancellationToken.None).ConfigureAwait(false); }
                    catch (Exception ex) { Log.Warn($"Web image {folder}: {ex.Message}"); return null; }
                });
                if (found is null || !File.Exists(found)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store"); return; }
                var bytesFound = await File.ReadAllBytesAsync(found);
                e.Response = env.CreateWebResourceResponse(new MemoryStream(bytesFound), 200, "OK",
                    $"Content-Type: {ContentType(found)}\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (kind == "sgdb" || kind == "art")
            {
                // A SteamGridDB thumbnail (downloaded once, kept on disk) or the game's picture of a kind now (Properties → Artwork).
                string? q(string key) => uri.Query.TrimStart('?').Split('&').Where(p => p.StartsWith(key + "=", StringComparison.Ordinal)).Select(p => Uri.UnescapeDataString(p[(key.Length + 1)..])).FirstOrDefault();
                string? found = null;
                try
                {
                    found = kind == "sgdb"
                        ? (q("u") is { } thumb ? await Task.Run(() => Core.Media.SteamGridDb.ThumbAsync(thumb, CancellationToken.None)) : null)
                        : await PropsFeed.ArtFileAsync(id, q("k") ?? "Cover");
                }
                catch (Exception ex) { Log.Warn($"Web picture {kind}: {ex.Message}"); }
                if (found is null || !File.Exists(found)) { e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store"); return; }
                if (found.EndsWith(".webm", StringComparison.OrdinalIgnoreCase))
                {
                    e.Response = await CreateVideoResponseAsync(env, e.Request, found, kind == "sgdb" ? "max-age=31536000" : "no-store");
                    return;
                }
                Stream streamFound = new FileInfo(found).Length > 2 * 1024 * 1024
                    ? new FileStream(found, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete)
                    : new MemoryStream(await File.ReadAllBytesAsync(found));
                e.Response = env.CreateWebResourceResponse(streamFound, 200, "OK",
                    $"Content-Type: {ContentType(found)}\r\nCache-Control: {(kind == "sgdb" ? "max-age=31536000" : "no-store")}\r\nAccess-Control-Allow-Origin: https://app.hl");
                return;
            }
            if (kind == "floor")
            {
                // The reflection under the banner (Helpers/FloorMirror), the same pixels the XAML page draws: ?a= the banner's
                // width / height, ?f= the floor's height as a share of the banner's.
                double aspect = 3, fraction = 0.4;
                foreach (var pair in uri.Query.TrimStart('?').Split('&'))
                {
                    if (pair.StartsWith("a=", StringComparison.Ordinal) && double.TryParse(pair[2..], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var qa)) aspect = Math.Clamp(qa, 0.5, 12);
                    if (pair.StartsWith("f=", StringComparison.Ordinal) && double.TryParse(pair[2..], System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var qf)) fraction = Math.Clamp(qf, 0.05, 1);
                }
                var heroFind = Resolver("hero", id);
                var png = heroFind is null ? null : await Task.Run(async () =>
                {
                    try
                    {
                        var p = await heroFind();
                        if (p is null || !File.Exists(p) || p.EndsWith(".webm", StringComparison.OrdinalIgnoreCase)) return null;
                        return await Helpers.FloorMirror.PngAsync(p, aspect, fraction);
                    }
                    catch (Exception ex) { Log.Warn($"Web floor {id}: {ex.Message}"); return null; }
                });
                e.Response = png is null
                    ? env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store")
                    : env.CreateWebResourceResponse(new MemoryStream(png), 200, "OK", PngHeaders);
                return;
            }
            // What the picture belongs to is looked up here, on the UI thread (the app's lists live there); the files after.
            var find = Resolver(kind, id);
            var file = find is null ? null : await Task.Run(async () =>
            {
                try
                {
                    var path = await find();
                    if (path is null || !File.Exists(path)) return null;
                    // Logos keep their transparency and size; covers and banners come at the width asked for.
                    if (path.EndsWith(".webm", StringComparison.OrdinalIgnoreCase))
                        return ((string Path, byte[]? Bytes)?)(path, null);
                    // Legacy animated WebP/GIF files decode on CPU and stall dense grids: flatten covers/owned to a static frame,
                    // but keep animated hero banners intact (only one hero plays at a time on the Game page).
                    bool animRaster = IsAnimatedRaster(path);
                    if (animRaster && kind == "hero")
                        return ((string Path, byte[]? Bytes)?)(path, await File.ReadAllBytesAsync(path));
                    if ((width > 0 && kind != "logo") || animRaster)
                    {
                        int targetW = width > 0 ? width : 1920;
                        if (await ScaledAsync(path, targetW, force: animRaster) is { } scaled)
                            return ((string Path, byte[]? Bytes)?)(scaled.Path, scaled.Bytes);
                    }
                    return ((string Path, byte[]? Bytes)?)(path, await File.ReadAllBytesAsync(path));
                }
                catch (Exception ex)
                {
                    Log.Warn($"Web picture {kind}/{id}: {ex.Message}");
                    return null;
                }
            });
            if (file is not { } f)
            {
                e.Response = env.CreateWebResourceResponse(null, 404, "Not Found", "Cache-Control: no-store");
                return;
            }
            if (f.Path.EndsWith(".webm", StringComparison.OrdinalIgnoreCase))
            {
                e.Response = await CreateVideoResponseAsync(env, e.Request, f.Path, "max-age=31536000");
                return;
            }
            Stream stream = f.Bytes is not null ? new MemoryStream(f.Bytes) : new FileStream(f.Path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            e.Response = env.CreateWebResourceResponse(stream, 200, "OK",
                $"Content-Type: {ContentType(f.Path)}\r\nCache-Control: max-age=31536000\r\nAccess-Control-Allow-Origin: https://app.hl");
        }
        catch (Exception ex)
        {
            Log.Warn($"Web picture {e.Request.Uri}: {ex.Message}");
            try { e.Response = env.CreateWebResourceResponse(null, 500, "Error", ""); } catch { }
        }
        finally { deferral.Complete(); }
    }

    /// <summary>How to find the file of a picture (run off the UI thread), or null when nothing can show it.</summary>
    static Func<Task<string?>>? Resolver(string kind, string id)
    {
        switch (kind)
        {
            case "cover":
            {
                if (AppState.FindAny(id) is not { } game) return null;
                var own = AppState.Settings.Games.TryGetValue(game.Id, out var gs) ? gs.CustomCover : null;
                return async () => own is not null && File.Exists(own) ? own : await GameInfo.GetCoverAsync(game);
            }
            case "owned":
            {
                var owned = OwnedLibrary.Find(id);
                return async () => ArtOverrides.Get(id, ArtKind.Cover) ?? OwnedCovers.KnownPath(id) ?? (owned is null ? null : await OwnedCovers.GetAsync(owned));
            }
            case "hero":
            {
                // A game owned but not installed too (the profile's banner is the game played most, installed or not).
                if (GameOf(id) is not { } game) return null;
                var own = ArtOverrides.Get(game.Id, ArtKind.Banner);
                return async () => own is not null && File.Exists(own)
                    ? own
                    : (await GameInfo.GetAsync(game)) is var a && (a.HeroImage ?? a.HeaderImage) is { } p && File.Exists(p) ? p : null;
            }
            case "logo":
            {
                if (GameOf(id) is not { } game) return null;
                return async () => (await GameInfo.GetAsync(game)).LogoImage;
            }
            case "job":
            {
                var cover = Downloads.Find(id)?.Cover;
                if (cover is null) return null;
                var path = Uri.TryCreate(cover, UriKind.Absolute, out var u) && u.IsFile ? u.LocalPath : cover;
                return () => Task.FromResult<string?>(path);
            }
            case "avatar":
            {
                var pic = AppState.Settings.Profiles.FirstOrDefault(p => p.Id == id)?.Picture;
                return () => Task.FromResult(pic is not null && File.Exists(pic) ? pic : null);
            }
            default:
                return null;
        }
    }

    static Func<Task<(string Ext, byte[] Bytes)?>>? IconResolver(string id)
    {
        var game = AppState.FindAny(id) ?? (OwnedLibrary.Find(id) is { } o ? OwnedLibrary.AsGame(o) : null);
        if (game is null) return null;
        var overrideIcon = ArtOverrides.Get(game.Id, ArtKind.Icon);
        var gameIcon = game.IconPath;
        var steamApp = game.SteamAppId;
        var mainExe = game.MainExe;
        var storeExe = game.StoreExe;
        return async () =>
        {
            var steamIcon = steamApp is not null ? HybridLauncher.Core.Detection.SteamScanner.ClientIcon(steamApp) : null;
            foreach (var source in new[] { overrideIcon, gameIcon, steamIcon, mainExe, storeExe }
                .Where(s => !string.IsNullOrWhiteSpace(s)).Distinct(StringComparer.OrdinalIgnoreCase))
            {
                if (await Helpers.IconCache.GetBytesAsync(source!).ConfigureAwait(false) is { } bytes)
                    return bytes;
            }
            return null;
        };
    }

    /// <summary>True when a raster image is an animated WebP (VP8X animation flag) or GIF.</summary>
    static bool IsAnimatedRaster(string path)
    {
        var ext = Path.GetExtension(path).ToLowerInvariant();
        if (ext == ".gif") return true;
        if (ext != ".webp") return false;
        try
        {
            using var fs = File.OpenRead(path);
            Span<byte> hdr = stackalloc byte[30];
            int n = fs.Read(hdr);
            // RIFF....WEBPVP8X: byte 20 has bit 1 (0x02) set when animated.
            return n >= 21
                && hdr[0] == 'R' && hdr[1] == 'I' && hdr[2] == 'F' && hdr[3] == 'F'
                && hdr[8] == 'W' && hdr[9] == 'E' && hdr[10] == 'B' && hdr[11] == 'P'
                && hdr[12] == 'V' && hdr[13] == 'P' && hdr[14] == '8' && hdr[15] == 'X'
                && (hdr[20] & 0x02) != 0;
        }
        catch { return false; }
    }

    /// <summary>The picture at <paramref name="width"/> pixels wide as a JPEG (kept on disk), or null when it is not wider.</summary>
    static async Task<(string Path, byte[] Bytes)?> ScaledAsync(string path, int width, bool force = false)
    {
        // GPU-decoded WebM streams directly as <video>; never flatten it to JPEG.
        var ext = Path.GetExtension(path).ToLowerInvariant();
        if (ext == ".webm") return null;
        var info = new FileInfo(path);
        var dir = Path.Combine(AppInfo.DataRoot, "cache", "web-pictures");
        var key = Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes($"{path}|{info.Length}|{info.LastWriteTimeUtc.Ticks}|{width}|{(force ? "s" : "v2")}")))[..24];
        var cached = Path.Combine(dir, key + ".jpg");
        if (File.Exists(cached)) return (cached, await File.ReadAllBytesAsync(cached));
        try
        {
            using var source = File.OpenRead(path);
            using var stream = source.AsRandomAccessStream();
            var decoder = await BitmapDecoder.CreateAsync(stream);
            // A picture less than half again as wide is sent as it is: the browser scales it, nothing is lost to a re-encode.
            if (!force && decoder.OrientedPixelWidth <= width * 1.5) return null;
            uint w = (uint)Math.Min(decoder.OrientedPixelWidth, (uint)width);
            uint h = (uint)Math.Max(1, Math.Round(decoder.OrientedPixelHeight * (double)w / decoder.OrientedPixelWidth));
            var transform = new BitmapTransform { ScaledWidth = w, ScaledHeight = h, InterpolationMode = BitmapInterpolationMode.Fant };
            var data = await decoder.GetPixelDataAsync(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore, transform,
                ExifOrientationMode.RespectExifOrientation, ColorManagementMode.ColorManageToSRgb);
            using var output = new InMemoryRandomAccessStream();
            // Quality 0.95 and full-resolution colour (4:4:4, no chroma subsampling): saturated reds and logos keep their edges.
            var options = new BitmapPropertySet
            {
                ["ImageQuality"] = new BitmapTypedValue(0.95, Windows.Foundation.PropertyType.Single),
                ["JpegYCrCbSubsampling"] = new BitmapTypedValue((byte)3, Windows.Foundation.PropertyType.UInt8),
            };
            var encoder = await BitmapEncoder.CreateAsync(BitmapEncoder.JpegEncoderId, output, options);
            encoder.SetPixelData(BitmapPixelFormat.Bgra8, BitmapAlphaMode.Ignore, w, h, 96, 96, data.DetachPixelData());
            await encoder.FlushAsync();
            var bytes = new byte[output.Size];
            output.Seek(0);
            using (var reader = new DataReader(output.GetInputStreamAt(0)))
            {
                await reader.LoadAsync((uint)output.Size);
                reader.ReadBytes(bytes);
            }
            Directory.CreateDirectory(dir);
            var tmp = cached + "." + Guid.NewGuid().ToString("N") + ".tmp";
            try
            {
                await File.WriteAllBytesAsync(tmp, bytes);
                File.Move(tmp, cached, overwrite: true);
            }
            catch
            {
                try { File.Delete(tmp); } catch { }
                // If another parallel request already placed the cached file, keep returning our bytes cleanly.
            }
            return (cached, bytes);
        }
        catch (Exception ex)
        {
            Log.Warn($"Web picture scaled: {Path.GetFileName(path)}: {ex.Message}");
            return null;
        }
    }

    /// <summary>Serves a GPU-decoded WebM video with proper HTTP Range (206 Partial Content), Content-Length, and non-locking sliced reads.</summary>
    static async Task<CoreWebView2WebResourceResponse> CreateVideoResponseAsync(
        CoreWebView2Environment env, CoreWebView2WebResourceRequest req, string path, string cacheControl)
    {
        const long MaxRangeChunk = 4 * 1024 * 1024;
        string? rangeHdr = null;
        try { if (req.Headers.Contains("Range")) rangeHdr = req.Headers.GetHeader("Range"); } catch { }

        var (status, reason, start, end, total, bytes) = await Task.Run(() =>
        {
            using var fs = new FileStream(path, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            long len = fs.Length;
            if (len == 0)
            {
                if (!string.IsNullOrEmpty(rangeHdr) && rangeHdr.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
                    return (416, "Range Not Satisfiable", 0L, 0L, 0L, Array.Empty<byte>());
                return (200, "OK", 0L, 0L, 0L, Array.Empty<byte>());
            }

            if (!string.IsNullOrEmpty(rangeHdr) && rangeHdr.StartsWith("bytes=", StringComparison.OrdinalIgnoreCase))
            {
                var spec = rangeHdr[6..].Split(',')[0].Trim();
                var dash = spec.IndexOf('-');
                if (dash >= 0)
                {
                    long s0 = 0, e0 = len - 1;
                    bool hasStart = long.TryParse(spec[..dash], out var s);
                    bool hasEnd = long.TryParse(spec[(dash + 1)..], out var e);
                    if (hasStart)
                    {
                        if (s < 0 || s >= len)
                            return (416, "Range Not Satisfiable", 0L, 0L, len, Array.Empty<byte>());
                        s0 = s;
                        e0 = hasEnd ? Math.Clamp(e, s0, len - 1) : Math.Min(len - 1, s0 + MaxRangeChunk - 1);
                    }
                    else if (hasEnd && e > 0)
                    {
                        s0 = Math.Max(0, len - e);
                        e0 = len - 1;
                    }
                    else
                    {
                        return (416, "Range Not Satisfiable", 0L, 0L, len, Array.Empty<byte>());
                    }
                    int sliceLen = (int)(e0 - s0 + 1);
                    var slice = new byte[sliceLen];
                    fs.Seek(s0, SeekOrigin.Begin);
                    fs.ReadExactly(slice);
                    return (206, "Partial Content", s0, e0, len, slice);
                }
            }

            var full = new byte[len];
            fs.ReadExactly(full);
            return (200, "OK", 0L, len - 1, len, full);
        });

        if (status == 416)
        {
            return env.CreateWebResourceResponse(new MemoryStream(Array.Empty<byte>(), writable: false), 416, reason,
                $"Content-Range: bytes */{total}\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: https://app.hl");
        }
        if (status == 206)
        {
            return env.CreateWebResourceResponse(new MemoryStream(bytes, writable: false), 206, reason,
                $"Content-Type: video/webm\r\nAccept-Ranges: bytes\r\nContent-Range: bytes {start}-{end}/{total}\r\nContent-Length: {bytes.Length}\r\nCache-Control: {cacheControl}\r\nAccess-Control-Allow-Origin: https://app.hl");
        }

        return env.CreateWebResourceResponse(new MemoryStream(bytes, writable: false), 200, reason,
            $"Content-Type: video/webm\r\nAccept-Ranges: bytes\r\nContent-Length: {total}\r\nCache-Control: {cacheControl}\r\nAccess-Control-Allow-Origin: https://app.hl");
    }

    static string ContentType(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".png" => "image/png",
        ".webp" => "image/webp",
        ".gif" => "image/gif",
        ".webm" => "video/webm",
        ".avif" => "image/avif",
        ".bmp" => "image/bmp",
        ".ico" => "image/x-icon",
        ".svg" => "image/svg+xml",
        _ => "image/jpeg",
    };

    /// <summary>A game by its id: installed, or owned on a launcher and not installed.</summary>
    static Game? GameOf(string id) =>
        AppState.FindAny(id) ?? (OwnedLibrary.Find(id) is { } owned ? OwnedLibrary.AsGame(owned) : null);
}
