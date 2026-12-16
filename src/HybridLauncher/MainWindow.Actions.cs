using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// What the window does for the pages' commands that are not a page's own: a game's right-click menu, collections, renaming a
/// game, shortcuts, adding games and games folders, the update offer, Friends.
/// </summary>
public sealed partial class MainWindow
{
    /// <summary>The Ko-fi page (the welcome tour's support card, What's new, Settings → About).</summary>
    public const string KofiUrl = "https://ko-fi.com/lorenzoky";

    /// <summary>Nobody used the PC for a while (MediaPolicy): the pages give back the memory they can make again.</summary>
    public void ReleaseIdle() => WebHost.SetMemoryTarget(low: true);

    /// <summary>Back from an idle stretch: the pages work at full speed again.</summary>
    public void ResumeAfterIdle() => WebHost.SetMemoryTarget(low: _hidden);

    /// <summary>The Downloads item's badge follows the downloads (drawn by the side list).</summary>
    public void UpdateDownloadsBadge() => ShellFeed.Changed();

    /// <summary>A game's page on one of its tabs, or on its Properties.</summary>
    internal void OpenGameClassic(string id, bool properties = false)
    {
        OpenGame(id);
        if (properties) ShowProperties(id);
        else GameFeed.ShowTab(AppState.Settings.GameTab);
    }

    internal void OpenUpdateOffer()
    {
        if (AppUpdater.Available is { } release) _ = AppUpdater.OfferAsync(release);
    }

    internal void OpenFriendsFromWeb() => WebHost.Post("friends.show", null);

    internal void RescanFromWeb() => _ = AppState.RescanAsync();

    internal async void AddGameExeFromWeb()
    {
        try
        {
            var exe = await Pickers.PickExeAsync(this);
            if (exe is null) return;
            var id = GameScanner.CustomId(exe);
            if (!AppState.Settings.CustomGames.Any(c => GameScanner.CustomId(c.ExePath) == id))
                AppState.Settings.CustomGames.Add(new CustomGame { ExePath = exe });
            AppState.Settings.HiddenGames.Remove(id);
            AppState.Settings.LastGameId = id;
            SettingsStore.Save();
            await AppState.RescanAsync();
        }
        catch (Exception ex) { ShowError(L.T("Could not add the game"), ex.Message, ex); }
    }

    internal async void AddLibraryFromWeb()
    {
        try
        {
            var dir = await Pickers.PickFolderAsync(this);
            if (dir is null) return;
            if (!AppState.Settings.GameLibraries.Contains(dir, StringComparer.OrdinalIgnoreCase))
                AppState.Settings.GameLibraries.Add(dir);
            SettingsStore.Save();
            await AppState.RescanAsync();
            ShowInfo(L.F("Added {0}. Each sub-folder with an .exe is listed as a game.", dir));
        }
        catch (Exception ex) { ShowError(L.T("Could not add the folder"), ex.Message, ex); }
    }

