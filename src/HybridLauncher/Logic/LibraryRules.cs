using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Helpers;
using Windows.UI;

namespace HybridLauncher;

/// <summary>
/// The Library's rules that the pages and the side list share: which games you own but have not installed show, in what order,
/// the game played last, the words for play time and "when", the orders on offer, and each collection's colour.
/// </summary>
public static class LibraryRules
{
    /// <summary>
    /// The owned games that are not installed, as the filters ask (the side list uses the same): the search, the launchers
    /// ticked, the order (name, or last played / time played / achievements once their stats are in) and Reverse. Never with
    /// "only games with OptiScaler" (a game not on this PC has none); the tech filter needs tags these games do not have yet,
    /// so they pass it.
    /// </summary>
    public static List<OwnedGame> OwnedShown(string filter, LibraryFilter? settings = null)
    {
        var f = settings ?? AppState.Settings.Library;
        if (!f.ShowNotInstalled || f.OptiOnly || !OwnedLibrary.IsLoaded) return [];
        var hidden = AppState.Settings.HiddenGames;
        var list = OwnedLibrary.NotInstalled()
            .Where(g => !hidden.Contains(g.Id))
            .Where(g => filter.Length == 0 || g.Name.Contains(filter, StringComparison.CurrentCultureIgnoreCase))
            .Where(g => f.Launchers.Count == 0 || f.Launchers.Contains("store:" + g.Store))
            .Where(g => f.Collection is not { } c || GameCollections.Contains(c, g.Id));
        Func<OwnedGame, IComparable> key = f.Sort switch
        {
            "recent" => g => Library.StatsOf(g.Id)?.LastPlayed ?? DateTime.MinValue,
            "playtime" => g => Library.StatsOf(g.Id)?.Minutes ?? 0,
            "achievements" => g => Library.StatsOf(g.Id) is { AchTotal: > 0 } s ? s.AchUnlocked * 1000.0 + (double)s.AchUnlocked / s.AchTotal : -1.0,
            _ => g => g.Name.ToLowerInvariant(),
        };
        bool byName = f.Sort is "name" or "added" or "tech";
        bool descending = !byName;
        if (f.Descending) descending = !descending;
        // NotInstalled is in name order already: sorting a big library again on every redraw cost 100 ms or more (2.1.2).
        if (byName)
        {
            var named = list.ToList();
            if (descending) named.Reverse();
            return named;
        }
        var ordered = descending ? list.OrderByDescending(key) : list.OrderBy(key);
        return ordered.ThenBy(g => g.Name, StringComparer.CurrentCultureIgnoreCase).ToList();
    }

    /// <summary>The game played last (games without a last-played date are left out).</summary>
    public static (Game Game, GameStats Stats)? LastPlayed() => AppState.VisibleGames
        .Select(g => (Game: g, Stats: Library.StatsOf(g.Id)))
        .Where(x => x.Stats?.LastPlayed is not null && !x.Game.NotInstalled)
        .OrderByDescending(x => x.Stats!.LastPlayed)
        .Select(x => ((Game, GameStats)?)(x.Game, x.Stats!))
        .FirstOrDefault();

    public static string Hours(long minutes) => minutes < 60 ? L.N((int)minutes, "{0} minute", "{0} minutes") : L.F("{0:0.#} h played", minutes / 60.0);

    /// <summary>"today", "yesterday", "3 days ago", "on 4 Oct".</summary>
    public static string Ago(DateTime when)
    {
        var days = (DateTime.Now.Date - when.Date).Days;
        return days <= 0 ? L.T("today") : days == 1 ? L.T("yesterday") : days < 14 ? L.F("{0} days ago", days)
            : when.Year == DateTime.Now.Year ? L.F("on {0:d MMM}", when) : L.F("on {0:d MMM yyyy}", when);
    }

    /// <summary>The orders, each with its icon's name in the pages (icons.tsx).</summary>
    public static readonly (string Key, string Name, string Icon)[] SortIcons =
    [
        ("recent", "Last played", "clock"), ("name", "Name", "typography"), ("added", "Date added", "calendar"),
        ("playtime", "Time played", "stopwatch"), ("achievements", "Achievements unlocked", "trophy"), ("tech", "Most tech tags", "cpu"),
    ];

    static readonly Color[] FolderColors =
    [
        Color.FromArgb(0xFF, 0x4F, 0x9D, 0xFF), Color.FromArgb(0xFF, 0x3D, 0xC9, 0x8A), Color.FromArgb(0xFF, 0xF5, 0xB2, 0x3C),
        Color.FromArgb(0xFF, 0xA7, 0x7B, 0xFF), Color.FromArgb(0xFF, 0x2E, 0xC4, 0xD6), Color.FromArgb(0xFF, 0xFF, 0x8A, 0x4C),
    ];

