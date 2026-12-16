using System.Globalization;
using System.Text.RegularExpressions;
using System.Xml.Linq;
using HybridLauncher.Core.Achievements;
using Microsoft.Win32;

namespace HybridLauncher.Core.Hardware;

/// <summary>One notification Windows shows in its notification centre.</summary>
public sealed record SystemNotification(long Id, string App, string Title, string Text, DateTime Arrived);

/// <summary>
/// The notifications in Windows' notification centre (3.0.0-rc.9), for Big Picture's Alerts ("All") and its pop-ups. Read
/// only, from the user's own notification database (%LOCALAPPDATA%\Microsoft\Windows\Notifications\wpndatabase.db) through
/// Windows' SQLite: the documented listener API (UserNotificationListener) needs a packaged app. Nothing is written,
/// removed or marked; a database that cannot be read gives an empty list. Only toasts, newest first.
/// </summary>
public static class SystemNotifications
{
    static string DbPath => Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Microsoft", "Windows", "Notifications", "wpndatabase.db");

    public static bool Available => File.Exists(DbPath);

    static readonly Dictionary<string, string> AppNames = new(StringComparer.OrdinalIgnoreCase);

    public static List<SystemNotification> Read(int max = 40)
    {
        var list = new List<SystemNotification>();
        if (!Available) return list;
        try
        {
            using var db = WinSqlite.Open(DbPath);
            var rows = db.Query(
                "SELECT n.Id, h.PrimaryId, n.Payload, n.ArrivalTime FROM Notification n JOIN NotificationHandler h ON h.RecordId = n.HandlerId " +
                "WHERE n.Type = 'toast' ORDER BY n.ArrivalTime DESC LIMIT " + Math.Clamp(max, 1, 200).ToString(CultureInfo.InvariantCulture), 4);
            foreach (var r in rows)
            {
                if (!long.TryParse(r[0], out var id) || r[2] is not { Length: > 0 } xml) continue;
                var (title, text, attribution) = ParsePayload(xml);
                if (title.Length == 0 && text.Length == 0) continue;
                var when = long.TryParse(r[3], out var ft) && ft > 0 ? DateTime.FromFileTimeUtc(ft) : DateTime.UtcNow;
                var app = attribution.Length > 0 ? attribution : AppName(r[1] ?? "");
                list.Add(new SystemNotification(id, app, title, text, when));
            }
        }
        catch (Exception ex) { Log.Warn($"Windows notifications: {ex.Message}"); }
        return list;
    }

    /// <summary>The toast's first text (title), the rest (body) and an attribution line if there is one.</summary>
    static (string Title, string Text, string Attribution) ParsePayload(string xml)
    {
        try
        {
            var start = xml.IndexOf('<');
            if (start > 0) xml = xml[start..];
            var doc = XDocument.Parse(xml);
            var texts = doc.Descendants().Where(e => e.Name.LocalName == "text").ToList();
            var attribution = texts.FirstOrDefault(t => (string?)t.Attribute("placement") == "attribution")?.Value.Trim() ?? "";
            var plain = texts.Where(t => (string?)t.Attribute("placement") != "attribution").Select(t => Clean(t.Value)).Where(t => t.Length > 0).ToList();
            return (plain.FirstOrDefault() ?? "", string.Join(" · ", plain.Skip(1).Take(3)), attribution);
        }
        catch { return ("", "", ""); }
    }

    static string Clean(string s) => Regex.Replace(s, @"\s+", " ").Trim();

    /// <summary>A readable name for the app that sent it: its registered display name, else its id made readable.</summary>
    public static string AppName(string primaryId)
    {
        lock (AppNames)
            if (AppNames.TryGetValue(primaryId, out var known)) return known;
        string name = "";
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Classes\AppUserModelId\" + primaryId);
            if (key?.GetValue("DisplayName") is string dn && dn.Length > 0 && !dn.StartsWith('@')) name = dn;
        }
        catch { }
        if (name.Length == 0)
        {
            var id = primaryId;
            if (id.Contains('\\')) id = Path.GetFileNameWithoutExtension(id.TrimEnd('\\'));
            var bang = id.IndexOf('!');
            if (bang > 0) id = id[..bang];
            var underscore = id.IndexOf('_');
            if (underscore > 0) id = id[..underscore];
            var parts = id.Split('.', StringSplitOptions.RemoveEmptyEntries);
            var last = parts.Length == 0 ? id : parts[^1];
            if (last.Equals("App", StringComparison.OrdinalIgnoreCase) && parts.Length > 1) last = parts[^2];
            name = Regex.Replace(last, @"(?<=[a-z])(?=[A-Z])", " ");
            if (name.Length == 0) name = "Windows";
        }
        lock (AppNames) AppNames[primaryId] = name;
        return name;
    }
}
