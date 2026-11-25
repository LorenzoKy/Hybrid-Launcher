using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// Uninstall from the game page or the list: says what goes (the installed files, never saves or settings), starts it the
/// launcher's way, then watches the disk and drops the game from the list once its files are gone.
/// </summary>
static class UninstallFlow
{
    static readonly HashSet<string> Watching = new(StringComparer.OrdinalIgnoreCase);

    public static async Task RunAsync(Game game)
    {
        try
        {
            if (GameSessions.IsActive(game.Id))
            {
                App.Window?.ShowError(L.F("{0} is running", game.Title), L.T("Close the game first."));
                return;
            }
            var route = Uninstaller.Route(game);
            string how = route switch
            {
                UninstallRoute.Steam => L.T("Hybrid Launcher removes it directly: Steam is closed for a moment if it is running (it would write the game back), the game folder and Steam's record of it are deleted, then Steam starts again."),
                UninstallRoute.Uninstaller => L.T("Hybrid Launcher runs the game's own uninstaller silently: no GOG Galaxy needed."),
                UninstallRoute.Epic => L.T("Hybrid Launcher removes it directly: the Epic Games Launcher is closed if it is running, then the game folder and the launcher's records of it are deleted."),
                UninstallRoute.Direct => L.T("Hybrid Launcher downloaded it: its folder is deleted for good."),
                UninstallRoute.Launcher => L.F("{0} opens: remove the game there, Hybrid Launcher drops it from the list once it is gone.", game.StoreLabel),
                _ => L.T("Its folder goes to the Recycle Bin, so you can still bring it back."),
            };
            var lead = L.T("Only the installed files are removed. Saves, settings and mods kept outside the game folder stay where they are.");
            var body = lead + "\n\n" + how + (route is UninstallRoute.RecycleBin or UninstallRoute.Direct or UninstallRoute.Steam or UninstallRoute.Epic ? "\n\n" + game.InstallDir : "");
            if (!await Web.WebDialogs.ConfirmAsync(L.F("Uninstall {0}?", game.Title), body, L.T("Uninstall"), danger: true)) return;
            var error = await Task.Run(() => Uninstaller.Start(game));
            if (error is not null)
            {
                App.Window?.ShowError(L.T("Could not uninstall"), error);
                return;
            }
            if (route != UninstallRoute.Launcher && await Task.Run(() => Uninstaller.IsGone(game))) await GoneAsync(game);
            else _ = WatchAsync(game);
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Could not uninstall"), ex.Message, ex); }
    }

    /// <summary>Checks the disk every 2 s for 20 minutes (the launcher's own dialog may wait for the user).</summary>
    static async Task WatchAsync(Game game)
    {
        if (!Watching.Add(game.Id)) return;
        try
        {
            var until = DateTime.UtcNow.AddMinutes(20);
            while (DateTime.UtcNow < until)
            {
                await Task.Delay(2000);
                if (await Task.Run(() => Uninstaller.IsGone(game)))
                {
                    await GoneAsync(game);
                    return;
                }
            }
        }
        finally { Watching.Remove(game.Id); }
    }

    static async Task GoneAsync(Game game)
    {
        Log.Info($"Uninstalled: {game.Name}");
        await AppState.RescanAsync();
        App.Window?.ShowInfo(L.F("{0} was uninstalled.", game.Title));
        App.Window?.GameRemoved(game.Id);
    }
}
