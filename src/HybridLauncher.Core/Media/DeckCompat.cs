using System.Text.Json;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Media;

public enum DeckRating { Unknown = 0, Unsupported = 1, Playable = 2, Verified = 3 }

/// <summary>
/// A Steam game's Steam Deck compatibility (3.0.0-rc.9), from the store's public report
/// (store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport): Verified, Playable, Unsupported or not tested.
/// Cached 30 days next to the store data; a failure reads as Unknown.
/// </summary>
public static class DeckCompat
{
    public static async Task<DeckRating> GetAsync(string appId, CancellationToken ct = default)
    {
        try
        {
            var json = await Http.GetCachedAsync($"https://store.steampowered.com/saleaction/ajaxgetdeckappcompatibilityreport?nAppID={appId}&l=english",
                Path.Combine("store", $"deck-{appId}.json"), TimeSpan.FromDays(30), ct: ct);
            return json is null ? DeckRating.Unknown : Parse(json);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Steam Deck report for {appId}: {ex.Message}");
            return DeckRating.Unknown;
        }
    }

    public static DeckRating Parse(string json)
    {
        using var doc = JsonDocument.Parse(json);
        if (doc.RootElement.TryGetProperty("results", out var r) && r.ValueKind == JsonValueKind.Object
            && r.TryGetProperty("resolved_category", out var c) && c.ValueKind == JsonValueKind.Number)
            return c.GetInt32() is >= 0 and <= 3 and var v ? (DeckRating)v : DeckRating.Unknown;
        return DeckRating.Unknown;
    }
}
