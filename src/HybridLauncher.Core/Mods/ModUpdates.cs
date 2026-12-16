using System.Globalization;
using System.Net.Http;
using System.Text.Json;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Net;

namespace HybridLauncher.Core.Mods;

/// <summary>One new update found by per-game mod tracking (ReShade, Luma, RenoDX, DXVK / VKD3D-Proton).</summary>
public sealed record ModUpdateNotice(string Kind, string ModName, string GameId, string Version, string Tab, string Key);

/// <summary>
/// Per-game update tracking for game-specific mods: ReShade, RenoDX, Luma, and DXVK / VKD3D-Proton.
/// Unlike OptiScaler's shared channels, each game decides which mods it wants update alerts for, because builds, presets,
/// shaders, and anti-cheat constraints vary per game.
/// </summary>
public static class ModUpdates
{
    public const string ReShadeKind = "reshade";
    public const string LumaKind = "luma";
    public const string RenoDxKind = "renodx";
    public const string DxvkKind = "dxvk";

    public static string SeenKey(string kind, string gameId) => $"{kind}:{gameId}";
    public static string GlobalSeenKey(string kind) => $"global:{kind}";

    public static bool HasAnyFollowed(AppSettings s) =>
        s.NotifyReShadeGlobal || s.NotifyDxvk || s.NotifyDxvkGpl || s.NotifyVkd3d
        || s.Games.Values.Any(g => g.ModNotify is { } n && (n.ReShade || n.RenoDx || n.Luma));

    public static int FollowedGlobalCount(AppSettings s) =>
        (s.NotifyReShadeGlobal ? 1 : 0) + (s.NotifyDxvk ? 1 : 0) + (s.NotifyDxvkGpl ? 1 : 0) + (s.NotifyVkd3d ? 1 : 0);

    public static int FollowedGameCount(AppSettings s) =>
        s.Games.Values.Count(g => g.ModNotify is { } n && (n.RenoDx || n.Luma));

