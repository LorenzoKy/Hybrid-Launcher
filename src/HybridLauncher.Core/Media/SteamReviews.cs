using System.Net;
using System.Text.Json;
using System.Text.RegularExpressions;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Media;

public sealed record SteamReview(
    string Author,
    bool Recommended,
    string Hours,
    string Posted,
    string Text,
    string Helpful,
    string Url,
    string? Avatar = null,
    int VotesUp = 0,
    bool EarlyAccess = false);

public sealed record SteamReviewMonth(string Label, long Up, long Down)
{
    public long Total => Up + Down;
    public double Share => Total > 0 ? (double)Up / Total : 0;
}

/// <summary>Steam's user reviews of a game: the overall rating (all time and the last 30 days) and helpful/recent batches.</summary>
public sealed class SteamReviewSet
{
    public long Up { get; init; }
    public long Down { get; init; }
    public long RecentUp { get; init; }
    public long RecentDown { get; init; }
    public List<SteamReview> Top { get; init; } = [];
    /// <summary>The newest reviews (Steam's "Recently posted" column).</summary>
    public List<SteamReview> Recent { get; init; } = [];
    public List<SteamReviewMonth> Months { get; init; } = [];
    public required string AppId { get; init; }

    public long Total => Up + Down;
    public double Share => Total > 0 ? (double)Up / Total : 0;

    /// <summary>Steam's own words for a score ("Very Positive"...): share of positive reviews and how many there are.</summary>
    public static string Label(long up, long down)
    {
        long n = up + down;
        if (n < 10) return n == 0 ? "No user reviews" : "Too few reviews";
        double p = (double)up / n * 100;
        return p switch
        {
            >= 95 when n >= 500 => "Overwhelmingly Positive",
            >= 80 when n >= 50 => "Very Positive",
            >= 80 => "Positive",
            >= 70 => "Mostly Positive",
            >= 40 => "Mixed",
            >= 20 => "Mostly Negative",
            _ when n >= 500 => "Overwhelmingly Negative",
            _ when n >= 50 => "Very Negative",
            _ => "Negative",
        };
    }

    public string Summary => Label(Up, Down);
    public string RecentSummary => Label(RecentUp, RecentDown);

    public string StorePage => $"https://store.steampowered.com/app/{AppId}/#app_reviews_hash";
}

