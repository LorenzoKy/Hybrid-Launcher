using System.Diagnostics;
using System.Globalization;
using System.Text;
using System.Text.RegularExpressions;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Opti;

public sealed record DetectedOpti(string DllPath, string Version)
{
    public string FileName => Path.GetFileName(DllPath);
}

public static class OptiDetector
{
    static readonly string[] ProxyNames = [.. OptiSetupOptions.DllNames, "OptiScaler.dll", "nvngx.dll"];

    /// <summary>Finds an OptiScaler dll in <paramref name="dir"/> by its version resource, whoever installed it.</summary>
    public static DetectedOpti? Detect(string dir)
    {
        foreach (var name in ProxyNames)
        {
            var path = Path.Combine(dir, name);
            if (File.Exists(path) && IsOptiScaler(path)) return new DetectedOpti(path, Version(path));
        }
        return null;
    }

    static readonly System.Collections.Concurrent.ConcurrentDictionary<string, (DateTime Written, long Length, string Hash)> Hashes = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>
    /// True when the OptiScaler dll Hybrid Launcher installed was replaced since (by hand, another tool or a test build dropped
    /// over it): its SHA-256 no longer matches the one recorded at install. The record's version is then stale and the dll's own
    /// version resource is the truth. Hashes are cached per file and write time, so asking often costs nothing.
    /// </summary>
    public static bool ReplacedSince(InstallManifest m)
    {
        if (!m.Files.TryGetValue(m.DllName, out var recorded) || recorded.Length == 0) return false;
        try
        {
            var file = new FileInfo(Path.Combine(m.TargetDir, m.DllName));
            if (!file.Exists) return false;
            if (!Hashes.TryGetValue(file.FullName, out var known) || known.Written != file.LastWriteTimeUtc || known.Length != file.Length)
            {
                using var stream = file.OpenRead();
                known = (file.LastWriteTimeUtc, file.Length, Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(stream)));
                Hashes[file.FullName] = known;
            }
            return !string.Equals(known.Hash, recorded, StringComparison.OrdinalIgnoreCase);
        }
        catch (Exception) { return false; }
    }

    public static bool IsOptiScaler(string path)
    {
        try
        {
            var v = FileVersionInfo.GetVersionInfo(path);
            return string.Equals(v.OriginalFilename, "OptiScaler.dll", StringComparison.OrdinalIgnoreCase)
                || string.Equals(v.ProductName, "OptiScaler", StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    public static string Version(string path)
    {
        try
        {
            var v = FileVersionInfo.GetVersionInfo(path);
            return (v.ProductVersion ?? v.FileVersion ?? "?").Trim();
        }
        catch { return "?"; }
    }

    /// <summary>Describes a file that would be replaced by the proxy dll, or null if the name is free or already OptiScaler.</summary>
    public static string? DescribeConflict(string dir, string dllName)
    {
        var path = Path.Combine(dir, dllName);
        if (!File.Exists(path) || IsOptiScaler(path)) return null;
        try
        {
            var v = FileVersionInfo.GetVersionInfo(path);
            var what = string.Join(" ", new[] { v.ProductName, v.ProductVersion, string.IsNullOrWhiteSpace(v.CompanyName) ? null : $"by {v.CompanyName}" }
                .Where(s => !string.IsNullOrWhiteSpace(s)));
            return string.IsNullOrWhiteSpace(what) ? $"{dllName} (unknown mod or game file)" : $"{dllName}: {what}";
        }
        catch { return dllName; }
    }
}

/// <summary>Mirrors the bat's OptiPatcher check: the game is supported if one of its exes is listed in OptiPatcher's dllmain.cpp.</summary>
public static partial class OptiPatcherSupport
{
    const string Source = "https://raw.githubusercontent.com/optiscaler/OptiPatcher/main/OptiPatcher/dllmain.cpp";
    public const string ReleasesPage = "https://github.com/optiscaler/OptiPatcher";

    static HashSet<string>? _supported;

    [GeneratedRegex(@"CHECK_UE\s*\(\s*([a-zA-Z0-9_]+)\s*\)")]
    private static partial Regex CheckUe();

    [GeneratedRegex(@"exeName\s*==\s*[""']([^""']+)[""']")]
    private static partial Regex DirectExe();

    public static async Task<bool?> IsSupportedAsync(string exeDir, CancellationToken ct = default)
    {
        if (_supported is null)
        {
            var code = await Http.GetCachedAsync(Source, "optipatcher-dllmain.cpp", TimeSpan.FromHours(12), ct: ct);
            if (code is null) return null;
            var set = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (Match m in CheckUe().Matches(code))
            {
                set.Add(m.Groups[1].Value + "-win64-shipping.exe");
                set.Add(m.Groups[1].Value + "-wingdk-shipping.exe");
            }
            foreach (Match m in DirectExe().Matches(code)) set.Add(m.Groups[1].Value);
            _supported = set;
        }
        try
        {
            return Directory.EnumerateFiles(exeDir, "*.exe").Any(f => _supported.Contains(Path.GetFileName(f)));
        }
        catch { return null; }
    }
}

/// <summary>One row of a game's OptiScaler wiki page ("Known Issues" → its lines).</summary>
public sealed record OptiWikiField(string Name, List<Media.RichLine> Lines)
{
    public string Text => string.Join(" ", Lines.Select(l => l.Text)).Trim();
    public bool IsEmpty => Text.Length == 0 || Text == "-";
}

/// <summary>A game's page on the OptiScaler wiki: the table of tested versions, inputs, settings, known issues and notes.</summary>
public sealed class OptiWikiEntry
{
    public required string Url { get; init; }
    public required string Title { get; init; }
    public List<OptiWikiField> Fields { get; init; } = [];

    public OptiWikiField? Get(string name) => Fields.FirstOrDefault(f => f.Name.Equals(name, StringComparison.OrdinalIgnoreCase));
}

/// <summary>Finds a game's page on the OptiScaler wiki by matching its name against the Compatibility List, and reads it.</summary>
public static partial class CompatWiki
{
    public const string ListUrl = "https://github.com/optiscaler/OptiScaler/wiki/Compatibility-List";
    const string WikiBase = "https://github.com/optiscaler/OptiScaler/wiki/";

    static readonly HashSet<string> Housekeeping = new(StringComparer.Ordinal)
    {
        "home", "compatibilitylist", "fsr4compatibilitylist", "installation", "automatedinstallation",
        "legacyinstallation", "manualinstallation", "simpleinstall", "uninstallation", "updatingoptiscaler",
        "knownissues", "cltemplate", "fakenvapi", "optifg", "framegenerationoptions", "hudfixincompatible",
        "unrealenginetweaks", "rtxremixgames", "capcomreenginegames", "compatibilitywithothermodsreshadespecialk",
        "updateoptiscalerwhenusingdlssenabler", "lumaunrealenginelumaue",
    };

    static readonly Dictionary<string, string> RomanToArabic = new(StringComparer.Ordinal)
    {
        ["ii"] = "2", ["iii"] = "3", ["iv"] = "4", ["v"] = "5", ["vi"] = "6", ["vii"] = "7", ["viii"] = "8",
        ["ix"] = "9", ["x"] = "10", ["xi"] = "11", ["xii"] = "12", ["xiii"] = "13", ["xiv"] = "14", ["xv"] = "15",
        ["xvi"] = "16", ["xvii"] = "17", ["xviii"] = "18", ["xix"] = "19", ["xx"] = "20",
    };

    public sealed class WikiIndex
    {
        public Dictionary<string, string> Exact { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, string> Plain { get; } = new(StringComparer.Ordinal);
        public Dictionary<string, string> Tolerant { get; } = new(StringComparer.Ordinal);
    }

    static WikiIndex? _index;
    static readonly SemaphoreSlim ListGate = new(1, 1);

    // Table rows link with absolute URLs, the sidebar with relative ones (its title sits in a nested div, so group 2 may be empty).
    [GeneratedRegex(@"href=""(?:https://github\.com)?/optiscaler/OptiScaler/wiki/([^""#?/]+)""[^>]*>([^<]*)<", RegexOptions.IgnoreCase)]
    private static partial Regex WikiLink();

    [GeneratedRegex(@"\s*[\(\[][^\)\]]*[\)\]]")]
    private static partial Regex AnyBrackets();

    [GeneratedRegex(@"(?:^|\s)(?:remastered|remake|hd\s+remaster(?:ed)?|enhanced(?:\s+edition)?|redux|reloaded|19[89]\d|20[0-3]\d)$", RegexOptions.IgnoreCase)]
    private static partial Regex TrailingReleaseTag();

    [GeneratedRegex(@"\s*(?::|(?:\s+[-–—‐]\s+)|\()\s*")]
    private static partial Regex SubtitleSep();

    /// <summary>The game's page, or the Compatibility List when it has none.</summary>
    public static async Task<string> PageForAsync(string gameName, CancellationToken ct = default) =>
        await SlugForAsync(gameName, ct) is { } slug ? WikiBase + slug : ListUrl;

    /// <summary>
    /// Tokenizes a game title or wiki slug into canonical lowercase tokens: folds accents (Ragnarök → ragnarok),
    /// Greek Δ → delta, keeps possessives/acronyms joined (Marvel's → marvels, S.T.A.L.K.E.R. → stalker),
    /// and normalizes standalone Roman numerals to Arabic digits (Red Dead Redemption II ↔ Red Dead Redemption 2).
    /// </summary>
    public static List<string> NormalizeTokens(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return [];
        var clean = Media.GameNames.Clean(text);
        clean = clean.Replace("Δ", " delta ").Replace("δ", " delta ");
        // Fold diacritics ("Ragnarök" → "Ragnarok").
        var formD = clean.Normalize(NormalizationForm.FormD);
        var sb = new StringBuilder(formD.Length);
        foreach (var ch in formD)
        {
            if (CharUnicodeInfo.GetUnicodeCategory(ch) == UnicodeCategory.NonSpacingMark) continue;
            // Apostrophes and dots inside acronyms ("S.T.A.L.K.E.R.", "Marvel's") join letters instead of splitting.
            if (ch is '\'' or '’' or '.') continue;
            sb.Append(char.IsLetterOrDigit(ch) ? char.ToLowerInvariant(ch) : ' ');
        }
        var raw = sb.ToString().Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var tokens = new List<string>(raw.Length);
        for (int i = 0; i < raw.Length; i++)
        {
            var tok = raw[i];
            if (RomanToArabic.TryGetValue(tok, out var arabic)) tokens.Add(arabic);
            else if (tok == "i" && i > 0) tokens.Add("1"); // "Part I" → "part 1", but keep leading "I" ("I Am Alive")
            else tokens.Add(tok);
        }
        return tokens;
    }

    static string CompactKey(string text) => string.Concat(NormalizeTokens(text));

    static string PlainCompactKey(string text)
    {
        var stripped = AnyBrackets().Replace(text, " ").Trim();
        return CompactKey(Media.GameNames.PlainOrClean(stripped));
    }

    static string TolerantCompactKey(string text)
    {
        var s = Media.GameNames.PlainOrClean(AnyBrackets().Replace(text, " ").Trim());
        s = s.Replace('-', ' ').Replace('‐', ' ').Replace('–', ' ').Replace('—', ' ').Trim();
        for (int i = 0; i < 3; i++)
        {
            var next = TrailingReleaseTag().Replace(s, "").Trim();
            if (next == s) break;
            s = next;
        }
        return CompactKey(s);
    }

    /// <summary>Builds the multi-tier lookup index from a list of (slug, optional link text) pairs.</summary>
    public static WikiIndex BuildIndex(IEnumerable<(string Slug, string? LinkText)> entries)
    {
        var index = new WikiIndex();
        var items = new List<(string Slug, string Decoded, string? Title)>();
        foreach (var (slug, linkText) in entries)
        {
            var decoded = Uri.UnescapeDataString(slug).Replace('-', ' ').Replace('‐', ' ');
            var exactKey = CompactKey(decoded);
            if (exactKey.Length == 0 || Housekeeping.Contains(exactKey)) continue;
            items.Add((slug, decoded, linkText));
            index.Exact.TryAdd(exactKey, slug);
            if (!string.IsNullOrWhiteSpace(linkText))
            {
                var titleKey = CompactKey(linkText);
                // Skip generic link texts ("compatibility entry", "this entry") that don't name the page.
                if (titleKey.Length >= 3 && exactKey.StartsWith(titleKey[..3], StringComparison.Ordinal) && !Housekeeping.Contains(titleKey))
                    index.Exact.TryAdd(titleKey, slug);
            }
        }
        // Populate lower-priority tiers after Exact is complete so an edition/remaster never overrides an exact original entry.
        foreach (var (slug, decoded, _) in items)
        {
            var plainKey = PlainCompactKey(decoded);
            if (plainKey.Length >= 3 && !index.Exact.ContainsKey(plainKey))
                index.Plain.TryAdd(plainKey, slug);
        }
        foreach (var (slug, decoded, _) in items)
        {
            var tolKey = TolerantCompactKey(decoded);
            if (tolKey.Length >= 3 && !index.Exact.ContainsKey(tolKey) && !index.Plain.ContainsKey(tolKey))
                index.Tolerant.TryAdd(tolKey, slug);
        }
        return index;
    }

    /// <summary>
    /// Matches a game title against the wiki index using strict exact + Roman/Arabic normalization first,
    /// then edition/bracket-stripped, then year/remaster-tolerant, and finally safe subtitle-only base lookup
    /// (never prefix-matching a sequel like "Red Dead Redemption 2" onto "Red Dead Redemption").
    /// </summary>
    public static string? MatchSlug(string gameName, WikiIndex index)
    {
        if (string.IsNullOrWhiteSpace(gameName)) return null;

        // Tier 1: exact normalized match (with Roman ↔ Arabic numeral equivalence and diacritic folding).
        var exactKey = CompactKey(gameName);
        if (exactKey.Length == 0) return null;
        if (index.Exact.TryGetValue(exactKey, out var exact)) return exact;

        // Tier 2: plain (edition / store-tag / bracket stripped) on game name and wiki slug.
        var plainKey = PlainCompactKey(gameName);
        if (plainKey.Length > 0)
        {
            if (index.Exact.TryGetValue(plainKey, out var plainExact)) return plainExact;
            if (index.Plain.TryGetValue(plainKey, out var plain)) return plain;
        }
        if (index.Plain.TryGetValue(exactKey, out var exactInPlain)) return exactInPlain;

        // Tier 3: trailing year / Remake / Remastered tolerant match on wiki slug (e.g. "God of War" → "God-of-War-2018").
        if (index.Tolerant.TryGetValue(exactKey, out var tolExact)) return tolExact;
        if (plainKey.Length > 0 && index.Tolerant.TryGetValue(plainKey, out var tolPlain)) return tolPlain;

        // Tier 4: expansion / DLC subtitle after an explicit separator ("Cyberpunk 2077: Phantom Liberty" → "Cyberpunk-2077").
        // Never matches numbered sequels ("Red Dead Redemption 2" has no separator before "2", and suffixes starting with
        // numbers or "part"/"chapter"/"episode" are rejected).
        var sep = SubtitleSep().Match(Media.GameNames.Clean(gameName));
        if (sep.Success && sep.Index > 0)
        {
            var basePart = Media.GameNames.Clean(gameName)[..sep.Index].Trim();
            var suffixPart = Media.GameNames.Clean(gameName)[(sep.Index + sep.Length)..].Trim();
            var baseTokens = NormalizeTokens(basePart);
            var suffixTokens = NormalizeTokens(suffixPart);
            bool baseSubstantial = baseTokens.Count >= 2 || baseTokens.Any(t => t.Any(char.IsDigit));
            bool suffixIsInstallment = suffixTokens.Count > 0 && (
                suffixTokens[0].All(char.IsDigit)
                || suffixTokens[0] is "part" or "chapter" or "episode" or "act" or "vol" or "volume");
            if (baseSubstantial && !suffixIsInstallment)
            {
                var baseKey = string.Concat(baseTokens);
                if (index.Exact.TryGetValue(baseKey, out var baseExact)) return baseExact;
                if (index.Plain.TryGetValue(baseKey, out var basePlain)) return basePlain;
                if (index.Tolerant.TryGetValue(baseKey, out var baseTol)) return baseTol;
            }
        }
        return null;
    }

    /// <summary>The wiki page name (still percent-encoded) for the game, or null when the Compatibility List has none.</summary>
    public static async Task<string?> SlugForAsync(string gameName, CancellationToken ct = default)
    {
        if (_index is null)
        {
            await ListGate.WaitAsync(ct);
            try
            {
                if (_index is null)
                {
                    var html = await Http.GetCachedAsync(ListUrl, "optiscaler-compat.html", TimeSpan.FromHours(24), ct: ct);
                    if (html is null) return null; // offline: try again next time
                    var entries = new List<(string Slug, string? LinkText)>();
                    foreach (Match m in WikiLink().Matches(html))
                    {
                        var slug = System.Net.WebUtility.HtmlDecode(m.Groups[1].Value);
                        var linkText = System.Net.WebUtility.HtmlDecode(m.Groups[2].Value);
                        entries.Add((slug, linkText));
                    }
                    _index = BuildIndex(entries);
                }
            }
            finally
            {
                ListGate.Release();
            }
        }

        return MatchSlug(gameName, _index);
    }

    /// <summary>The game's wiki page read into fields, or null when it has none. The page's content is cached for three days.</summary>
    public static async Task<OptiWikiEntry?> GetEntryAsync(string gameName, CancellationToken ct = default)
    {
        try
        {
            var slug = await SlugForAsync(gameName, ct);
            if (slug is null) return null;
            var dir = Path.Combine(AppInfo.CacheDir, "optiwiki");
            var file = Path.Combine(dir, Media.Pcgw.Hash(slug) + ".html");
            string? body = null;
            if (File.Exists(file) && DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < TimeSpan.FromDays(3))
                body = await File.ReadAllTextAsync(file, ct);
            else
            {
                // The page is ~800 KB of GitHub chrome around a few KB of wiki text: only the text is kept.
                var tmpName = Path.Combine("optiwiki", $"page-{Guid.NewGuid():N}.tmp");
                var html = await Http.GetCachedAsync(WikiBase + slug, tmpName, TimeSpan.Zero, ct: ct);
                try { File.Delete(Path.Combine(AppInfo.CacheDir, tmpName)); } catch { }
                if (html is not null && Content(html) is { Length: > 0 } content)
                {
                    body = content;
                    Directory.CreateDirectory(dir);
                    // Two readers of the same page at once (3.0: the OptiScaler tab and the dashboard ask together): the one
                    // that finds the file busy keeps its own copy in memory, the other's is the one on disk.
                    try { await File.WriteAllTextAsync(file, body, ct); }
                    catch (IOException ex) { Log.Info($"OptiScaler wiki for {gameName}: cache busy ({ex.Message})"); }
                }
                else if (File.Exists(file)) body = await File.ReadAllTextAsync(file, ct);
            }
            if (body is null) return null;
            var title = Uri.UnescapeDataString(slug).Replace('-', ' ').Replace('‐', '-');
            return new OptiWikiEntry { Url = WikiBase + slug, Title = title, Fields = await Task.Run(() => ParseFields(body), ct) };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"OptiScaler wiki for {gameName}: {ex.Message}");
            return null;
        }
    }

    /// <summary>The page's markdown-body div (the wiki text), without GitHub's navigation.</summary>
    static string Content(string html)
    {
        var start = html.IndexOf("<div class=\"markdown-body\">", StringComparison.Ordinal);
        if (start < 0) return "";
        var end = html.IndexOf("Layout-sidebar", start, StringComparison.Ordinal);
        if (end > start) end = html.LastIndexOf('<', end);
        if (end < 0) end = Math.Min(html.Length, start + 200_000);
        return html[start..end];
    }

    /// <summary>Two-column table rows become fields; text outside the table becomes one more field.</summary>
    public static List<OptiWikiField> ParseFields(string body)
    {
        var fields = new List<OptiWikiField>();
        foreach (Match row in Regex.Matches(body, @"<tr>(.*?)</tr>", RegexOptions.Singleline | RegexOptions.IgnoreCase))
        {
            var cells = Regex.Matches(row.Groups[1].Value, @"<t[dh][^>]*>(.*?)</t[dh]>", RegexOptions.Singleline | RegexOptions.IgnoreCase);
            if (cells.Count < 2) continue;
            var name = Media.HtmlText.Plain(cells[0].Groups[1].Value);
            if (name.Length == 0) continue;
            fields.Add(new OptiWikiField(name, Media.HtmlText.ToLines(cells[1].Groups[1].Value)));
        }
        var outside = Regex.Replace(body, @"<table.*?</table>", "", RegexOptions.Singleline | RegexOptions.IgnoreCase);
        var extra = Media.HtmlText.ToLines(outside);
        if (extra.Count > 0) fields.Add(new OptiWikiField(fields.Count == 0 ? "Notes" : "More on the page", extra));
        return fields;
    }
}
