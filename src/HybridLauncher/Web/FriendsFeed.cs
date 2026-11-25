using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The Steam friends list (FriendsModal.tsx) and the footer's badge of friends online: read when the list opens, quietly a few
/// seconds after start, and again (once per burst) when Steam says a friend changed.
/// </summary>
internal static class FriendsFeed
{
    /// <summary>Online friends, after the last load (the footer's badge).</summary>
    public static int OnlineCount { get; private set; }

    public static event Action? CountChanged;

    static DispatcherQueueTimer? _redraw;

    /// <summary>A quiet read for the badge (8 s after start when signed in to Steam), then kept current on Steam's changes.</summary>
    public static void LoadQuietly() => DispatcherQueue.Main.TryEnqueue(() =>
    {
        if (_redraw is null)
        {
            _redraw = DispatcherQueue.Main.CreateTimer();
            _redraw.Interval = TimeSpan.FromMilliseconds(400);
            _redraw.IsRepeating = false;
            _redraw.Tick += (_, _) => _ = LoadAsync();
            // Steam's updates come in bursts on SteamKit2's thread: one read for each burst.
            SteamAccount.FriendsChanged += () => DispatcherQueue.Main.TryEnqueue(() => { _redraw.Stop(); _redraw.Start(); });
        }
        _ = LoadAsync();
    });

    public static void Register()
    {
        WebBridge.On("friends.load", async _ => await LoadAsync());
        WebBridge.On("friends.open", a =>
        {
            var url = WebBridge.Str(a, "url");
            if (!string.IsNullOrEmpty(url)) Ui.Open(url);
        });
    }

    static async Task<JsonNode?> LoadAsync()
    {
        try
        {
            var friends = await SteamAccount.FriendsAsync(CancellationToken.None);
            int online = friends.Count(f => f.Online);
            if (online != OnlineCount) { OnlineCount = online; CountChanged?.Invoke(); }
            var groups = new JsonArray();
            foreach (var group in friends.GroupBy(f => f.Rank switch { 0 => 0, 1 or 2 => 1, _ => 2 }).OrderBy(g => g.Key))
            {
                string label = group.Key switch { 0 => L.T("IN GAME"), 1 => L.T("ONLINE"), _ => L.T("OFFLINE") };
                var list = new JsonArray();
                foreach (var f in group)
                {
                    string detail;
                    if (f.InGame && f.Online) detail = f.PlayingName ?? L.T("In a game");
                    else if (f.Online)
                    {
                        detail = f.State switch
                        {
                            SteamKit2.EPersonaState.Away or SteamKit2.EPersonaState.Snooze => L.T("Away"),
                            SteamKit2.EPersonaState.Busy => L.T("Busy"),
                            _ => L.T("Online"),
                        };
                    }
                    else if (f.LastOnline is { } t)
                    {
                        var ago = DateTime.UtcNow - t.ToUniversalTime();
                        detail = ago.TotalMinutes < 60 ? L.F("Last online {0} min ago", Math.Max(1, (int)ago.TotalMinutes))
                            : ago.TotalHours < 48 ? L.F("Last online {0} h ago", (int)ago.TotalHours)
                            : L.F("Last online {0} days ago", (int)ago.TotalDays);
                    }
                    else detail = L.T("Offline");

                    list.Add((JsonNode)new JsonObject
                    {
                        ["steamId"] = f.SteamId.ToString(),
                        ["name"] = f.Name,
                        ["avatar"] = f.AvatarUrl,
                        ["online"] = f.Online,
                        ["inGame"] = f.InGame && f.Online,
                        ["detail"] = detail,
                        ["profileUrl"] = f.ProfileUrl,
                        ["playingAppId"] = f.PlayingAppId,
                        ["playingName"] = f.PlayingName,
                    });
                }
                groups.Add((JsonNode)new JsonObject
                {
                    ["label"] = $"{label}  ({group.Count()})",
                    ["items"] = list,
                });
            }
            return new JsonObject
            {
                ["summary"] = friends.Count == 0 ? L.T("No friends on this Steam account yet.") : L.F("{0} online of {1}", online, friends.Count),
                ["groups"] = groups,
                ["error"] = null,
            };
        }
        catch (Exception ex)
        {
            return new JsonObject { ["summary"] = L.F("Could not read the friends list: {0}", ex.Message), ["groups"] = new JsonArray(), ["error"] = ex.Message };
        }
    }
}
