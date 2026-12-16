namespace HybridLauncher.Core.Accounts;

/// <summary>A game Hybrid Launcher downloaded whose store has a newer build than the one installed.</summary>
public sealed record GameUpdate(DirectInstall Install, OwnedGame Game, string Latest);

/// <summary>
/// Keeps the games Hybrid Launcher downloaded up to date, as Steam does: it asks each store for the game's current build and compares it
/// with the one installed. Games a launcher installed are kept up to date by that launcher (Steam, the Epic Games Launcher, GOG
/// Galaxy, the Microsoft Store), as is a game Hybrid Launcher put in a Steam library while Steam is open and knows it.
/// </summary>
public static class GameUpdates
{
    /// <summary>
    /// True when <paramref name="folder"/> still holds real game files (an executable or >= 512 KB of data). Prevents auto-update
    /// from re-downloading a whole game after the user deleted its folder contents by hand while leaving an empty directory or
    /// orphan launcher manifest behind.
    /// </summary>
    public static bool HasGameFiles(string? folder)
    {
        if (string.IsNullOrWhiteSpace(folder) || !Directory.Exists(folder)) return false;
        try
        {
            var opts = new EnumerationOptions { IgnoreInaccessible = true, RecurseSubdirectories = true, MaxRecursionDepth = 3 };
            foreach (var path in Directory.EnumerateFiles(folder, "*", opts))
            {
                if (path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)) return true;
                try { if (new FileInfo(path).Length >= 512 * 1024) return true; } catch { }
            }
            return false;
        }
        catch { return false; }
    }

    /// <summary>The games with a newer build; one store not answering leaves only its games out.</summary>
    public static async Task<List<GameUpdate>> CheckAsync(Func<string, OwnedGame?> owned, CancellationToken ct, string? onlyId = null)
    {
        var found = new List<GameUpdate>();
        List<DirectInstall> installs;
        lock (SettingsStore.Current) installs = SettingsStore.Current.DirectInstalls.ToList();
        foreach (var install in installs)
        {
            if (onlyId is not null && !install.Id.Equals(onlyId, StringComparison.OrdinalIgnoreCase)) continue;
            ct.ThrowIfCancellationRequested();
            if (!HasGameFiles(install.InstallDir) || owned(install.Id) is not { } game) continue;
            if (!OwnedGames.Direct(install.Store)) continue; // signed out: Hybrid Launcher cannot download it
            // Open Steam that knows the game updates it itself.
            if (install.Store == GameStore.Steam && Detection.SteamScanner.ClientRunning() && Detection.SteamScanner.ClientKnows(install.Id[6..])) continue;
            try
            {
                if (install.Store == GameStore.Steam && install.Depots is { Count: > 0 })
                {
                    var (build, manifests) = await SteamAccount.LatestDepotsAsync(install.Id[6..], install.Depots.Keys, ct);
                    if (build is not { Length: > 0 }) continue;
                    var changed = LauncherUpdates.ChangedDepots(install.Depots, manifests);
                    if (!build.Equals(install.Version ?? "", StringComparison.OrdinalIgnoreCase) || changed.Count > 0)
                    {
                        if (changed.Count > 0) Log.Info($"Update check: {install.Name} has new files in depot(s) {string.Join(", ", changed)} (build {build})");
                        found.Add(new GameUpdate(install, game, build));
                    }
                    continue;
                }
                var latest = install.Store switch
                {
                    GameStore.Steam => await SteamAccount.LatestBuildAsync(install.Id[6..], ct),
                    GameStore.Epic => await EpicAccount.LatestBuildAsync(game, ct),
                    GameStore.Gog => await GogAccount.LatestBuildAsync(install.Id[4..], ct),
                    _ => null,
                };
                if (latest is { Length: > 0 } && !latest.Equals(install.Version ?? "", StringComparison.OrdinalIgnoreCase))
                    found.Add(new GameUpdate(install, game, latest));
            }
            catch (Exception ex) when (ex is not OperationCanceledException) { Log.Warn($"Update check of {install.Name}: {ex.Message}"); }
        }
        if (onlyId is null || found.Count > 0) Log.Info(found.Count == 0 ? "Update check: every game Hybrid Launcher downloaded is up to date"
            : "Update check: " + string.Join(", ", found.Select(u => $"{u.Install.Name} {u.Install.Version ?? "?"} → {u.Latest}")));
        return found;
    }
}
