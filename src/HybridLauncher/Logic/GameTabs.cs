using HybridLauncher.Core;
using Windows.UI;

namespace HybridLauncher;

/// <summary>A tab of the game page: its id (saved in settings), name, icon and the icon's colour.</summary>
public sealed record GameTab(string Id, string Title, string Glyph, Color BaseTint, string Description)
{
    /// <summary>The icon's colour as the palette wants it (Cozy softens it).</summary>
    public Color Tint => HybridLauncher.Helpers.Palettes.Adapt(BaseTint);

    /// <summary>The title and description in the UI language (the English ones are the keys).</summary>
    public string Name => L.T(Title);
    public string Info => L.T(Description);
}

/// <summary>
/// The game page tabs: the order the user arranged, the ones hidden everywhere and the ones hidden for one game.
/// Tabs missing from the saved order (new in an update) keep their default place.
/// </summary>
public static class GameTabs
{
    static Color C(uint argb) => Color.FromArgb((byte)(argb >> 24), (byte)(argb >> 16), (byte)(argb >> 8), (byte)argb);

    public static readonly GameTab[] All =
    [
        // The game's home (2.0.0-rc.10): a large house icon, no name, at the head of its own group.
        new("overview", "Dashboard", "\uE80F", C(0xFFE05CB8), "The game on one page: updates and news, your play, achievements, mods, trailer, details, requirements and reviews"),
        new("auto", "Auto", "\uE9F5", C(0xFF2EC7F0), "Experimental: OptiScaler, ReShade, RenoDX and Luma picked for this game and installed together with one click, with recommended settings"),
        new("quick", "Quick access", "\uECA5", C(0xFF00C2D8), "Your own folders, programs and files for this game"),
        new("notes", "Notes", "\uE70B", C(0xFFB9A3FF), "Free notes for this game"),
        new("ach", "Achievements", HybridLauncher.Helpers.Icons.TrophyGlyph, C(0xFFF2B82E), "Steam achievements (only for games that have them)"),
        new("opti", "OptiScaler", "\uE740", C(0xFF9A7CFF), "Install, update and remove OptiScaler, its settings, ASI plugins and the wiki entry"),
        new("mods", "Mods", "\uEA86", C(0xFFF07F2A), "The mods installed in this game and their conflicts; ReShade, RenoDX, Luma, DLSS 5, DXVK and VKD3D-Proton"),
        new("ultra", "Ultra+", "\uE8B9", C(0xFF4FD6B0), "Ultra+ graphics mods for Unreal Engine games: builds, updates, add-ons and settings"),
        new("pcgw", "PCGamingWiki", "\uE774", C(0xFF3D9BFF), "Fixes, issues and settings from PCGamingWiki"),
        new("links", "Links", "\uE71B", C(0xFF3FC26A), "Every useful page about the game"),
    ];

    /// <summary>The sections stacked inside the tabs that hold several ("opti", "mods"), in page order: they are the sub-tabs.</summary>
    static readonly Dictionary<string, GameTab[]> SectionsOf = new(StringComparer.OrdinalIgnoreCase)
    {
        // The Dashboard's main column (1.4.0-rc.9): the ids are its sections' own (DashboardCards.All).
        ["overview"] =
        [
            new("media", "Trailer", "\uE714", C(0xFFE5484D), "Trailers and screenshots"),
            new("spotlight", "Latest update", "\uE735", C(0xFFF07F2A), "The post Steam features, or the newest major update, and what it changes"),
            new("news", "News", "\uE789", C(0xFF3D9BFF), "The game's posts on Steam, and its version history"),
            new("about", "About", "\uE946", C(0xFFE05CB8), "The store's description of the game"),
            new("wikis", "Wikis", "\uE736", C(0xFF22B8B0), "What the OptiScaler wiki and PCGamingWiki say about the game"),
            new("requirements", "Requirements", "\uE7F4", C(0xFFF07F2A), "Minimum and recommended PC"),
            new("reviews", "Reviews", "\uE90A", C(0xFF3D9BFF), "Steam's ratings and reviews"),
        ],
        ["opti"] =
        [
            new("install", "Install", "\uE896", C(0xFF9A7CFF), "Install, update and remove OptiScaler; its saved versions"),
            new("quickpanel", "Quick Panel", "\uE945", C(0xFFF2B82E), "Frame rate cap, frame generation and ASI plugins, the settings changed most"),
            new("settings", "Settings", "\uE9E9", C(0xFF5FA8FF), "OptiScaler.ini as switches, sliders and choices"),
            new("wiki", "Wiki", "\uE736", C(0xFF22B8B0), "The game's entry on the OptiScaler compatibility list"),
            new("notes", "Release notes", "\uE8F2", C(0xFF3FC2A0), "What each stable and nightly OptiScaler release changed"),
        ],
        ["mods"] =
        [
            // First what is in the folder (1.4.0-rc.18): each mod, its files, what loads them, conflicts; then each mod's own section.
            new("installed", "Installed", "\uE8FD", C(0xFFF07F2A), "Every mod in the game folder, its files and what loads them, and conflicts between them"),
            new("reshade", "ReShade", "\uE790", C(0xFFF07F2A), "ReShade installers, and loading ReShade through OptiScaler"),
            new("renodx", "RenoDX", "\uE706", C(0xFFF2B82E), "Mainly HDR mods for this game (ReShade add-ons)"),
            new("luma", "Luma", "\uE793", C(0xFFFF8A3D), "Luma Framework mods for DirectX 11 games: reworked rendering, such as upscaling, HDR and fixes"),
            new("dlss5", "DLSS 5", "\uE945", C(0xFF76B900), "DLSS 5 neural rendering: the PC's card, the model file, DLSSNR-AMD and F5 Multipass"),
            new("dxvk", "DXVK", "\uE7F4", C(0xFFE84A5F), "DXVK and DXVK-gplasync: Direct3D 8 to 11 through Vulkan"),
            new("vkd3d", "VKD3D-Proton", "\uE7F4", C(0xFFB84AE8), "VKD3D-Proton: Direct3D 12 through Vulkan"),
        ],
        ["ultra"] =
        [
            new("install", "Install & versions", "\uE896", C(0xFF4FD6B0), "Install, update, go back to an older build or remove Ultra+"),
            new("addons", "Add-ons", "\uE71D", C(0xFFE05CB8), "Optional add-ons of this game's Ultra+ mod"),
            new("settings", "Settings", "\uE9E9", C(0xFF5FA8FF), "UltraPlusConfig.ini as switches, sliders and choices, with presets"),
        ],
    };

