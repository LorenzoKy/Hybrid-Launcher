using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;
using Windows.UI;

namespace HybridLauncher;

/// <summary>
/// The bell in the title bar, beside Minimize: every notification the app sent (OptiScaler and Ultra+ updates, a new Hybrid
/// Launcher) and the Ultra+ updates it installed by itself, kept in <see cref="Inbox"/> so one you missed can still be read.
/// A badge counts the unread ones; opening the list reads them, a click on one opens where it points. The bell and its list
/// are drawn by the page (TitleBar.tsx, ShellFeed); this keeps what they mean.
/// </summary>
public sealed partial class MainWindow
{
    void InitInbox() => Inbox.Changed += ShellFeed.Changed;

    /// <summary>
    /// Whether a Windows pop-up goes out for this kind now: not when turned off in Settings → Notifications, nor while a game
    /// runs with "Quiet while playing" (the bell keeps it either way).
    /// </summary>
    static bool Popup(string kind)
    {
        var s = AppState.Settings;
        if (s.PopupOff.Contains(kind)) return false;
        if (s.QuietWhilePlaying && GameSessions.Active().Count > 0) { Log.Info($"Notification ({kind}) kept in the bell only: a game is running"); return false; }
        return true;
    }

    /// <summary>Settings → Notifications changed: the bell shows or hides, the list is read again (kept days, kinds).</summary>
    public void InboxSettingsChanged()
    {
        Inbox.Reload();
        ShellFeed.Changed();
    }

    internal void OpenInboxEntryFromWeb(InboxEntry entry)
    {
        Inbox.MarkRead(entry);
        OpenInboxTarget(entry.Kind, entry.GameId, entry.Tab);
    }

    void OpenInboxTarget(string kind, string? gameId, string? tab)
    {
        ShowFromTray();
        if (kind == Inbox.App)
        {
            if (AppUpdater.Available is { } release) _ = AppUpdater.OfferAsync(release);
            return;
        }
        if (gameId is null || AppState.Find(gameId) is null) return;
        if (tab is not null) AppState.Settings.GameTab = tab;
        OpenGame(gameId);
        if (tab is not null) GameFeed.ShowTab(tab);
    }

    internal static string InboxKindName(string kind) => kind switch
    {
        Inbox.Opti => "OptiScaler",
        Inbox.Ultra => "Ultra+",
        Inbox.Mods => L.T("Mods"),
        Inbox.Achievement => L.T("Achievements"),
        _ => AppInfo.Name,
    };

    internal static (string Glyph, string Color) InboxKindVisual(string kind)
    {
        var (glyph, tint) = kind switch
        {
            Inbox.Opti => (Features.Find(Features.Opti)!.Glyph, Features.Find(Features.Opti)!.Tint),
            Inbox.Ultra => (Features.Find(Features.UltraPlus)!.Glyph, Features.Find(Features.UltraPlus)!.Tint),
            Inbox.Mods => ("\uEA86", 0xFFF07F2Au),
            Inbox.Achievement => ("\uE734", 0xFFF2C94Cu),
            _ => ("", 0xFF5FA8FFu),
        };
        var c = Palettes.Adapt(Color.FromArgb((byte)(tint >> 24), (byte)(tint >> 16), (byte)(tint >> 8), (byte)tint));
        return (glyph, WebTheme.Css(c));
    }

    internal static string InboxDayGroup(DateTime utc)
    {
        var day = utc.ToLocalTime().Date;
        if (day >= DateTime.Today) return L.T("Today");
        if (day == DateTime.Today.AddDays(-1)) return L.T("Yesterday");
        if (day > DateTime.Today.AddDays(-7)) return L.T("This week");
        return L.T("Earlier");
    }

    internal static string InboxWhen(DateTime utc)
    {
        var local = utc.ToLocalTime();
        var ago = DateTime.Now - local;
        if (ago.TotalMinutes < 1) return L.T("Just now");
        if (ago.TotalMinutes < 60) return L.F("{0} min ago", (int)ago.TotalMinutes);
        if (local.Date == DateTime.Today) return L.F("Today, {0:HH:mm}", local);
        if (local.Date == DateTime.Today.AddDays(-1)) return L.F("Yesterday, {0:HH:mm}", local);
        return local.ToString("d MMM, HH:mm", System.Globalization.CultureInfo.CurrentCulture);
    }
}
