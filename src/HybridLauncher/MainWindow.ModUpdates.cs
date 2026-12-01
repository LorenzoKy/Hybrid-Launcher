using HybridLauncher.Core;
using HybridLauncher.Core.Mods;
using HybridLauncher.Helpers;

namespace HybridLauncher;

/// <summary>
/// Per-game mod update notifications (ReShade, RenoDX, Luma, DXVK / VKD3D-Proton): each game opts in individually in its
/// Mods tab; checks run on the background WallClock and notify via the title-bar bell and optional Windows toast, opening the
/// exact game and mod section when clicked.
/// </summary>
public sealed partial class MainWindow
{
    static readonly TimeSpan ModCheckEvery = TimeSpan.FromHours(1), ModCheckOnReturn = TimeSpan.FromMinutes(15);
    CancellationTokenSource? _modChecks;

    /// <summary>Starts or stops background per-game mod update checks when toggles change.</summary>
    public void ModFollowChanged()
    {
        if (!ModUpdates.HasAnyFollowed(AppState.Settings))
        {
            _modChecks?.Cancel();
            _modChecks = null;
            return;
        }
        HookWallClock();
        if (_modChecks is not null) return;
        var cts = _modChecks = new CancellationTokenSource();
        _ = ModChecksAsync(cts.Token);
    }

    async Task ModChecksAsync(CancellationToken ct)
    {
        try
        {
            await Task.Delay(TimeSpan.FromSeconds(35), ct);
            while (!ct.IsCancellationRequested)
            {
                try
                {
                    var found = await ModUpdates.CheckAsync(AppState.Settings, AppState.Games, ct);
                    SettingsStore.Save();
                    NotifyModUpdates(found);
                }
                catch (OperationCanceledException) { throw; }
                catch (Exception ex) { Log.Warn($"Mod update check: {ex.Message}"); }
                await WallClock.WaitAsync(DateTime.UtcNow, ModCheckEvery, ModCheckOnReturn, ct);
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Mod update checks: {ex.Message}"); }
    }

    void NotifyModUpdates(List<ModUpdateNotice> found)
    {
        if (_closed || found.Count == 0) return;
        foreach (var n in found)
            Log.Info($"Mod update ({n.GameId}): {n.ModName} {n.Version}");

        foreach (var n in found)
        {
            var game = AppState.Find(n.GameId);
            if (game is null) continue;
            var title = L.F("{0} {1} is out for {2}", n.ModName, n.Version, game.Title);
            var text = L.T("Open the game's Mods tab to update.");
            Inbox.Add(Inbox.Mods, title, text, game.Id, n.Tab, key: n.Key);
        }

        if (!Popup(Inbox.Mods)) return;
        var first = found[0];
        var firstGame = AppState.Find(first.GameId);
        if (firstGame is null) return;

        string toastTitle = found.Count == 1
            ? L.F("{0} {1} is out for {2}", first.ModName, first.Version, firstGame.Title)
            : L.F("{0} mod updates for your games", found.Count);
        string toastBody = found.Count == 1
            ? L.T("Click to open the game's Mods tab.")
            : string.Join("  ·  ", found.Select(n => $"{AppState.Find(n.GameId)?.Title ?? n.GameId}: {n.ModName} {n.Version}"));

        EnsureTray();
        _tray?.Notify(toastTitle, toastBody, () => OpenModFromNotification(first.GameId, first.Tab));
    }

    void OpenModFromNotification(string gameId, string tab)
    {
        ShowFromTray();
        if (AppState.Find(gameId) is null) return;
        var (baseTab, _) = GameTabs.Resolve(tab);
        AppState.Settings.GameTab = baseTab;
        OpenGame(gameId);
        Web.GameFeed.ShowTab(tab);
    }
}