    /// <summary>Files dropped on the window: a game's .exe is added as a game, a folder as a games folder.</summary>
    internal async void DropFromWeb(IEnumerable<string> paths)
    {
        try
        {
            int games = 0, folders = 0;
            string? last = null;
            foreach (var path in paths)
            {
                if (string.IsNullOrEmpty(path)) continue;
                if (Directory.Exists(path))
                {
                    if (!AppState.Settings.GameLibraries.Contains(path, StringComparer.OrdinalIgnoreCase)) { AppState.Settings.GameLibraries.Add(path); folders++; }
                }
                else if (path.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) && File.Exists(path))
                {
                    var id = GameScanner.CustomId(path);
                    if (!AppState.Settings.CustomGames.Any(c => GameScanner.CustomId(c.ExePath) == id)) AppState.Settings.CustomGames.Add(new CustomGame { ExePath = path });
                    AppState.Settings.HiddenGames.Remove(id);
                    last = id;
                    games++;
                }
            }
            if (games == 0 && folders == 0)
            {
                ShowInfo(L.T("Drop a game's .exe to add it as a game, or a folder to add it as a games folder."));
                return;
            }
            if (last is not null) AppState.Settings.LastGameId = last;
            SettingsStore.Save();
            Log.Info($"Dropped on the window: {games} game exe, {folders} folders");
            await AppState.RescanAsync();
            if (folders > 0) ShowInfo(L.T("Folder added. Each sub-folder with an .exe is listed as a game."));
        }
        catch (Exception ex) { ShowError(L.T("Could not add the game"), ex.Message, ex); }
    }

    // ---------- a game's menu ----------

    internal void RunGameMenuAction(string id, bool isOwned, string action, string? arg)
    {
        if (isOwned)
        {
            if (OwnedLibrary.Find(id) is not { } owned) return;
            switch (action)
            {
                case "install": OwnedLibrary.Open(owned); break;
                case "fav": AppState.SetInCollection(GameCollections.Favorites, id, !GameCollections.IsFavorite(id)); break;
                case "collection":
                    if (!string.IsNullOrEmpty(arg)) AppState.SetInCollection(arg, id, !GameCollections.Contains(arg, id));
                    break;
                case "newCollection": _ = NewCollectionAsync(id); break;
                case "hide":
                    AppState.Settings.HiddenGames.Add(id);
                    SettingsStore.Save();
                    RefreshList();
                    RefreshLibrary();
                    ShowInfo(L.F("{0} is hidden. Show it again from Settings.", owned.Name));
                    break;
            }
            return;
        }

        if (AppState.FindAny(id) is not { } game) return;
        switch (action)
        {
            case "play": _ = PlayFromMenuAsync(game); break;
            case "stop": _ = GameSessions.StopAsync(game.Id); break;
            case "fav": AppState.SetInCollection(GameCollections.Favorites, id, !GameCollections.IsFavorite(id)); break;
            case "collection":
                if (!string.IsNullOrEmpty(arg)) AppState.SetInCollection(arg, id, !GameCollections.Contains(arg, id));
                break;
            case "newCollection": _ = NewCollectionAsync(id); break;
            case "shortcutDesktop": _ = DesktopShortcutAsync(game); break;
            case "shortcutSteam": SteamShortcut(game); break;
            case "artwork": PropsFeed.Show(game.Id, "custom"); break;
            case "rename": _ = RenameGameAsync(game); break;
            case "openFolder": GameLauncher.OpenFolder(game.InstallDir); break;
            case "verify": _ = VerifyFlow.RunAsync(game); break;
            case "hide":
                AppState.Settings.HiddenGames.Add(game.Id);
                SettingsStore.Save();
                RefreshList();
                RefreshLibrary();
                ShowInfo(L.F("{0} is hidden. Show it again from Settings.", game.Title));
                break;
            case "removeCustom":
                AppState.Settings.CustomGames.RemoveAll(c => GameScanner.CustomId(c.ExePath) == game.Id);
                AppState.SetPinned(game.Id, false);
                SettingsStore.Save();
                _ = AppState.RescanAsync();
                break;
            case "uninstall": _ = UninstallFlow.RunAsync(game); break;
            case "properties": ShowProperties(game.Id); break;
        }
    }

    /// <summary>Play from a right-click menu: started and watched like the Play button (Stop, time played, Smart HDR).</summary>
    static async Task PlayFromMenuAsync(Game game)
    {
        if (game.Installing || GameSessions.IsActive(game.Id)) return;
        try { await AppState.LaunchAsync(game); }
        catch (Exception ex) { App.Window?.ShowError(L.T("The game did not start"), ex.Message, ex); }
    }

    async Task DesktopShortcutAsync(Game game)
    {
        try
        {
            await Shortcuts.CreateDesktopAsync(game, AppState.Settings.For(game.Id));
            ShowSuccess(L.F("The shortcut to {0} is on the desktop.", game.Title));
        }
        catch (Exception ex) { ShowError(L.T("The shortcut was not made"), ex.Message, ex); }
    }

    void SteamShortcut(Game game)
    {
        try
        {
            var file = Shortcuts.CreateSteam(game, AppState.Settings.For(game.Id));
            ShowSuccess(file is null ? L.F("{0} is in Steam already.", game.Title)
                : L.F("{0} is added to Steam as a non-Steam game. Restart Steam to see it.", game.Title));
        }
        catch (Exception ex) { ShowError(L.T("The Steam shortcut was not made"), ex.Message, ex); }
    }

    /// <summary>
    /// A name of the user's own for a game, shown everywhere in Hybrid Launcher. The game keeps its store name (Game.Name)
    /// for the OptiScaler wiki, PCGamingWiki and the store pages, so they still find it.
    /// </summary>
    async Task RenameGameAsync(Game game)
    {
        var picked = await WebDialogs.AskNameAsync(L.T("Rename this game"), game.Name, AppState.Settings.GameNames.GetValueOrDefault(game.Id, ""));
        if (picked is null) return;
        if (picked.Length == 0 || picked == game.Name) AppState.Settings.GameNames.Remove(game.Id);
        else AppState.Settings.GameNames[game.Id] = picked;
        SettingsStore.Save();
        RefreshList();
        LibraryFeed.Changed();
        GameFeed.Changed();
    }

    // ---------- collections ----------

    bool _collectionDialog;

    public async Task<string?> NewCollectionAsync(string? gameId = null)
    {
        if (_collectionDialog) return null;
        _collectionDialog = true;
        try
        {
            var name = await WebDialogs.AskNameAsync(L.T("New collection"), "", "");
            if (string.IsNullOrWhiteSpace(name)) return null;
            var c = GameCollections.Create(name);
            if (gameId is not null) AppState.SetInCollection(c.Id, gameId, true);
            else AppState.CollectionsEdited();
            return c.Id;
        }
        catch (Exception ex) { Log.Warn($"New collection: {ex.Message}"); return null; }
        finally { _collectionDialog = false; }
    }

    /// <summary>Asks for a new name for the collection.</summary>
    public async Task RenameCollectionAsync(string id)
    {
        if (GameCollections.Find(id) is not { } c || _collectionDialog) return;
        _collectionDialog = true;
        try
        {
            var name = await WebDialogs.AskNameAsync(L.T("Rename collection"), c.Name, c.Name);
            if (string.IsNullOrWhiteSpace(name)) return;
            GameCollections.Rename(id, name);
            AppState.CollectionsEdited();
        }
        catch (Exception ex) { Log.Warn($"Rename collection: {ex.Message}"); }
        finally { _collectionDialog = false; }
    }

    /// <summary>Deletes the collection after asking (its games stay in the library).</summary>
    public async Task DeleteCollectionAsync(string id)
    {
        if (GameCollections.Find(id) is not { } c || _collectionDialog) return;
        _collectionDialog = true;
        try
        {
            if (!await WebDialogs.ConfirmAsync(L.F("Delete \"{0}\"?", c.Name), L.T("The collection goes away; its games stay in your library."), L.T("Delete"), danger: true)) return;
            GameCollections.Delete(id);
            AppState.CollectionsEdited();
        }
        catch (Exception ex) { Log.Warn($"Delete collection: {ex.Message}"); }
        finally { _collectionDialog = false; }
    }
}
