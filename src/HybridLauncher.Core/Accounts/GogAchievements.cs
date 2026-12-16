using System.Globalization;
using System.Text.Json;
using HybridLauncher.Core.Steam;

namespace HybridLauncher.Core.Accounts;

/// <summary>
/// GOG achievements of the signed-in account, from GOG's gameplay service (the one GOG Galaxy itself reads):
/// gameplay.gog.com/clients/&lt;game id&gt;/users/&lt;user id&gt;/achievements, with the same sign-in Hybrid Launcher uses for downloads.
/// Cached to disk per game and language so installed and played GOG games keep their achievements offline.
/// </summary>
public static class GogAchievements
{
    static string Dir => AppInfo.Ensure(Path.Combine(AppInfo.CacheDir, "gog"));
    static readonly object Gate = new();

    static string CacheFile(string productId) => Path.Combine(Dir, Achievements.AchievementLanguage.IsEnglish
        ? $"ach-{productId}.json" : $"ach-{productId}-{Achievements.AchievementLanguage.Locale}.json");

    /// <summary>The GOG product id in a game id like "gog:1207658924", or null.</summary>
    public static string? ProductId(Game game) =>
        game is { Store: GameStore.Gog } && game.Id.StartsWith("gog:", StringComparison.Ordinal) && game.Id[4..] is { Length: > 0 } id && id.All(char.IsAsciiDigit) ? id : null;

    /// <summary>Clears cached account unlocks on sign-out so another GOG account never inherits them.</summary>
    public static void Reset()
    {
        lock (Gate)
        {
            try
            {
                if (Directory.Exists(Dir))
                    foreach (var f in Directory.EnumerateFiles(Dir, "ach-*.json")) File.Delete(f);
            }
            catch (Exception ex) { Log.Warn($"GOG achievements reset: {ex.Message}"); }
        }
    }

    /// <summary>The last achievements read for this GOG product from disk (no network, works offline).</summary>
    public static AchievementSet? ReadCached(string productId)
    {
        if (!SettingsStore.Current.ReadGogAchievements) return null;
        try
        {
            var file = CacheFile(productId);
            if (!File.Exists(file) && !Achievements.AchievementLanguage.IsEnglish)
            {
                var fallback = Path.Combine(Dir, $"ach-{productId}.json");
                if (File.Exists(fallback)) file = fallback;
            }
            if (!File.Exists(file)) return null;
            string json;
            lock (Gate) json = File.ReadAllText(file);
            return Parse(productId, json);
        }
        catch (Exception ex)
        {
            Log.Warn($"GOG achievements cache {productId}: {ex.Message}");
            return null;
        }
    }

    public static async Task<AchievementSet?> ReadAsync(string productId, CancellationToken ct, TimeSpan? maxAge = null)
    {
        if (!SettingsStore.Current.ReadGogAchievements) return null;
        var file = CacheFile(productId);
        if (Net.Http.IsLikelyOffline || !GogAccount.SignedIn || GogAccount.UserId is not { } user)
            return ReadCached(productId);
        if (maxAge is { } age && File.Exists(file) && DateTime.UtcNow - File.GetLastWriteTimeUtc(file) < age)
            return ReadCached(productId);
        try
        {
            var json = await GogAccount.GetAuthorizedAsync($"https://gameplay.gog.com/clients/{productId}/users/{user}/achievements?locale={Achievements.AchievementLanguage.Locale}", ct);
            var parsed = Parse(productId, json);
            if (parsed is not null)
                lock (Gate)
                {
                    var tmp = $"{file}.{Guid.NewGuid():N}.tmp";
                    File.WriteAllText(tmp, json);
                    File.Move(tmp, file, overwrite: true);
                }
            return parsed ?? ReadCached(productId);
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"GOG achievements {productId}: {ex.Message}");
            return ReadCached(productId);
        }
    }

    /// <summary>The service's answer: {"items":[{"achievement_key","name","description","image_url_unlocked","image_url_locked","visible","rarity","date_unlocked"}]}.</summary>
    internal static AchievementSet? Parse(string productId, string json)
    {
        using var doc = JsonDocument.Parse(json);
        if (!doc.RootElement.TryGetProperty("items", out var items) || items.ValueKind != JsonValueKind.Array) return null;
        string Str(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
        var list = new List<Achievement>();
        foreach (var a in items.EnumerateArray())
        {
            var key = Str(a, "achievement_key");
            if (key.Length == 0) key = Str(a, "achievement_id");
            if (key.Length == 0) continue;
            DateTime? at = null;
            if (Str(a, "date_unlocked") is { Length: > 0 } stamp && DateTimeOffset.TryParse(stamp, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var when))
                at = when.LocalDateTime;
            double? rarity = a.TryGetProperty("rarity", out var r) && r.ValueKind == JsonValueKind.Number ? r.GetDouble() : null;
            list.Add(new Achievement
            {
                Key = key,
                ApiName = key,
                Name = Str(a, "name") is { Length: > 0 } n ? n : key,
                Description = Str(a, "description"),
                Hidden = a.TryGetProperty("visible", out var vis) && vis.ValueKind == JsonValueKind.False,
                IconUrl = Str(a, "image_url_unlocked") is { Length: > 0 } iu ? iu : null,
                IconGrayUrl = Str(a, "image_url_locked") is { Length: > 0 } il ? il : null,
                Unlocked = at is not null,
                UnlockedAt = at,
                GlobalPercent = rarity,
            });
        }
        return list.Count > 0 ? new AchievementSet(productId, list) : null;
    }
}