    /// <summary>Turns global release notifications on/off for shared mod families (ReShade, DXVK, DXVK-gplasync, VKD3D-Proton).</summary>
    public static async Task SetGlobalFollowedAsync(AppSettings s, string kind, bool on, CancellationToken ct)
    {
        switch (kind)
        {
            case "reshade": s.NotifyReShadeGlobal = on; break;
            case "dxvk": s.NotifyDxvk = on; break;
            case "dxvk-gplasync": s.NotifyDxvkGpl = on; break;
            case "vkd3d": s.NotifyVkd3d = on; break;
            default: return;
        }
        var sk = GlobalSeenKey(kind);
        if (!on) { s.ModSeen.Remove(sk); return; }
        try
        {
            string? latest = kind switch
            {
                "reshade" => (await ReShade.GetVersionsAsync(ct: ct)).FirstOrDefault(),
                "dxvk" => (await Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, ct: ct)).FirstOrDefault()?.Version,
                "dxvk-gplasync" => (await Dxvk.GetReleasesAsync(DxvkFlavor.GplAsync, ct: ct)).FirstOrDefault()?.Version,
                "vkd3d" => (await Dxvk.GetReleasesAsync(DxvkFlavor.Vkd3d, ct: ct)).FirstOrDefault()?.Version,
                _ => null,
            };
            if (!string.IsNullOrEmpty(latest)) s.ModSeen[sk] = latest;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Global mod notification baseline ({kind}): {ex.Message}");
        }
    }

    public static bool IsReShadeNewer(string? installed, string? latest)
    {
        if (string.IsNullOrWhiteSpace(installed) || string.IsNullOrWhiteSpace(latest)) return false;
        return Version.TryParse(latest.Trim(), out var l) && Version.TryParse(installed.Trim(), out var c) && l > c;
    }

    public static bool IsDxvkNewer(string? installed, string? latest)
    {
        if (string.IsNullOrWhiteSpace(installed) || string.IsNullOrWhiteSpace(latest)) return false;
        var a = installed.Trim().TrimStart('v', 'V');
        var b = latest.Trim().TrimStart('v', 'V');
        if (Version.TryParse(b, out var lb) && Version.TryParse(a, out var ca)) return lb > ca;
        return !string.Equals(a, b, StringComparison.OrdinalIgnoreCase);
    }

    public static int LumaBuildNumber(string? tag)
    {
        if (string.IsNullOrWhiteSpace(tag)) return 0;
        var dash = tag.LastIndexOf('-');
        var tail = dash >= 0 ? tag[(dash + 1)..] : tag;
        return int.TryParse(tail, NumberStyles.Integer, CultureInfo.InvariantCulture, out var n) ? n : 0;
    }

    public static bool IsLumaNewer(string? installedTag, string? latestTag)
    {
        if (string.IsNullOrWhiteSpace(installedTag) || string.IsNullOrWhiteSpace(latestTag)) return false;
        int ia = LumaBuildNumber(installedTag), ib = LumaBuildNumber(latestTag);
        if (ia > 0 && ib > 0) return ib > ia;
        return !string.Equals(installedTag, latestTag, StringComparison.OrdinalIgnoreCase);
    }

    /// <summary>Turns notifications for one mod on/off on a specific game and records its current baseline so only newer updates alert.</summary>
    public static async Task SetFollowedAsync(AppSettings s, Game g, string kind, bool on, CancellationToken ct)
    {
        var gs = s.For(g.Id);
        gs.ModNotify ??= new();
        switch (kind)
        {
            case ReShadeKind: gs.ModNotify.ReShade = on; break;
            case RenoDxKind: gs.ModNotify.RenoDx = on; break;
            case LumaKind: gs.ModNotify.Luma = on; break;
            case DxvkKind: gs.ModNotify.Dxvk = on; break;
            default: return;
        }
        var sk = SeenKey(kind, g.Id);
        if (!on)
        {
            s.ModSeen.Remove(sk);
            return;
        }
        try
        {
            var stamp = await CurrentStampAsync(g, gs, kind, ct);
            if (!string.IsNullOrEmpty(stamp)) s.ModSeen[sk] = stamp;
        }
        catch (Exception ex) when (ex is not OperationCanceledException)
        {
            Log.Warn($"Mod notifications baseline ({kind}, {g.Name}): {ex.Message}");
        }
    }

    public static void ClearAll(AppSettings s)
    {
        foreach (var gs in s.Games.Values)
        {
            if (gs.ModNotify is null) continue;
            gs.ModNotify.ReShade = false;
            gs.ModNotify.RenoDx = false;
            gs.ModNotify.Luma = false;
            gs.ModNotify.Dxvk = false;
        }
        s.ModSeen.Clear();
    }

    static async Task<string?> CurrentStampAsync(Game g, GameSettings gs, string kind, CancellationToken ct)
    {
        switch (kind)
        {
            case ReShadeKind:
                return (await ReShade.GetVersionsAsync(ct: ct)).FirstOrDefault();
            case LumaKind:
            {
                var mods = await Luma.GetModsAsync(ct: ct);
                var builds = await Luma.GetBuildsAsync(ct: ct);
                return ResolveLumaVersion(g, gs, mods, builds)?.Build.Tag;
            }
            case RenoDxKind:
            {
                var mods = await RenoDx.GetModsAsync(ct: ct);
                return await ResolveRenoDxStampAsync(g, gs, mods, ct);
            }
            case DxvkKind:
            {
                var flavor = ResolveDxvkFlavor(gs);
                return (await Dxvk.GetReleasesAsync(flavor, ct: ct)).FirstOrDefault()?.Version;
            }
            default:
                return null;
        }
    }

    static DxvkFlavor ResolveDxvkFlavor(GameSettings gs) => gs.Dxvk?.Flavor ?? DxvkFlavor.Dxvk;

    static LumaVersion? ResolveLumaVersion(Game g, GameSettings gs, List<LumaMod> mods, List<LumaBuild> builds)
    {
        if (mods.Count == 0 || builds.Count == 0) return null;
        var exe = GameScanner.EffectiveExe(g, gs);
        bool want32 = exe is not null && RenoDx.Is64Bit(exe) == false;
        LumaMod? mod = null;
        if (gs.Luma is { Mod.Length: > 0 } st)
            mod = mods.FirstOrDefault(m => m.Name.Equals(st.Mod, StringComparison.OrdinalIgnoreCase));
        mod ??= Luma.Match(mods, GameNames.PlainOrClean(GameNames.LookupName(g)), null).FirstOrDefault()?.Mod;
        if (mod is null) return null;
        var versions = Luma.Versions(mod, builds, want32);
        bool wantTest = gs.Luma?.Asset?.Contains("-Test.", StringComparison.OrdinalIgnoreCase) == true;
        return versions.FirstOrDefault(v => v.Test == wantTest) ?? versions.FirstOrDefault();
    }

    static RenoDxMod? ResolveRenoDxMod(Game g, GameSettings gs, List<RenoDxMod> mods)
    {
        if (mods.Count == 0) return null;
        var exe = GameScanner.EffectiveExe(g, gs);
        bool want64 = exe is null || RenoDx.Is64Bit(exe) != false;
        if (gs.RenoDxFiles.Count > 0)
        {
            var matched = mods.FirstOrDefault(m => m.Snapshot(want64) is { } snap && gs.RenoDxFiles.ContainsKey(snap.FileName));
            if (matched is not null) return matched;
        }
        return RenoDx.Match(mods, GameNames.PlainOrClean(GameNames.LookupName(g)), null).FirstOrDefault()?.Mod;
    }

    static async Task<string?> ResolveRenoDxStampAsync(Game g, GameSettings gs, List<RenoDxMod> mods, CancellationToken ct)
    {
        var mod = ResolveRenoDxMod(g, gs, mods);
        if (mod is null) return null;
        if (mod.SourceOwner is { Length: > 0 } owner && mod.SourceDir is { Length: > 0 } dir)
        {
            var json = await Http.GetCachedAsync(
                $"https://api.github.com/repos/{owner}/renodx/commits?path=src/games/{dir}&per_page=1",
                Path.Combine("renodx", $"{owner}-{dir}-notify.json"),
                TimeSpan.FromHours(6),
                accept: "application/vnd.github+json",
                ct: ct);
            if (json is not null)
            {
                using var doc = JsonDocument.Parse(json);
                if (doc.RootElement.ValueKind == JsonValueKind.Array && doc.RootElement.GetArrayLength() > 0)
                {
                    var head = doc.RootElement[0];
                    var sha = head.TryGetProperty("sha", out var s) ? s.GetString() : null;
                    if (sha is { Length: >= 7 }) return sha[..7];
                }
            }
        }
        var exe = GameScanner.EffectiveExe(g, gs);
        bool want64 = exe is null || RenoDx.Is64Bit(exe) != false;
        var snap = mod.Snapshot(want64);
        if (snap is null || Http.IsLikelyOffline) return null;
        try
        {
            using var req = new HttpRequestMessage(HttpMethod.Head, snap.Url);
            using var res = await Http.Client.SendAsync(req, HttpCompletionOption.ResponseHeadersRead, ct);
            if (!res.IsSuccessStatusCode) return null;
            var etag = res.Headers.ETag?.Tag?.Trim('"') ?? "";
            var lm = res.Content.Headers.LastModified?.UtcDateTime.ToString("yyyyMMddHHmm") ?? "";
            var len = res.Content.Headers.ContentLength?.ToString(CultureInfo.InvariantCulture) ?? "";
            var combined = $"{etag}|{lm}|{len}".Trim('|');
            return combined.Length > 0 ? combined : null;
        }
        catch { return null; }
    }

    /// <summary>Checks global shared mod channels (ReShade, DXVK, DXVK-gplasync, VKD3D-Proton) and per-game mods (RenoDX, Luma).</summary>
    public static async Task<List<ModUpdateNotice>> CheckAsync(AppSettings s, IReadOnlyList<Game> games, CancellationToken ct)
    {
        if (!Net.NetworkState.IsOnline) return [];
        var notices = new List<ModUpdateNotice>();

        // 1. Global shared mod families (DXVK, DXVK-gplasync, VKD3D-Proton, ReShade)
        if (s.NotifyReShadeGlobal)
        {
            var rs = await ReShade.GetVersionsAsync(ct: ct);
            if (rs.Count > 0)
            {
                var latest = rs[0];
                var sk = GlobalSeenKey("reshade");
                if (s.ModSeen.TryGetValue(sk, out var seen) && !seen.Equals(latest, StringComparison.OrdinalIgnoreCase))
                    notices.Add(new ModUpdateNotice("reshade", "ReShade", "", latest, "modsHub", $"mod:global:reshade:{latest}"));
                s.ModSeen[sk] = latest;
            }
        }
        async Task CheckGlobalDxvk(bool enabled, string kind, DxvkFlavor flavor)
        {
            if (!enabled) return;
            var rels = await Dxvk.GetReleasesAsync(flavor, ct: ct);
            if (rels.Count == 0) return;
            var latest = rels[0].Version;
            var sk = GlobalSeenKey(kind);
            if (s.ModSeen.TryGetValue(sk, out var seen) && !seen.Equals(latest, StringComparison.OrdinalIgnoreCase))
                notices.Add(new ModUpdateNotice(kind, Dxvk.Name(flavor), "", latest, "modsHub", $"mod:global:{kind}:{latest}"));
            s.ModSeen[sk] = latest;
        }
        await CheckGlobalDxvk(s.NotifyDxvk, "dxvk", DxvkFlavor.Dxvk);
        await CheckGlobalDxvk(s.NotifyDxvkGpl, "dxvk-gplasync", DxvkFlavor.GplAsync);
        await CheckGlobalDxvk(s.NotifyVkd3d, "vkd3d", DxvkFlavor.Vkd3d);

        // 2. Per-game mods (RenoDX, Luma, plus legacy per-game ReShade if still set)
        var watched = games.Select(g => (Game: g, Settings: s.For(g.Id))).Where(x => x.Settings.ModNotify is { } n && (n.ReShade || n.RenoDx || n.Luma)).ToList();
        if (watched.Count == 0) return notices;

        List<string>? rsVersions = null;
        if (watched.Any(x => x.Settings.ModNotify.ReShade))
            rsVersions = await ReShade.GetVersionsAsync(ct: ct);

        List<LumaMod>? lumaMods = null;
        List<LumaBuild>? lumaBuilds = null;
        if (watched.Any(x => x.Settings.ModNotify.Luma))
        {
            var mTask = Luma.GetModsAsync(ct: ct);
            var bTask = Luma.GetBuildsAsync(ct: ct);
            await Task.WhenAll(mTask, bTask);
            lumaMods = mTask.Result;
            lumaBuilds = bTask.Result;
        }

        List<RenoDxMod>? renoMods = null;
        if (watched.Any(x => x.Settings.ModNotify.RenoDx))
            renoMods = await RenoDx.GetModsAsync(ct: ct);

        var dxvkMap = new Dictionary<DxvkFlavor, List<DxvkRelease>>();
        foreach (var flavor in watched.Where(x => x.Settings.ModNotify.Dxvk).Select(x => ResolveDxvkFlavor(x.Settings)).Distinct())
            dxvkMap[flavor] = await Dxvk.GetReleasesAsync(flavor, ct: ct);

        foreach (var (g, gs) in watched)
        {
            ct.ThrowIfCancellationRequested();
            var dir = GameScanner.TargetDir(g, gs);

            if (gs.ModNotify.ReShade && rsVersions is { Count: > 0 })
            {
                var latest = rsVersions[0];
                var sk = SeenKey(ReShadeKind, g.Id);
                var installed = dir is null ? null : ReShade.Detect(dir)?.Version;
                if (s.ModSeen.TryGetValue(sk, out var seen)
                    && !seen.Equals(latest, StringComparison.OrdinalIgnoreCase)
                    && (installed is null || IsReShadeNewer(installed, latest)))
                {
                    notices.Add(new ModUpdateNotice(ReShadeKind, "ReShade", g.Id, latest, "mods/reshade", $"mod:rs:{g.Id}:{latest}"));
                }
                s.ModSeen[sk] = latest;
            }

            if (gs.ModNotify.Luma && lumaMods is { Count: > 0 } && lumaBuilds is { Count: > 0 })
            {
                if (ResolveLumaVersion(g, gs, lumaMods, lumaBuilds) is { } ver)
                {
                    var latest = ver.Build.Tag;
                    var sk = SeenKey(LumaKind, g.Id);
                    var installed = gs.Luma?.Release;
                    var modTitle = gs.Luma?.Mod ?? ResolveLumaModName(g, gs, lumaMods);
                    if (s.ModSeen.TryGetValue(sk, out var seen)
                        && !seen.Equals(latest, StringComparison.OrdinalIgnoreCase)
                        && (installed is null || IsLumaNewer(installed, latest)))
                    {
                        var disp = ver.Build.Tag.Replace("latest-", "build ");
                        notices.Add(new ModUpdateNotice(LumaKind, $"Luma · {modTitle}", g.Id, disp, "mods/luma", $"mod:luma:{g.Id}:{latest}"));
                    }
                    s.ModSeen[sk] = latest;
                }
            }

            if (gs.ModNotify.RenoDx && renoMods is { Count: > 0 })
            {
                if (await ResolveRenoDxStampAsync(g, gs, renoMods, ct) is { Length: > 0 } stamp)
                {
                    var sk = SeenKey(RenoDxKind, g.Id);
                    if (s.ModSeen.TryGetValue(sk, out var seen) && !seen.Equals(stamp, StringComparison.OrdinalIgnoreCase))
                    {
                        var modName = ResolveRenoDxMod(g, gs, renoMods)?.Name ?? "RenoDX";
                        notices.Add(new ModUpdateNotice(RenoDxKind, $"RenoDX · {modName}", g.Id, stamp, "mods/renodx", $"mod:rdx:{g.Id}:{stamp}"));
                    }
                    s.ModSeen[sk] = stamp;
                }
            }

            if (gs.ModNotify.Dxvk)
            {
                var flavor = ResolveDxvkFlavor(gs);
                if (dxvkMap.TryGetValue(flavor, out var rels) && rels.Count > 0)
                {
                    var latest = rels[0].Version;
                    var sk = SeenKey(DxvkKind, g.Id);
                    var installed = gs.Dxvk?.Flavor == flavor ? gs.Dxvk.Version : null;
                    if (s.ModSeen.TryGetValue(sk, out var seen)
                        && !seen.Equals(latest, StringComparison.OrdinalIgnoreCase)
                        && (installed is null || IsDxvkNewer(installed, latest)))
                    {
                        var tab = flavor == DxvkFlavor.Vkd3d ? "mods/vkd3d" : "mods/dxvk";
                        notices.Add(new ModUpdateNotice(DxvkKind, Dxvk.Name(flavor), g.Id, latest, tab, $"mod:dxvk:{g.Id}:{latest}"));
                    }
                    s.ModSeen[sk] = latest;
                }
            }
        }
        return notices;
    }

    static string ResolveLumaModName(Game g, GameSettings gs, List<LumaMod> mods) =>
        Luma.Match(mods, GameNames.PlainOrClean(GameNames.LookupName(g)), null).FirstOrDefault()?.Mod.Name ?? "Luma";
}
