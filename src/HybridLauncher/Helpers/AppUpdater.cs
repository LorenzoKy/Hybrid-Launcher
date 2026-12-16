using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// The app's own updates, on screen: checked a few seconds after start (when Settings → About allows it) and from the About
/// tab; a newer version asks once, in a dialog with its notes, and one click downloads it, closes the app and starts the
/// updated one. Nothing else is asked.
/// </summary>
static class AppUpdater
{
    /// <summary>The newer release found by the last check, for the About tab.</summary>
    public static AppRelease? Available { get; private set; }

    public static event Action? Changed;

    static bool _busy;

    /// <summary>At start: a quiet check; a version the user put off with Later is not asked again.</summary>
    public static async Task CheckAtStartAsync()
    {
        if (Environment.GetCommandLineArgs().Contains(AppUpdates.UpdatedSwitch, StringComparer.OrdinalIgnoreCase))
        {
            App.Window?.ShowSuccess(L.F("Updated to {0} {1}.", AppInfo.Name, AppUpdates.FriendlyVersion));
            _ = Task.Run(async () => { await Task.Delay(5000); AppUpdates.CleanUp(); });
        }
        await Task.Delay(TimeSpan.FromSeconds(8));
        // 2.3: not only at start. A Hybrid Launcher left open for days (in the tray) looks again every six hours on the clock,
        // and when the window comes back after an hour; each version is offered once.
        string? offered = null;
        while (true)
        {
            if (AppState.Settings.CheckAppUpdates && !_busy)
            {
                var release = await CheckAsync(quiet: true);
                Log.Info($"App update check: {(release is null ? "up to date" : $"{release.FriendlyName} ({release.Tag}) available")} (this is {AppUpdates.DisplayVersion})");
                if (release is not null && release.DisplayVersion != offered && AppState.Settings.SkippedAppUpdate != release.DisplayVersion)
                {
                    offered = release.DisplayVersion;
                    await OfferAsync(release);
                }
            }
            try { await WallClock.WaitAsync(DateTime.UtcNow, TimeSpan.FromHours(6), TimeSpan.FromHours(1), CancellationToken.None); }
            catch (OperationCanceledException) { return; }
        }
    }

    /// <summary>Asks GitHub for a newer version; null when this is the newest. Not quiet: a failure is shown.</summary>
    public static async Task<AppRelease?> CheckAsync(bool quiet)
    {
        if (!Core.Net.NetworkState.IsOnline) return null;
        try
        {
            Available = await AppUpdates.CheckAsync(CancellationToken.None);
        }
        catch (Exception ex)
        {
            Log.Warn($"Update check: {ex.Message}");
            if (!quiet) App.Window?.ShowError(L.T("Could not check for updates"), ex.Message, ex);
            return null;
        }
        Changed?.Invoke();
        return Available;
    }

    /// <summary>The same question in the web pages' own window (Modal.tsx): the notes, then the download's progress in place.</summary>
    static async Task OfferWebAsync(AppRelease release)
    {
        var lines = release.Notes.Length > 0 ? Core.Media.MarkdownText.ToLines(release.Notes) : [];
        if (lines.FirstOrDefault() is { Heading: true } first && (first.Text.Contains(release.Version.ToString(3), StringComparison.Ordinal) || first.Text.Contains(release.DisplayVersion, StringComparison.OrdinalIgnoreCase) || first.Text.Contains(release.FriendlyName, StringComparison.OrdinalIgnoreCase))) lines.RemoveAt(0);
        var sub = L.F("You have {0}", AppUpdates.FriendlyVersion);
        if (release.Published is { } when) sub += " · " + L.F("released {0}", when.LocalDateTime.ToString("d MMMM yyyy", System.Globalization.CultureInfo.CurrentCulture));
        var modal = Web.WebDialogs.Open(new System.Text.Json.Nodes.JsonObject
        {
            ["title"] = L.T("Update available"),
            ["head"] = new System.Text.Json.Nodes.JsonObject { ["title"] = $"{AppInfo.Name} {release.FriendlyName}", ["sub"] = sub },
            ["notes"] = lines.Count > 0 ? Web.GameFeed.Lines(lines) : new System.Text.Json.Nodes.JsonArray(),
            ["notesEmpty"] = L.T("No notes for this version."),
            ["foot"] = L.T("The app closes for a moment and opens again by itself; your games, settings and accounts stay as they are."),
            ["link"] = new System.Text.Json.Nodes.JsonObject { ["label"] = L.T("Open on GitHub"), ["url"] = release.PageUrl },
            ["wide"] = true,
            ["buttons"] = new System.Text.Json.Nodes.JsonArray(
                (System.Text.Json.Nodes.JsonNode)Web.WebDialogs.Button("later", L.T("Later")),
                (System.Text.Json.Nodes.JsonNode)new System.Text.Json.Nodes.JsonObject { ["id"] = "update", ["label"] = L.T("Update now"), ["style"] = "accent", ["keep"] = true }),
            ["default"] = "update",
        });
        while (true)
        {
            var result = await modal.NextAsync();
            if (Web.WebBridge.Str(result, "button") != "update")
            {
                if (!_busy)
                {
                    AppState.Settings.SkippedAppUpdate = release.DisplayVersion;
                    SettingsStore.Save();
                }
                return;
            }
            // The window stays open with the download's progress, then the app closes.
            _busy = true;
            modal.Patch(new System.Text.Json.Nodes.JsonObject { ["disabled"] = true, ["status"] = L.T("Downloading the update…"), ["progress"] = 0 });
            try
            {
                double total = release.ZipSize / 1048576.0;
                var exe = await AppUpdates.DownloadAsync(release, new Progress<double>(p =>
                    modal.Patch(new System.Text.Json.Nodes.JsonObject
                    {
                        ["progress"] = p,
                        ["status"] = total > 0 ? L.F("Downloading the update… {0:0.0} of {1:0.0} MB", p * total, total) : L.T("Downloading the update…"),
                    })), CancellationToken.None);
                modal.Patch(new System.Text.Json.Nodes.JsonObject { ["status"] = L.T("Restarting…") });
                AppState.Settings.SkippedAppUpdate = null;
                SettingsStore.Save();
                AppUpdates.Start(exe);
                App.Window?.Quit();
                return;
            }
            catch (Exception ex)
            {
                Log.Error("Update download failed", ex);
                modal.Patch(new System.Text.Json.Nodes.JsonObject { ["disabled"] = false, ["status"] = L.F("The update could not be downloaded: {0}", ex.Message) });
                _busy = false;
            }
        }
    }

    /// <summary>The one question: update now (download, close, start the new version) or later.</summary>
    public static async Task OfferAsync(AppRelease release)
    {
        if (_busy || !await Web.WebDialogs.ReadyAsync()) return;
        await OfferWebAsync(release);
    }
}
