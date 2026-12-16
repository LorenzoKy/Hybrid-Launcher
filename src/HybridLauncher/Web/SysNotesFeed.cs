using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Hardware;

namespace HybridLauncher.Web;

/// <summary>
/// Windows' own notifications for Big Picture (3.0.0-rc.9): the Alerts tab's "All" list and the console-style pop-ups ask
/// for them with sysnotes.list (read only, see SystemNotifications). The page asks only while it needs them.
/// </summary>
internal static class SysNotesFeed
{
    public static void Register()
    {
        WebBridge.On("sysnotes.list", async a =>
        {
            int max = a["max"] is JsonValue v && v.TryGetValue<int>(out var m) ? m : 30;
            var items = await Task.Run(() => SystemNotifications.Read(max));
            var arr = new JsonArray();
            foreach (var n in items)
            {
                var local = n.Arrived.ToLocalTime();
                arr.Add((JsonNode)new JsonObject
                {
                    ["id"] = n.Id.ToString(System.Globalization.CultureInfo.InvariantCulture),
                    ["app"] = n.App,
                    ["title"] = n.Title,
                    ["text"] = n.Text,
                    ["at"] = new DateTimeOffset(n.Arrived).ToUnixTimeMilliseconds(),
                    ["when"] = local.Date == DateTime.Today ? local.ToString("HH:mm") : local.ToString("d MMM, HH:mm"),
                });
            }
            return (JsonNode?)new JsonObject { ["available"] = SystemNotifications.Available, ["items"] = arr };
        });
    }
}