/// <summary>
/// Read from Steam's public pages, no account needed: the review histogram of the store (positive / negative counts by month)
/// and the community hub's most helpful reviews. Cached for a day.
/// </summary>
public static partial class SteamReviews
{
    public static async Task<SteamReviewSet?> GetAsync(string appId, CancellationToken ct = default)
    {
        try
        {
            var histogram = await Http.GetCachedAsync($"https://store.steampowered.com/appreviewhistogram/{appId}?l=english&review_score_preference=0",
                Path.Combine("reviews", $"hist-{appId}.json"), TimeSpan.FromDays(1), ct: ct);
            long up = 0, down = 0, rUp = 0, rDown = 0;
            var months = new List<SteamReviewMonth>();
            if (histogram is not null)
            {
                using var doc = JsonDocument.Parse(histogram);
                if (doc.RootElement.TryGetProperty("results", out var r))
                {
                    if (r.TryGetProperty("rollups", out var rollups))
                    {
                        var rawMonths = new List<SteamReviewMonth>();
                        foreach (var x in rollups.EnumerateArray())
                        {
                            long mu = L(x, "recommendations_up"), md = L(x, "recommendations_down");
                            up += mu; down += md;
                            long ts = L(x, "date");
                            if (ts > 0 && mu + md > 0)
                                rawMonths.Add(new SteamReviewMonth(DateTimeOffset.FromUnixTimeSeconds(ts).ToLocalTime().ToString("MMM yy"), mu, md));
                        }
                        if (rawMonths.Count > 12) rawMonths = rawMonths[^12..];
                        months = rawMonths;
                    }
                    if (r.TryGetProperty("recent", out var recent))
                        foreach (var x in recent.EnumerateArray()) { rUp += L(x, "recommendations_up"); rDown += L(x, "recommendations_down"); }
                }
            }
            var html = await Http.GetCachedAsync(
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset=0&p=1&numperpage=12&browsefilter=toprated&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"top-v2-{appId}.html"), TimeSpan.FromDays(1), ct: ct);
            var top = html is null ? [] : ParseCards(html, 12);
            // Steam's "Recently posted" column.
            var newest = await Http.GetCachedAsync(
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset=0&p=1&numperpage=12&browsefilter=mostrecent&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"new-v2-{appId}.html"), TimeSpan.FromHours(6), ct: ct);
            var recentCards = newest is null ? [] : ParseCards(newest, 12);
            if (up + down == 0 && top.Count == 0 && recentCards.Count == 0) return null;
            return new SteamReviewSet { AppId = appId, Up = up, Down = down, RecentUp = rUp, RecentDown = rDown, Top = top, Recent = recentCards, Months = months };
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Steam reviews for {appId}: {ex.Message}");
            return null;
        }

        static long L(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.TryGetInt64(out var n) ? n : 0;
    }

    /// <summary>Loads an interactive page of Steam reviews for a given filter ("top", "recent", "positive", "negative").</summary>
    public static async Task<(List<SteamReview> Items, string NextCursor, bool HasMore)> QueryAsync(
        string appId, string filter, string? cursor = null, int page = 1, CancellationToken ct = default)
    {
        try
        {
            if (filter is "positive" or "negative")
            {
                var cur = string.IsNullOrEmpty(cursor) ? "*" : cursor;
                var url = $"https://store.steampowered.com/appreviews/{appId}?json=1&filter=all&language=english&day_range=365&review_type={filter}&purchase_type=all&num_per_page=15&cursor={Uri.EscapeDataString(cur)}";
                var safeCur = cur == "*" ? "p1" : Convert.ToHexString(System.Security.Cryptography.SHA1.HashData(System.Text.Encoding.UTF8.GetBytes(cur)))[..8].ToLowerInvariant();
                var json = await Http.GetCachedAsync(url, Path.Combine("reviews", $"q-{appId}-{filter}-{safeCur}.json"), TimeSpan.FromHours(6), ct: ct);
                if (json is null) return ([], "", false);
                using var doc = JsonDocument.Parse(json);
                var items = new List<SteamReview>();
                if (doc.RootElement.TryGetProperty("reviews", out var arr) && arr.ValueKind == JsonValueKind.Array)
                {
                    foreach (var el in arr.EnumerateArray())
                    {
                        var text = CleanBbCode(el.TryGetProperty("review", out var rv) ? rv.GetString() ?? "" : "");
                        if (text.Length == 0) continue;
                        bool rec = el.TryGetProperty("voted_up", out var vu) && vu.ValueKind == JsonValueKind.True;
                        long votes = el.TryGetProperty("votes_up", out var vup) && vup.TryGetInt64(out var vn) ? vn : 0;
                        bool ea = el.TryGetProperty("written_during_early_access", out var eap) && eap.ValueKind == JsonValueKind.True;
                        long ts = el.TryGetProperty("timestamp_created", out var tsp) && tsp.TryGetInt64(out var tsn) ? tsn : 0;
                        string steamId = "", hoursText = "";
                        if (el.TryGetProperty("author", out var au))
                        {
                            if (au.TryGetProperty("steamid", out var sid)) steamId = sid.GetString() ?? "";
                            long mins = au.TryGetProperty("playtime_forever", out var pt) && pt.TryGetInt64(out var ptn) ? ptn : 0;
                            if (mins > 0) hoursText = mins >= 60 ? $"{mins / 60.0:0.1} hrs on record" : $"{mins} min on record";
                        }
                        var posted = ts > 0 ? DateTimeOffset.FromUnixTimeSeconds(ts).ToLocalTime().ToString("d MMM yyyy") : "";
                        var urlItem = steamId.Length > 0 ? $"https://steamcommunity.com/profiles/{steamId}/recommended/{appId}/" : $"https://store.steampowered.com/app/{appId}/#app_reviews_hash";
                        var helpfulText = votes > 0 ? $"{votes:N0} found helpful" : "";
                        items.Add(new SteamReview(
                            steamId.Length >= 4 ? $"Steam #{steamId[^4..]}" : "Steam Player",
                            rec, hoursText, posted, text, helpfulText, urlItem, null, (int)Math.Min(votes, int.MaxValue), ea));
                    }
                }
                var next = doc.RootElement.TryGetProperty("cursor", out var cp) ? cp.GetString() ?? "" : "";
                bool hasMore = next.Length > 0 && next != cur && items.Count >= 10;
                return (items, next, hasMore);
            }
            var bf = filter == "recent" ? "mostrecent" : "toprated";
            int p = Math.Max(1, page);
            int offset = (p - 1) * 12;
            var html = await Http.GetCachedAsync(
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset={offset}&p={p}&numperpage=12&browsefilter={bf}&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"q-{appId}-{bf}-p{p}.html"), TimeSpan.FromHours(6), ct: ct);
            var list = html is null ? [] : ParseCards(html, 12);
            return (list, "", list.Count >= 10);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Steam reviews query ({appId}, {filter}): {ex.Message}");
            return ([], "", false);
        }
    }

    static int ParseHelpfulCount(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return 0;
        var m = Regex.Match(text, @"([\d,.\s]+)\s+people|([\d,.\s]+)\s+person|([\d,.\s]+)\s+found", RegexOptions.IgnoreCase);
        var raw = m.Success ? (m.Groups[1].Value + m.Groups[2].Value + m.Groups[3].Value).Trim() : "";
        if (raw.Length == 0) return 0;
        var digits = Regex.Replace(raw, @"[^\d]", "");
        return int.TryParse(digits, out var n) ? n : 0;
    }

    static string CleanBbCode(string text)
    {
        if (string.IsNullOrWhiteSpace(text)) return "";
        var s = Regex.Replace(text, @"\[url=[^\]]*\](.*?)\[/url\]", "$1", RegexOptions.IgnoreCase | RegexOptions.Singleline);
        s = Regex.Replace(s, @"\[/?(?:b|i|u|strike|spoiler|code|quote|list|noparse|table|tr|td|th|h[1-6]|hr)[^\]]*\]", "", RegexOptions.IgnoreCase);
        s = s.Replace("[*]", "• ").Replace("\r\n", "\n").Trim();
        return Regex.Replace(s, @"\n{3,}", "\n\n");
    }

    [GeneratedRegex(@"class=""apphub_Card[^""]*""[^>]*data-modal-content-url=""([^""]*)""(.*?)(?=class=""apphub_Card |\z)", RegexOptions.Singleline)]
    private static partial Regex Card();

    [GeneratedRegex(@"apphub_CardContentAuthorName[^>]*>\s*<a[^>]*>([^<]*)</a>", RegexOptions.Singleline)]
    private static partial Regex Author();

    [GeneratedRegex(@"<div class=""title"">([^<]*)</div>")]
    private static partial Regex Title();

    [GeneratedRegex(@"<div class=""hours"">([^<]*)</div>")]
    private static partial Regex Hours();

    [GeneratedRegex(@"<div class=""date_posted"">([^<]*)</div>(.*?)</div>", RegexOptions.Singleline)]
    private static partial Regex Body();

    [GeneratedRegex(@"<div class=""found_helpful"">\s*([^<]*)", RegexOptions.Singleline)]
    private static partial Regex Helpful();

    [GeneratedRegex(@"appHubIconHolder[^""]*""><img src=""([^""]+)""")]
    private static partial Regex Avatar();

    /// <summary>The review cards of the community hub page: author, avatar, thumb, hours, date and the text (line breaks kept).</summary>
    public static List<SteamReview> ParseCards(string html, int max = 12)
    {
        var list = new List<SteamReview>();
        foreach (Match m in Card().Matches(html))
        {
            var block = m.Groups[2].Value;
            var body = Body().Match(block);
            if (!body.Success) continue;
            var text = Regex.Replace(body.Groups[2].Value, @"<br\s*/?>", "\n", RegexOptions.IgnoreCase);
            text = WebUtility.HtmlDecode(Regex.Replace(text, "<[^>]+>", "")).Trim();
            text = Regex.Replace(text, @"\n{3,}", "\n\n");
            if (text.Length == 0) continue;
            var helpful = WebUtility.HtmlDecode(Helpful().Match(block).Groups[1].Value.Trim());
            list.Add(new SteamReview(
                WebUtility.HtmlDecode(Author().Match(block).Groups[1].Value.Trim()),
                Title().Match(block).Groups[1].Value.Trim().StartsWith("Recommended", StringComparison.OrdinalIgnoreCase),
                Hours().Match(block).Groups[1].Value.Trim(),
                body.Groups[1].Value.Replace("Posted:", "").Trim(),
                text,
                helpful,
                m.Groups[1].Value,
                Avatar().Match(block) is { Success: true } a ? a.Groups[1].Value : null,
                ParseHelpfulCount(helpful),
                block.Contains("early_access_review", StringComparison.OrdinalIgnoreCase)));
            if (list.Count >= max) break;
        }
        return list;
    }
}
