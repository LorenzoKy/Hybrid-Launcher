using HybridLauncher.Core;
using HybridLauncher.Core.Media;
using HybridLauncher.Helpers;
using Windows.UI;

namespace HybridLauncher;

/// <summary>
/// The game page's Overview cards (the Dashboard): which there are, their order and what is hidden, each card's colour and
/// description, and the words its lines use (news kinds, day names, trophy tiers). Drawn by Dashboard.tsx through GameFeed.
/// </summary>
public static class DashboardCards
{
    /// <summary>A part of the Dashboard: its id (settings key), title, glyph, and whether it is a section of the main column (else a side card).</summary>
    public sealed record DashCard(string Id, string Title, string Glyph, bool Wide)
    {
        public string Name => L.T(Title);
    }

    /// <summary>Every part, in its default order: the main column's sections first, then the side column's cards.</summary>
    public static readonly DashCard[] All =
    [
        new("media", "Trailers and screenshots", "\uE714", true),
        new("spotlight", "Spotlight", "\uE735", true),
        new("news", "News and updates", "\uE789", true),
        new("about", "About this game", "\uE946", true),
        new("wikis", "Wikis", "", true),
        new("requirements", "System requirements", "\uE7F4", true),
        new("reviews", "Steam reviews", "\uE90A", true),
        new("achievements", "Achievements", Icons.TrophyGlyph, false),
        // Mods under Activity (2.0.0-rc.11).
        new("activity", "Activity", "\uE81C", false),
        new("mods", "Mods", "\uE74C", false),
        new("controllers", "Controllers", "\uE7FC", false),
        new("time", "How long to beat", "\uE916", false),
        // Scores above Details (1.4.0-rc.20).
        new("game", "Scores", "", false),
        // Will it run? (3.0.0-rc.9): this PC against the store's minimum and recommended.
        new("runcheck", "Will it run?", "", false),
        new("details", "Details", "", false),
        new("languages", "Languages", "", false),
    ];

    /// <summary>Marks an order saved for this layout (rc.8); an older one (the masonry's, the first Dashboard's) is dropped.</summary>
    public const string OrderMark = "#columns";

    /// <summary>The parts in the user's order (parts missing from the saved order keep their default place).</summary>
    public static List<DashCard> Ordered()
    {
        var order = AppState.Settings.DashboardOrder;
        if (!order.Contains(OrderMark)) order = [];
        return [.. All.OrderBy(c => order.IndexOf(c.Id) is var i and >= 0 ? i : 100 + Array.IndexOf(All, c))];
    }

    /// <summary>
    /// A card the user unticked in the customize panel. Hidden cards saved without that panel's order mark come from an older
    /// layout (the cards' own hide menu, gone since 2.0.0-rc.6) and are dropped with that layout's order: an Achievements card
    /// hidden that way stayed away in rc.10 with no way to see why.
    /// </summary>
    public static bool Hidden(string id) => AppState.Settings.DashboardOrder.Contains(OrderMark) && AppState.Settings.DashboardHidden.Contains(id);

    public static Color TintOf(string id) => id switch
    {
        "spotlight" => CardTints.Orange,
        "news" => CardTints.Blue,
        "activity" => CardTints.Teal,
        "achievements" => CardTints.Gold,
        "mods" => CardTints.Pink,
        "media" => CardTints.Red,
        "about" => CardTints.Pink,
        "details" => CardTints.Violet,
        "runcheck" => CardTints.Green,
        "controllers" => CardTints.Blue,
        "wikis" => CardTints.Teal,
        "requirements" => CardTints.Orange,
        "languages" => CardTints.Teal,
        "reviews" => CardTints.Blue,
        "game" => CardTints.Slate,
        _ => CardTints.Green,
    };

    public static GameEvent FromNews(NewsItem n) => new(n.Url, n.AppId ?? "", n.PatchNotes ? GameEventKind.Update : GameEventKind.News, n.Title, "", n.Excerpt,
        n.Date, n.Image, null, [], []);

