using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Cloud;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The launch bar's Cloud button on the web game page, as GamePage.Cloud does it: the state (glyph, colour, the line under
/// "Cloud") read off the UI thread per game, and the menu (sync now, the cloud's saves, older copies, folders) as a list the
/// page draws itself. "game.cloudMenu" returns the items; "game.cloudDo" { act, arg } runs one.
/// </summary>
internal static class GameCloud
{
    sealed record State(string Id, CloudStatus? Status, bool Unreachable);

    static State? _state;
    static int _ask;

    /// <summary>Each game's older cloud copies as last read, and when (the menu shows them without asking the cloud).</summary>
    static readonly Dictionary<string, (List<CloudCopy> Copies, DateTime At)> History = new(StringComparer.OrdinalIgnoreCase);
    static readonly HashSet<string> HistoryLoading = new(StringComparer.OrdinalIgnoreCase);

    public static void Register()
    {
        CloudSync.Changed += id =>
        {
            if ((GameFeed.Current is { } cur && cur.Equals(id, StringComparison.OrdinalIgnoreCase)) || ShellFeed.IsBigPicture)
                _ = RefreshAsync(id);
        };
        WebBridge.On("game.cloudMenu", a => Task.FromResult<JsonNode?>(Menu(WebBridge.Str(a, "id"))));
        WebBridge.On("game.cloudDo", async a => { await DoAsync(WebBridge.Str(a, "act"), WebBridge.Str(a, "arg"), WebBridge.Str(a, "id")); return null; });
        WebBridge.On("bp.gameCloud", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (string.IsNullOrEmpty(id) || AppState.FindAny(id) is not { } game) return Task.FromResult<JsonNode?>(null);
            if (_state is null || !_state.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase))
                _ = RefreshAsync(game.Id);
            return Task.FromResult<JsonNode?>(CloudPayload(game));
        });
    }

    static JsonObject CloudPayload(Game game)
    {
        var settings = AppState.Settings.For(game.Id);
        return new JsonObject
        {
            ["id"] = game.Id,
            ["status"] = Json(game),
            ["menu"] = Menu(game.Id) ?? new JsonArray(),
            ["cloudOn"] = CloudSaves.On,
            ["storeName"] = CloudSaves.StoreName,
            ["cloudOff"] = settings.CloudOff,
            ["saveDir"] = settings.CloudSaveDir ?? "",
        };
    }

    /// <summary>Reads the shown game's cloud state again (UpdateCloudButtonAsync), then pushes the page.</summary>
    public static async Task RefreshAsync(string id)
    {
        if (AppState.FindAny(id) is not { NotInstalled: false } game) return;
        int ask = ++_ask;
        var settings = AppState.Settings.For(game.Id);
        if (CloudSync.IsBusy(game.Id)) { GameFeed.Changed(); return; }
        CloudStatus status;
        bool unreachable = false;
        try
        {
            if (CloudSaves.On && !settings.CloudOff && !settings.CloudSaveDirPicked) await CloudSync.PartsAsync(game, settings, CancellationToken.None);
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(20));
            status = await CloudSaves.StatusAsync(game, settings, ct: limit.Token);
            if (status.State is not (CloudState.Off or CloudState.NoFolder)) _ = LoadHistoryAsync(game);
        }
        catch (Exception ex)
        {
            Log.Warn($"Cloud status of {game.Name}: {ex.Message}");
            unreachable = true;
            status = new CloudStatus(CloudState.NoFolder, settings.CloudSaveDir, null, settings.CloudSyncedAt);
        }
        if (ask != _ask) return;
        _state = new State(game.Id, status, unreachable);
        GameFeed.Changed();
        if (ShellFeed.IsBigPicture) WebHost.Post("bp.cloud", CloudPayload(game));
        if (!unreachable && status.State is CloudState.ChangedHere or CloudState.NotUploaded or CloudState.ChangedInCloud or CloudState.Conflict)
            _ = CloudSync.AutoSyncIfNeededAsync(game, status);
    }

    /// <summary>The button's look for the game page's state ("cloud").</summary>
    public static JsonObject Json(Game game)
    {
        if (CloudSync.IsBusy(game.Id))
            return new JsonObject { ["busy"] = true, ["text"] = L.T("Syncing…"), ["glyph"] = "", ["color"] = "#fff", ["tip"] = Tip(null) };
        if (!Core.Net.NetworkState.IsOnline && CloudSaves.On)
            return new JsonObject { ["busy"] = false, ["text"] = L.T("Offline"), ["glyph"] = "", ["color"] = "rgba(255,255,255,0.6)", ["lit"] = false, ["synced"] = false, ["tip"] = L.T("Offline: cloud sync will resume when back online.") };
        if (CloudSync.PartialFor(game.Id) is { } partial)
        {
            var partialText = L.F("On {0} · waiting for {1}", string.Join(", ", partial.Sent), string.Join(", ", partial.Missed));
            return new JsonObject
            {
                ["busy"] = false,
                ["glyph"] = "",
                ["color"] = WebTheme.Css(Tones.ToneColor(Tones.Tone.Partial)),
                ["text"] = partialText,
                ["lit"] = true,
                ["synced"] = false,
                ["tip"] = L.F("{0}. Click Sync now to retry.", partialText),
            };
        }
        var st = _state is { } s && s.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase) ? s : null;
        if (st?.Status is not { } status)
            return new JsonObject { ["busy"] = false, ["text"] = "", ["glyph"] = "", ["color"] = "rgba(255,255,255,0.7)", ["tip"] = Tip(null) };
        bool lit = status.State is CloudState.Synced or CloudState.ChangedHere or CloudState.ChangedInCloud or CloudState.NotUploaded;
        var glyph = status.State switch
        {
            CloudState.Conflict => "",
            CloudState.Synced => "",
            CloudState.ChangedHere or CloudState.NotUploaded => "",
            CloudState.ChangedInCloud => "",
            _ => "",
        };
        var color = status.State == CloudState.Conflict ? WebTheme.Css(Tones.ToneColor(Tones.Tone.Partial)) : lit ? "#4FC3F7" : "rgba(255,255,255,0.7)";
        var text = status.State switch
        {
            CloudState.Off when !CloudSaves.On => L.T("Set up"),
            CloudState.Off => L.T("Off"),
            CloudState.NoFolder when st.Unreachable => L.T("Cloud not reachable"),
            CloudState.NoFolder => L.T("No saves folder"),
            CloudState.Synced => status.Cloud is null ? L.T("Nothing to sync") : L.T("Synced"),
            CloudState.ChangedHere or CloudState.NotUploaded => L.T("Sync pending"),
            CloudState.ChangedInCloud => L.T("Newer in the cloud"),
            _ => L.T("Choose a copy"),
        };
        return new JsonObject
        {
            ["busy"] = false,
            ["glyph"] = glyph,
            ["color"] = color,
            ["text"] = text,
            ["lit"] = lit,
            ["synced"] = status.State == CloudState.Synced && status.Cloud is not null,
            ["tip"] = Tip(status),
        };
    }

    static string Tip(CloudStatus? status) => !CloudSaves.On
        ? L.T("Cloud saves: sync this game's saves with OneDrive, MEGA or a folder. Set it up in Settings → Cloud saves.")
        : status?.Cloud is { } c
        ? L.F("Cloud saves with {0}. Last upload: {1}, from {2}.", CloudSaves.StoreName, c.UpdatedUtc.ToLocalTime().ToString("g"), c.Machine)
        : L.F("Cloud saves with {0}.", CloudSaves.StoreName);

    static async Task LoadHistoryAsync(Game game)
    {
        if (History.TryGetValue(game.Id, out var known) && DateTime.UtcNow - known.At < TimeSpan.FromSeconds(30)) return;
        if (!HistoryLoading.Add(game.Id)) return;
        try
        {
            using var limit = new CancellationTokenSource(TimeSpan.FromSeconds(30));
            History[game.Id] = (await CloudSaves.HistoryAsync(game, limit.Token), DateTime.UtcNow);
        }
        catch (Exception ex) { Log.Warn($"Cloud history of {game.Name}: {ex.Message}"); }
        finally { HistoryLoading.Remove(game.Id); }
    }

    static JsonObject Item(string text, string glyph, string act, bool enabled = true, string arg = "") =>
        new() { ["text"] = text, ["glyph"] = glyph, ["act"] = act, ["arg"] = arg, ["enabled"] = enabled };

    static JsonObject Note(string text) => new() { ["text"] = text, ["note"] = true };

    static JsonObject Sep() => new() { ["sep"] = true };

    /// <summary>The menu's items, as CloudButton_Click builds them; null when cloud saves are not set up (the page opens Settings).</summary>
    static JsonNode? Menu(string? gameId = null)
    {
        var id = string.IsNullOrEmpty(gameId) ? GameFeed.Current : gameId;
        if (id is null || AppState.FindAny(id) is not { } game) return null;
        if (!CloudSaves.On)
        {
            // Not set up: the menu still opens (it says so and offers the settings), the page never jumps to Settings by itself.
            return new JsonArray
            {
                (JsonNode)Note(L.T("Cloud saves are not set up yet")),
                (JsonNode)Note(L.T("Sync this game's saves with OneDrive, MEGA or a folder.")),
                (JsonNode)Sep(),
                (JsonNode)Item(L.T("Set up cloud saves…"), "", "settings"),
            };
        }
        var settings = AppState.Settings.For(game.Id);
        var cloud = _state is { } st && st.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase) ? st.Status : null;
        bool running = GameSessions.IsActive(game.Id);
        var items = new JsonArray
        {
            (JsonNode)Note(cloud?.Cloud is { } c ? L.F("Last upload {0} · {1}", c.UpdatedUtc.ToLocalTime().ToString("g"), DiskUsage.Format(c.Bytes)) : L.T("Not in the cloud yet")),
        };
        var parts = CloudSaves.Parts(game, settings);
        if (parts.Count > 0)
            items.Add((JsonNode)Note(L.F("Syncs: {0}", string.Join(", ", parts.Select(p => p.Name switch { "saves" => L.T("saves"), "config" => L.T("game settings"), _ => L.T("local achievements") })))));
        items.Add((JsonNode)Sep());
        if (!settings.CloudOff)
        {
            items.Add((JsonNode)Item(L.T("Sync now"), "", "sync", parts.Count > 0 && !running));
            items.Add((JsonNode)Item(L.T("Use the cloud's saves now"), "", "restore", cloud?.Cloud is not null && !running));
            var copies = History.TryGetValue(game.Id, out var known) ? known.Copies : null;
            var older = new JsonArray();
            foreach (var f in copies ?? [])
                older.Add((JsonNode)Item($"{f.Name}  ·  {DiskUsage.Format(f.Bytes)}", "", "restoreCopy", true, f.Name));
            items.Add((JsonNode)new JsonObject
            {
                ["text"] = copies is null ? L.T("Restore an older copy (reading the cloud…)") : L.T("Restore an older copy"),
                ["glyph"] = "",
                ["enabled"] = copies is { Count: > 0 } && !running,
                ["sub"] = older,
            });
            _ = LoadHistoryAsync(game);
            items.Add((JsonNode)Sep());
            items.Add((JsonNode)Item(settings.CloudSaveDir is null ? L.T("Choose the saves folder…") : L.T("Change the saves folder…"), "", "pickFolder"));
            if (settings.CloudSaveDir is { } saves) items.Add((JsonNode)Item(L.T("Open the saves folder"), "", "open", Directory.Exists(saves), saves));
            if (parts.FirstOrDefault(p => p.Name == "config") is { } config) items.Add((JsonNode)Item(L.T("Open the game's settings folder"), "", "open", true, config.Dir));
            if (parts.FirstOrDefault(p => p.Name == "goldberg") is { } emu) items.Add((JsonNode)Item(L.T("Open the local achievements folder"), "", "open", true, emu.Dir));
            if (CloudSaves.GameDir(game) is { } inCloud) items.Add((JsonNode)Item(L.T("Open the game's cloud folder"), "", "open", Directory.Exists(inCloud), inCloud));
            var backups = CloudSaves.LocalBackupsDir(game);
            items.Add((JsonNode)Item(L.T("Open Hybrid Launcher's backups of these saves"), "", "open", Directory.Exists(backups), backups));
            items.Add((JsonNode)Sep());
        }
        items.Add((JsonNode)Item(settings.CloudOff ? L.T("Sync this game") : L.T("Leave this game out"), settings.CloudOff ? "" : "", "toggleOff"));
        items.Add((JsonNode)Item(L.T("Cloud saves settings"), "", "settings"));
        return items;
    }

    static async Task DoAsync(string act, string arg, string? gameId = null)
    {
        var id = string.IsNullOrEmpty(gameId) ? GameFeed.Current : gameId;
        if (id is null || AppState.FindAny(id) is not { } game) return;
        var settings = AppState.Settings.For(game.Id);
        switch (act)
        {
            case "sync":
                _ = CloudSync.SyncNowAsync(game);
                break;
            case "restore":
                if (!await WebDialogs.ConfirmAsync(L.T("Use the cloud's saves?"), L.T("The saves on this PC are replaced by the cloud's copy. They are zipped into Hybrid Launcher's backups first."), L.T("Use the cloud's"))) return;
                await RunAsync(game, () => CloudSaves.RestoreAsync(game, settings), L.T("The cloud's saves are on this PC now."));
                break;
            case "restoreCopy":
                if (!History.TryGetValue(game.Id, out var known) || known.Copies.FirstOrDefault(c => c.Name == arg) is not { } f) return;
                if (!await WebDialogs.ConfirmAsync(L.T("Restore this copy?"), L.F("The saves on this PC are replaced by the copy of {0}. They are zipped into Hybrid Launcher's backups first, and the restored copy goes up after you play.", f.Name), L.T("Restore"))) return;
                await RunAsync(game, () => CloudSaves.RestoreAsync(game, settings, f), L.T("The older copy is on this PC now."));
                break;
            case "pickFolder":
                if (App.Window is null || await Pickers.PickFolderAsync(App.Window) is not { } dir) return;
                if (CloudSaves.TooBroad(dir)) { App.Window.ShowError(L.T("Cloud saves"), L.T("That folder holds much more than one game's saves: pick the game's own saves folder.")); return; }
                settings.CloudSaveDir = dir;
                settings.CloudSaveDirPicked = true;
                settings.CloudSyncedHash = null;
                SettingsStore.Save();
                await RefreshAsync(game.Id);
                break;
            case "open":
                if (arg.Length > 0) Ui.Safe(() => GameLauncher.OpenFolder(arg));
                break;
            case "toggleOff":
                settings.CloudOff = !settings.CloudOff;
                SettingsStore.Save();
                await RefreshAsync(game.Id);
                break;
            case "settings":
                if (ShellFeed.IsBigPicture) WebHost.Post("bp.openCloudSettings", new JsonObject());
                else App.Window?.OpenSettings("cloud");
                break;
        }
        if (ShellFeed.IsBigPicture) WebHost.Post("bp.cloud", CloudPayload(game));
    }

    static async Task RunAsync(Game game, Func<Task> work, string done)
    {
        CloudSync.Raise(game.Id);
        try
        {
            await work();
            SettingsStore.Save();
            App.Window?.ShowSuccess(done);
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Cloud saves"), ex.Message, ex); }
        CloudSync.Raise(game.Id);
    }
}
