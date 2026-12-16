using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Detection;
using HybridLauncher.Web;

namespace HybridLauncher.Helpers;

/// <summary>
/// Steam's install window, before a direct download, in a window of the pages (Modal.tsx, kind "install"): the game's art,
/// where it goes (the launcher's folder, the one chosen in Downloads → Accounts, the other Steam libraries, or any folder), the
/// space it needs next to the space free there, read from the store while the window is open. Install starts the download
/// with the file list already read.
/// </summary>
static class InstallDialog
{
    sealed record Place(string Root, string Label);
    static bool _open;

    /// <summary>Shows the window; true when the download started (or queued).</summary>
    public static async Task<bool> ShowAsync(OwnedGame game)
    {
        if (_open || !await WebDialogs.ReadyAsync()) return false;
        _open = true;
        try { return await ShowCoreAsync(game); }
        finally { _open = false; }
    }

    static async Task<bool> ShowCoreAsync(OwnedGame game)
    {
        var places = Places(game.Store);
        using var cts = new CancellationTokenSource();
        DownloadPlan? plan = null;
        string? planError = null;
        int selected = 0;
        bool desktopShortcut = AppState.Settings.ShortcutOnInstall;
        bool startMenuShortcut = false;

        JsonObject State()
        {
            var place = places[Math.Clamp(selected, 0, places.Count - 1)];
            var folder = plan is null ? place.Root : Path.Combine(place.Root, Path.GetFileName(plan.InstallDir));
            long? avail = FreeBytes(place.Root);
            var options = new JsonArray();
            foreach (var p in places)
            {
                var driveLabel = DriveLabel(p.Root, p.Label);
                options.Add((JsonNode)new JsonObject
                {
                    ["label"] = driveLabel + (FreeBytes(p.Root) is { } f ? "  ·  " + L.F("{0} free", DiskUsage.Format(f)) : ""),
                    ["sub"] = p.Root,
                });
            }
            var o = new JsonObject
            {
                ["places"] = options,
                ["selected"] = selected,
                ["pickLabel"] = L.T("Choose another folder…"),
                ["folder"] = folder,
                ["free"] = avail is { } a ? DiskUsage.Format(a) : "—",
                ["needed"] = plan is not null ? DiskUsage.Format(plan.TotalBytes) : planError is not null ? "—" : L.T("Reading…"),
                ["reading"] = plan is null && planError is null,
                ["desktopShortcut"] = desktopShortcut,
                ["startMenuShortcut"] = startMenuShortcut,
                ["shortcutLabels"] = new JsonObject
                {
                    ["desktop"] = L.T("Create desktop shortcut"),
                    ["startMenu"] = L.T("Create Start Menu shortcut"),
                },
            };
            bool ok = true;
            if (plan is not null)
            {
                long size = plan.TotalBytes;
                bool fits = avail is null || avail >= size;
                if (avail is { } all && all > 0) o["meter"] = Math.Clamp((double)size / all, 0, 1);
                o["meterError"] = !fits;
                if (!fits)
                {
                    o["alert"] = new JsonObject { ["severity"] = "error", ["title"] = L.T("Not enough space"), ["text"] = L.F("{0} needs {1} more. Free some space or pick another drive.", game.Name, DiskUsage.Format(size - avail!.Value)) };
                    ok = false;
                }
            }
            else if (planError is not null)
                o["alert"] = new JsonObject { ["severity"] = "warning", ["title"] = L.F("{0} did not send the file list", StoreLogos.Label(game.Store)), ["text"] = planError + " " + L.T("Install tries again.") };
            o["buttons"] = new JsonArray((JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
                (JsonNode)new JsonObject { ["id"] = "install", ["label"] = L.T("Install"), ["style"] = "accent", ["disabled"] = !ok });
            return o;
        }

        var art = game.Wide ?? (game.Id.StartsWith("steam:", StringComparison.OrdinalIgnoreCase) ? $"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{game.Id[6..]}/header.jpg" : game.Cover);
        var spec = State();
        spec["title"] = L.T("Install");
        spec["kind"] = "install";
        spec["game"] = game.Name;
        spec["art"] = art;
        spec["brand"] = game.Store.ToString();
        spec["byLine"] = L.F("Downloaded directly by Hybrid Launcher ({0})", StoreLogos.Label(game.Store));
        spec["captions"] = new JsonObject { ["where"] = L.T("INSTALL TO:"), ["needed"] = L.T("DISK SPACE REQUIRED"), ["free"] = L.T("DISK SPACE AVAILABLE") };
        spec["default"] = "install";
        spec["wide"] = true;
        var modal = WebDialogs.Open(spec);
        void Patch() => modal.Patch(State());

        // The file list, read while the window is open (a big game takes some seconds: every depot's manifest).
        _ = Task.Run(async () =>
        {
            try { plan = await Downloads.PlanAsync(game, places[0].Root, cts.Token); }
            catch (OperationCanceledException) { return; }
            catch (Exception ex)
            {
                Log.Warn($"Install dialog, file list of {game.Name}: {ex.Message}");
                planError = ex.Message;
            }
            DispatcherQueue.Main.TryEnqueue(Patch);
        });

        bool install = false;
        while (true)
        {
            var r = await modal.NextAsync();
            var pressed = WebBridge.Str(r, "button");
            if (pressed == "place")
            {
                // The picker is a window of its own: the install window stays open behind it.
                int index = int.TryParse(WebDialogs.Val(r["values"] as JsonObject ?? [], "index"), out int i) ? i : -1;
                if (index >= 0 && index < places.Count) selected = index;
                else if (await Pickers.PickFolderAsync(App.Window) is { } dir)
                {
                    places.Add(new Place(dir, Path.GetFileName(dir.TrimEnd('\\')) is { Length: > 0 } n ? n : dir));
                    selected = places.Count - 1;
                }
                Patch();
                continue;
            }
            if (pressed == "shortcut")
            {
                var vals = r["values"] as JsonObject ?? [];
                var which = WebDialogs.Val(vals, "which");
                bool on = WebDialogs.Val(vals, "on") == "true";
                if (which == "desktop") desktopShortcut = on;
                else if (which == "startMenu") startMenuShortcut = on;
                Patch();
                continue;
            }
            install = pressed == "install";
            break;
        }
        modal.Close();
        cts.Cancel();
        if (!install) return false;
        var target = places[selected].Root;
        if (!Downloads.EnsureWritable(target))
        {
            App.Window?.ShowError(L.T("Could not install"), L.F("Hybrid Launcher may not write in {0}. Allow it when Windows asks, or choose another folder in Downloads → Accounts.", target));
            return false;
        }
        Downloads.StartDirect(game, target, plan, desktopShortcut: desktopShortcut, startMenuShortcut: startMenuShortcut);
        return true;
    }

    /// <summary>The folders offered: the store's own (or the one chosen in Accounts) first, then the launcher's, then the other Steam libraries.</summary>
    static List<Place> Places(GameStore store)
    {
        var list = new List<Place>();
        void Add(string root, string label)
        {
            if (string.IsNullOrWhiteSpace(root) || list.Any(p => p.Root.TrimEnd('\\').Equals(root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))) return;
            list.Add(new Place(root, label));
        }
        var launcher = Downloads.LauncherRoot(store);
        var chosen = Downloads.InstallRootFor(store);
        Add(chosen, chosen.Equals(launcher, StringComparison.OrdinalIgnoreCase) ? L.F("{0}'s folder", StoreLogos.Label(store)) : L.T("Your install folder"));
        Add(launcher, L.F("{0}'s folder", StoreLogos.Label(store)));
        if (store == GameStore.Steam)
        {
            try
            {
                foreach (var lib in SteamScanner.Libraries()) Add(Path.Combine(lib, "steamapps", "common"), L.T("Steam library"));
            }
            catch (Exception ex) { Log.Warn($"Steam libraries: {ex.Message}"); }
        }
        // Epic and GOG keep no library list: the folders their installed games sit in are their libraries.
        else if (store is GameStore.Epic or GameStore.Gog)
        {
            var libs = store == GameStore.Epic ? EpicScanner.Libraries() : GogScanner.Libraries();
            foreach (var lib in libs.Take(4)) Add(lib, L.F("{0} library", StoreLogos.Label(store)));
        }
        return list;
    }

    static long? FreeBytes(string root)
    {
        try { return Path.GetPathRoot(Path.GetFullPath(root)) is { Length: > 0 } drive ? new DriveInfo(drive).AvailableFreeSpace : null; }
        catch { return null; }
    }

    static string DriveLabel(string root, string fallbackLabel)
    {
        try
        {
            var drive = Path.GetPathRoot(Path.GetFullPath(root));
            if (string.IsNullOrEmpty(drive)) return fallbackLabel;
            var info = new DriveInfo(drive);
            var letter = drive.TrimEnd('\\');
            var vol = !string.IsNullOrWhiteSpace(info.VolumeLabel) ? info.VolumeLabel : fallbackLabel;
            return $"{vol} ({letter})";
        }
        catch
        {
            var d = Path.GetPathRoot(root)?.TrimEnd('\\');
            return d is { Length: > 0 } ? $"{fallbackLabel} ({d})" : fallbackLabel;
        }
    }
}