    /// <summary>The collection's own colour (stable: picked from its id).</summary>
    public static Color CollectionColor(string id)
    {
        int h = 0;
        foreach (var ch in id) h = h * 31 + ch;
        return FolderColors[(int)((uint)h % FolderColors.Length)];
    }
}

/// <summary>The achievement pop-up's sound presets (Settings → Achievements → Sound).</summary>
public static class AchievementSounds
{
    /// <summary>The tiers as the pop-up names them, with the share of players each stands for.</summary>
    public static readonly (string Tier, string Name, string Range)[] Tiers =
    [
        ("Bronze", "Bronze", "Common: 30% of players or more, or the rarity is not known."),
        ("Silver", "Silver", "Uncommon: 10% to 30% of players."),
        ("Gold", "Gold", "Rare: under 10% of players."),
        ("Platinum", "Platinum", "The game's own platinum: its achievement for unlocking all the others (most games have one)."),
    ];

    /// <summary>Fills My sounds with <paramref name="preset"/> and switches Sound to My sounds.</summary>
    public static void Apply(PopupSettings o, Dictionary<string, string> preset)
    {
        o.SoundFile = preset.GetValueOrDefault("All");
        o.TierSounds.Clear();
        foreach (var (tier, _, _) in Tiers) if (preset.TryGetValue(tier, out var f)) o.TierSounds[tier] = f;
        o.Sound = "File";
    }

    /// <summary>
    /// A folder's .wav files as a preset, by their names: "platinum", "gold", "silver", "bronze" (or the Italian names) go to
    /// their tier, the first other one ("trophy", "default", "all"…) to every achievement.
    /// </summary>
    public static Dictionary<string, string> FromFolder(string dir)
    {
        var d = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        var files = Directory.EnumerateFiles(dir, "*.wav").OrderBy(f => f, StringComparer.OrdinalIgnoreCase).ToList();
        foreach (var f in files)
        {
            var n = Path.GetFileNameWithoutExtension(f).ToLowerInvariant();
            string? slot = n.Contains("platin") ? "Platinum" : n.Contains("gold") || n.Contains("oro") ? "Gold"
                : n.Contains("silver") || n.Contains("argent") ? "Silver" : n.Contains("bronz") ? "Bronze" : null;
            if (slot is not null) d.TryAdd(slot, f);
        }
        if (files.FirstOrDefault(f => !d.ContainsValue(f)) is { } rest) d["All"] = rest;
        return d;
    }
}

/// <summary>ReShade's key settings in words.</summary>
public static class ReShadeKeys
{
    /// <summary>"36,0,0,0" (key code, Ctrl, Shift, Alt) as "Home"; "0,0,0,0" as "None".</summary>
    public static string KeyName(string value)
    {
        var parts = value.Split(',').Select(p => int.TryParse(p.Trim(), out var v) ? v : 0).ToArray();
        if (parts.Length == 0 || parts[0] == 0) return L.T("None");
        var name = parts[0] switch
        {
            >= 0x30 and <= 0x39 or >= 0x41 and <= 0x5A => ((char)parts[0]).ToString(),
            >= 0x70 and <= 0x87 => $"F{parts[0] - 0x6F}",
            >= 0x60 and <= 0x69 => $"Num {parts[0] - 0x60}",
            0x08 => "Backspace", 0x09 => "Tab", 0x0D => "Enter", 0x13 => "Pause", 0x14 => "Caps Lock", 0x1B => "Esc", 0x20 => "Space",
            0x21 => "Page Up", 0x22 => "Page Down", 0x23 => "End", 0x24 => "Home", 0x25 => "←", 0x26 => "↑", 0x27 => "→", 0x28 => "↓",
            0x2C => "Print Screen", 0x2D => "Insert", 0x2E => "Delete", 0x6A => "Num *", 0x6B => "Num +", 0x6D => "Num -", 0x6E => "Num .",
            0x6F => "Num /", 0x90 => "Num Lock", 0x91 => "Scroll Lock", 0xC0 => "`", 0xBD => "-", 0xBB => "=", 0xDC => "\\",
            _ => $"#{parts[0]}",
        };
        return (parts.Length > 1 && parts[1] != 0 ? "Ctrl+" : "") + (parts.Length > 2 && parts[2] != 0 ? "Shift+" : "") + (parts.Length > 3 && parts[3] != 0 ? "Alt+" : "") + name;
    }
}

/// <summary>The mods' shared state.</summary>
public static class ModState
{
    /// <summary>
    /// "Uninstall all" is running (2.1-rc.6): it asked once for every mod, so each mod's own "Uninstall …?" is answered yes.
    /// Only the removal questions read it; any other question is still asked.
    /// </summary>
    public static bool UninstallingAll { get; set; }
}
