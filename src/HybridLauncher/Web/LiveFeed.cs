using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;

namespace HybridLauncher.Web;

/// <summary>
/// What moves while the pages are open, for every cover's Play pill and download bar: the games running (Starting, Playing,
/// Closing) and the downloads with their progress. One small event ("live"), sent when a session or a download changes;
/// the covers themselves are not sent again for it.
/// </summary>
internal static class LiveFeed
{
    public static void Register()
    {
        GameSessions.Changed += _ => WebFeeds.Later("live", () => Push());
        Downloads.Changed += () => WebFeeds.Later("live", () => Push());
        // 3.0.0-rc.7: mods being installed or removed (GameJobs), for the floating progress bar on every page and in Big Picture.
        Helpers.GameJobs.Changed += _ => WebFeeds.Later("live", () => Push());
        Helpers.GameJobs.Progress += _ => WebFeeds.Later("live", () => Push());
    }

    public static void Push(bool force = false)
    {
        var sessions = new JsonObject();
        foreach (var g in AppState.Games)
        {
            var state = GameSessions.State(g.Id);
            if (state != GameRunState.Stopped) sessions[g.Id] = state.ToString().ToLowerInvariant();
        }
        var jobs = new JsonObject();
        foreach (var j in Downloads.All)
        {
            if (j.State is not (DownloadState.Downloading or DownloadState.Waiting or DownloadState.Paused)) continue;
            jobs[j.Id] = new JsonObject
            {
                ["state"] = j.State.ToString().ToLowerInvariant(),
                ["fraction"] = Math.Round(j.Fraction, 4),
                ["known"] = j.Total > 0,
                ["queued"] = j.Queued,
                ["error"] = j.Error is not null,
                ["text"] = OwnedLibrary.StateText(j),
                // An install (the game not on this PC yet) or an update of a game installed.
                ["installing"] = AppState.Find(j.Id) is not { Installing: false },
            };
        }
        var mods = new JsonArray();
        foreach (var m in Helpers.GameJobs.All)
        {
            mods.Add((JsonNode)new JsonObject
            {
                ["gameId"] = m.GameId,
                ["title"] = m.Title.Length > 0 ? m.Title : AppState.Find(m.GameId)?.Title ?? "",
                ["what"] = m.What,
                ["kind"] = m.Kind,
                // Rounded to a tenth of a percent: a download reporting every few KB does not send a new event each time.
                ["fraction"] = m.Fraction < 0 ? -1 : Math.Round(Math.Clamp(m.Fraction, 0, 1), 3),
                ["stage"] = m.Stage,
                ["failed"] = m.Failed,
            });
        }
        WebFeeds.Send("live", new JsonObject { ["sessions"] = sessions, ["jobs"] = jobs, ["mods"] = mods }, force);
    }
}