    /// <summary>Steam's words for each kind of post, and its colour.</summary>
    public static string KindName(GameEventKind k) => k switch
    {
        GameEventKind.MajorUpdate => L.T("Major update"),
        GameEventKind.Update => L.T("Regular update"),
        GameEventKind.SmallUpdate => L.T("Small update"),
        GameEventKind.Event => L.T("Event"),
        _ => L.T("News"),
    };

    /// <summary>"Today", "Yesterday", then the date ("26 October", with the year when it is not this year).</summary>
    public static string DayName(DateTime local)
    {
        int days = (DateTime.Now.Date - local.Date).Days;
        return days switch
        {
            <= 0 => L.T("Today"),
            1 => L.T("Yesterday"),
            _ => local.ToString(local.Year == DateTime.Now.Year ? "d MMMM" : "d MMMM yyyy"),
        };
    }

    /// <summary>Bronze, Silver or Gold by the share of players who have it, as the achievement pop-ups pick their trophy.</summary>
    public static string TierName(double? percent) => percent switch { null or >= 30 => "Bronze", >= 10 => "Silver", _ => "Gold" };

    /// <summary>What each card shows, for the customize dialog.</summary>
    public static string Info(string id) => id switch
    {
        "spotlight" => L.T("The post Steam features, or the newest major update, always first: its summary and what it changes."),
        "news" => L.T("The game's posts on Steam by kind, read here, and every update in the version history."),
        "activity" => L.T("Your sessions and the achievements you unlock, by day."),
        "achievements" => L.T("Progress, the latest unlocked and your rarest."),
        "mods" => L.T("OptiScaler, ReShade, RenoDX and Ultra+ in the game's folder, each with its tab."),
        "game" => L.T("Steam reviews and Metacritic scores."),
        "media" => L.T("The store's trailers and screenshots."),
        "about" => L.T("The store's description of the game."),
        "details" => L.T("Developer, publisher, release date, genres, Steam Deck, controller, features, size and website."),
        "runcheck" => L.T("This PC's graphics card, processor, memory and space against what the game asks for."),
        "controllers" => L.T("Controller support, and the game's layout in Steam Input."),
        "wikis" => L.T("What the OptiScaler wiki and PCGamingWiki say about the game."),
        "requirements" => L.T("Minimum and recommended PC."),
        "languages" => L.T("Interface, audio and subtitles by language."),
        "reviews" => L.T("Steam's ratings and the most helpful and newest reviews."),
        _ => L.T("HowLongToBeat's times, and how far your own hours go."),
    };
}

/// <summary>The colours of the card badges: one per kind of content, read through the palette (one that harmonises softens them).</summary>
public static class CardTints
{
    public static Color Gold => Palettes.Adapt(Color.FromArgb(0xFF, 0xF2, 0xB8, 0x2E));
    public static Color Blue => Palettes.Adapt(Color.FromArgb(0xFF, 0x3D, 0x9B, 0xFF));
    public static Color Green => Palettes.Adapt(Color.FromArgb(0xFF, 0x3F, 0xC2, 0x6A));
    public static Color Teal => Palettes.Adapt(Color.FromArgb(0xFF, 0x22, 0xB8, 0xB0));
    public static Color Orange => Palettes.Adapt(Color.FromArgb(0xFF, 0xF0, 0x7F, 0x2A));
    public static Color Red => Palettes.Adapt(Color.FromArgb(0xFF, 0xE5, 0x48, 0x4D));
    public static Color Pink => Palettes.Adapt(Color.FromArgb(0xFF, 0xE0, 0x5C, 0xB8));
    public static Color Slate => Palettes.Adapt(Color.FromArgb(0xFF, 0x8B, 0x94, 0xA8));
    public static Color Yellow => Palettes.Adapt(Color.FromArgb(0xFF, 0xF5, 0xC5, 0x18));
    public static Color Violet => Palettes.Adapt(Color.FromArgb(0xFF, 0x9A, 0x7C, 0xFF));
}
