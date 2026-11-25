using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;

namespace HybridLauncher;

/// <summary>
/// The Play pill's rules (the covers', the side list's and the game page's banner, LaunchPill.tsx): the pill's mode for a game
/// now, and what a click on it does.
/// </summary>
public static class LaunchChip
{
    public enum Mode { Play, Starting, Running, Stopping, Updating, Installing, Install }

    /// <summary>The pill's mode for a game now.</summary>
    public static Mode ModeOf(Game game, bool canInstall)
    {
        var state = GameSessions.State(game.Id);
        if (state != GameRunState.Stopped)
            return state switch { GameRunState.Starting => Mode.Starting, GameRunState.Running => Mode.Running, _ => Mode.Stopping };
        if (Downloads.Active(game.Id) is { } job && job.State is DownloadState.Downloading or DownloadState.Waiting or DownloadState.Paused)
            return game.Installing ? Mode.Installing : Mode.Updating;
        if (canInstall && game.NotInstalled) return Mode.Install;
        return game.Installing ? Mode.Installing : Mode.Play;
    }

    /// <summary>
    /// What a click on the pill does in <paramref name="mode"/>: Play starts the game, Playing asks and closes it, a download
    /// opens Downloads, Install runs <paramref name="install"/>.
    /// </summary>
    public static async Task ClickAsync(Game game, Mode mode, Action? install)
    {
        try
        {
            switch (mode)
            {
                case Mode.Stopping:
                    return;
                case Mode.Updating or Mode.Installing:
                    App.Window?.OpenDownloads();
                    return;
                case Mode.Install:
                    install?.Invoke();
                    return;
                case Mode.Running or Mode.Starting:
                    // As on the game page: a game still starting closes at once, a running one asks first (unsaved progress).
                    if (mode == Mode.Running && !await Web.WebDialogs.ConfirmAsync(L.F("Close {0}?", game.Title),
                            L.T("Hybrid Launcher asks the game to close, as if you closed its window, and ends it after a few seconds if it does not. Progress that is not saved is lost."),
                            L.T("Close the game")))
                        return;
                    if (!await GameSessions.StopAsync(game.Id))
                        App.Window?.ShowError(L.F("{0} is still running", game.Title), L.T("Windows did not let Hybrid Launcher close it (it may run as administrator). Close it from the game or Task Manager."));
                    return;
                default:
                    await LaunchAsync(game);
                    return;
            }
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
    }

    /// <summary>Starts the game (and watches it), saying so when it is running already.</summary>
    public static async Task LaunchAsync(Game game)
    {
        try
        {
            if (GameSessions.IsActive(game.Id)) { App.Window?.ShowInfo(L.F("{0} is already running.", game.Title)); return; }
            await AppState.LaunchAsync(game);
        }
        catch (Exception ex) { App.Window?.ShowError(L.F("Could not start {0}", game.Title), ex.Message, ex); }
    }
}