    public static GameTab[] Sections(string tab) => SectionsOf.TryGetValue(tab, out var list) ? list : [];

    /// <summary>
    /// Where an id lands: the tab it opens and the section to scroll to. Tabs that used to stand alone ("settings", "optiwiki",
    /// "reshade", "renodx", "luma", "dxvk", "dlss5") resolve to the tab that holds them now; "tab/section" names both; every other id is its own tab, with no section.
    /// </summary>
    public static (string Tab, string? Section) Resolve(string id) => id.Contains('/')
        ? (id[..id.IndexOf('/')].ToLowerInvariant(), id[(id.IndexOf('/') + 1)..].ToLowerInvariant())
        : id.ToLowerInvariant() switch
    {
        "settings" => ("opti", "settings"),
        "optiwiki" => ("opti", "wiki"),
        "releasenotes" => ("opti", "notes"),
        "reshade" => ("mods", "reshade"),
        "renodx" => ("mods", "renodx"),
        "luma" => ("mods", "luma"),
        "dxvk" => ("mods", "dxvk"),
        "vkd3d" => ("mods", "vkd3d"),
        "dlss5" => ("mods", "dlss5"),
        "modfiles" or "installedmods" => ("mods", "installed"),
        "ultraplus" => ("ultra", null),
        _ => (id, null),
    };

    /// <summary>
    /// The game's own group, left of the bar's hairline (2.0.0-rc.10): its home (the Dashboard), the one-click setup and the
    /// player's own things. The tabs after the hairline work on the game's mods and read about it.
    /// </summary>
    public static readonly HashSet<string> HomeGroup = new(StringComparer.OrdinalIgnoreCase) { "overview", "auto", "quick", "notes", "ach" };

    public static GameTab? Find(string id) => All.FirstOrDefault(t => t.Id.Equals(id, StringComparison.OrdinalIgnoreCase));

    /// <summary>Every tab in the user's order, with the Home group always kept left of the separator.</summary>
    public static List<GameTab> Ordered()
    {
        var saved = AppState.Settings.TabOrder.Select(Find).Where(t => t is not null).Select(t => t!).ToList();
        for (int i = 0; i < All.Length; i++)
        {
            if (saved.Contains(All[i])) continue;
            // A new tab goes after the tab that comes before it by default.
            int after = i == 0 ? -1 : saved.IndexOf(All[i - 1]);
            saved.Insert(after < 0 ? Math.Min(i, saved.Count) : after + 1, All[i]);
        }
        return saved.Where(t => HomeGroup.Contains(t.Id)).Concat(saved.Where(t => !HomeGroup.Contains(t.Id))).ToList();
    }

    /// <summary>Settings → Appearance: tab icons each in their own colour (the default for new installs; otherwise one quiet colour).</summary>
    public static bool Colored => AppState.Settings.TabIcons == "color";

    /// <summary>Settings → Appearance → Icons: tabs as plain names, without icons.</summary>
    public static bool NoIcons => !IconSpots.Shown(AppState.Settings, IconSpots.Tabs);

    /// <summary>Settings → Appearance → Icons: the sub-tabs (sections of a tab) as plain names.</summary>
    public static bool NoSubIcons => !IconSpots.Shown(AppState.Settings, IconSpots.SubTabs);

    public static bool HiddenEverywhere(string id) => AppState.Settings.HiddenTabs.Contains(id);

    public static bool Hidden(string id, GameSettings? game) => HiddenEverywhere(id) || game?.HiddenTabs.Contains(id) == true;

    public static void SaveOrder(IEnumerable<string> ids)
    {
        AppState.Settings.TabOrder = ids.ToList();
        SettingsStore.Save();
    }
}
