using System.Globalization;
using System.Text;
using System.Text.Json;
using HybridLauncher.Core.Steam;

namespace HybridLauncher.Core.Achievements;

/// <summary>
/// Persistent per-game offline snapshot of loaded achievements (metadata, unlock states, timestamps, rarity, points, progress,
/// and icon URLs). Ensures every installed or played game's achievements remain viewable offline regardless of store cache state
/// or temporary sign-out/token expiration.
/// </summary>
public static class AchievementCache
{
    static string Dir => AppInfo.Ensure(Path.Combine(AppInfo.CacheDir, "achievements"));
    static readonly object Gate = new();

    static string CacheFile(string gameId)
    {
        var safe = string.Concat(gameId.Select(ch => Path.GetInvalidFileNameChars().Contains(ch) || ch == ':' ? '_' : ch));
        var suffix = AchievementLanguage.IsEnglish ? "" : $".{AchievementLanguage.Steam}";
        return Path.Combine(Dir, $"{safe}{suffix}.json");
    }

    public static void Save(Game game, AchievementSet? set)
    {
        if (set is not { Items.Count: > 0 }) return;
        try
        {
            var file = CacheFile(game.Id);
            using var ms = new MemoryStream();
            using (var w = new Utf8JsonWriter(ms))
            {
                w.WriteStartObject();
                w.WriteString("appId", set.AppId);
                w.WriteString("savedAt", DateTime.UtcNow.ToString("O"));
                w.WriteStartArray("items");
                foreach (var a in set.Items)
                {
                    w.WriteStartObject();
                    w.WriteString("key", a.Key);
                    w.WriteString("api", a.ApiName);
                    w.WriteString("name", a.Name);
                    w.WriteString("desc", a.Description);
                    w.WriteBoolean("hidden", a.Hidden);
                    if (a.IconUrl is not null) w.WriteString("icon", a.IconUrl);
                    if (a.IconGrayUrl is not null) w.WriteString("iconGray", a.IconGrayUrl);
                    w.WriteBoolean("unlocked", a.Unlocked);
                    if (a.UnlockedAt is { } at) w.WriteString("at", at.ToUniversalTime().ToString("O"));
                    if (a.GlobalPercent is { } pct) w.WriteNumber("pct", pct);
                    if (a.Points is { } pts) w.WriteNumber("pts", pts);
                    if (a.ProgressNow is { } now && a.ProgressMax is { } max)
                    {
                        w.WriteNumber("now", now);
                        w.WriteNumber("max", max);
                    }
                    w.WriteEndObject();
                }
                w.WriteEndArray();
                w.WriteEndObject();
            }
            var json = Encoding.UTF8.GetString(ms.ToArray());
            lock (Gate)
            {
                var tmp = $"{file}.{Guid.NewGuid():N}.tmp";
                File.WriteAllText(tmp, json);
                File.Move(tmp, file, overwrite: true);
            }
        }
        catch (Exception ex) { Log.Warn($"Achievement cache write ({game.Name}): {ex.Message}"); }
    }

    public static AchievementSet? Read(Game game)
    {
        var file = CacheFile(game.Id);
        // If localized cache doesn't exist yet offline, check English snapshot so something readable is always shown.
        if (!File.Exists(file) && !AchievementLanguage.IsEnglish)
        {
            var fallback = Path.Combine(Dir, string.Concat(game.Id.Select(ch => Path.GetInvalidFileNameChars().Contains(ch) || ch == ':' ? '_' : ch)) + ".json");
            if (File.Exists(fallback)) file = fallback;
        }
        if (!File.Exists(file)) return null;
        try
        {
            string json;
            lock (Gate) json = File.ReadAllText(file);
            using var doc = JsonDocument.Parse(json);
            var root = doc.RootElement;
            if (!root.TryGetProperty("appId", out var aid) || aid.GetString() is not { Length: > 0 } appId) return null;
            if (!root.TryGetProperty("items", out var arr) || arr.ValueKind != JsonValueKind.Array) return null;
            var list = new List<Achievement>();
            foreach (var e in arr.EnumerateArray())
            {
                string S(string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? "" : "";
                string? Sn(string k) => e.TryGetProperty(k, out var v) && v.ValueKind == JsonValueKind.String && v.GetString() is { Length: > 0 } s ? s : null;
                DateTime? at = Sn("at") is { } ds && DateTime.TryParse(ds, CultureInfo.InvariantCulture, DateTimeStyles.RoundtripKind, out var dt) ? dt.ToLocalTime() : null;
                double? pct = e.TryGetProperty("pct", out var pv) && pv.ValueKind == JsonValueKind.Number ? pv.GetDouble() : null;
                int? pts = e.TryGetProperty("pts", out var ptv) && ptv.ValueKind == JsonValueKind.Number ? ptv.GetInt32() : null;
                double? now = e.TryGetProperty("now", out var nv) && nv.ValueKind == JsonValueKind.Number ? nv.GetDouble() : null;
                double? max = e.TryGetProperty("max", out var mv) && mv.ValueKind == JsonValueKind.Number ? mv.GetDouble() : null;
                list.Add(new Achievement
                {
                    Key = S("key"),
                    ApiName = S("api"),
                    Name = S("name"),
                    Description = S("desc"),
                    Hidden = e.TryGetProperty("hidden", out var h) && h.ValueKind == JsonValueKind.True,
                    IconUrl = Sn("icon"),
                    IconGrayUrl = Sn("iconGray"),
                    Unlocked = e.TryGetProperty("unlocked", out var u) && u.ValueKind == JsonValueKind.True,
                    UnlockedAt = at,
                    GlobalPercent = pct,
                    Points = pts,
                    ProgressNow = now,
                    ProgressMax = max,
                });
            }
            return list.Count > 0 ? new AchievementSet(appId, list) : null;
        }
        catch (Exception ex)
        {
            Log.Warn($"Achievement cache read ({game.Name}): {ex.Message}");
            return null;
        }
    }
}
