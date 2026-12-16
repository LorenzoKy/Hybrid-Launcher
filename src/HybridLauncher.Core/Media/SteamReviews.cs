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
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset=0&p=1&numperpage=24&browsefilter=toprated&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"top-v3-{appId}.html"), TimeSpan.FromDays(1), ct: ct);
            var top = html is null ? [] : ParseCards(html, 24);
            // Steam's "Recently posted" column.
            var newest = await Http.GetCachedAsync(
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset=0&p=1&numperpage=24&browsefilter=mostrecent&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"new-v3-{appId}.html"), TimeSpan.FromHours(6), ct: ct);
            var recentCards = newest is null ? [] : ParseCards(newest, 24);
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
                // steamcommunity.com/{positivereviews|negativereviews}/ returns HTTP 200 without store.steampowered.com's 302 agegate.
                // Fetch two pages (20 cards) per batch so the user immediately gets ~20 full reviews on screen.
                var seg = filter == "negative" ? "negativereviews" : "positivereviews";
                int p1 = Math.Max(1, (page - 1) * 2 + 1);
                int p2 = p1 + 1;
                var t1 = Http.GetCachedAsync(
                    $"https://steamcommunity.com/app/{appId}/{seg}/?p={p1}&browsefilter=toprated&l=english",
                    Path.Combine("reviews", $"q4-{appId}-{seg}-p{p1}.html"), TimeSpan.FromHours(6), ct: ct);
                var t2 = Http.GetCachedAsync(
                    $"https://steamcommunity.com/app/{appId}/{seg}/?p={p2}&browsefilter=toprated&l=english",
                    Path.Combine("reviews", $"q4-{appId}-{seg}-p{p2}.html"), TimeSpan.FromHours(6), ct: ct);
                await Task.WhenAll(t1, t2);
                var combined = new List<SteamReview>();
                var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                foreach (var h in new[] { t1.Result, t2.Result })
                {
                    if (string.IsNullOrEmpty(h)) continue;
                    foreach (var card in ParseCards(h, 20))
                    {
                        if (filter == "positive" && !card.Recommended) continue;
                        if (filter == "negative" && card.Recommended) continue;
                        var key = $"{card.Url}|{card.Author}|{card.Posted}";
                        if (seen.Add(key)) combined.Add(card);
                    }
                }
                return (combined, "", combined.Count >= 10);
            }
            var bf = filter == "recent" ? "mostrecent" : "toprated";
            int p = Math.Max(1, page);
            int offset = (p - 1) * 24;
            var html = await Http.GetCachedAsync(
                $"https://steamcommunity.com/app/{appId}/homecontent/?userreviewsoffset={offset}&p={p}&numperpage=24&browsefilter={bf}&appHubSubSection=10&l=english&filterLanguage=default&searchText=&maxInappropriateScore=50",
                Path.Combine("reviews", $"q3-{appId}-{bf}-p{p}.html"), TimeSpan.FromHours(6), ct: ct);
            var list = html is null ? [] : ParseCards(html, 24);
            return (list, "", list.Count >= 12);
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
