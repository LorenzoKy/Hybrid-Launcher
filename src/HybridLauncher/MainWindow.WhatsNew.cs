using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// "Welcome to the new version": once after an update, the first time the window is on screen, the version's highlights, a
/// link to everything that changed, and the support card of the welcome tour. A first start gets the tour instead.
/// </summary>
public sealed partial class MainWindow
{
    /// <summary>The highlights of each version (English, translated through <see cref="L"/>), each with its icon.</summary>
    static readonly Dictionary<string, (string Glyph, string Text)[]> Highlights = new()
    {
        ["3.0.0"] =
        [
            ("", "Rebuilt desktop interface and new Big Picture mode with full controller navigation and synthesized menu sounds."),
            ("", "Mods Hub across your whole library, Steam Reviews and Metacritic scores, Will it run? checks, and Steam Deck compatibility."),
            ("", "Seamless trailer and screenshot viewer, animated WebM covers and hero banners, and live Steam download progress."),
            ("", "Lower memory use, faster page switches, unified drop-down menus, and a dedicated V3 beta update channel."),
        ],
        ["2.0.0"] =
        [
            ("", "A game's page opens on its Dashboard: trailer, the newest update and its patch notes read in the app, your play time, achievements and mods."),
            ("", "The Mods tab lists every mod in the game folder, what loads it and whether it works, with a fix for each conflict."),
            ("", "DLSS 5 (early, experimental): DLSSNR-AMD on Radeon RX 9000 and RX 7000, janblade's F5 Multipass on NVIDIA, set up step by step."),
            ("", "DXVK, DXVK-gplasync and VKD3D-Proton in a click, and OptiScaler's file name changed without reinstalling."),
            ("", "Ubisoft Connect, EA app and Rockstar games are found; the Library has a Last played section and Play on every cover."),
            ("", "Xbox achievements, an unlock history with a screenshot of each unlock, and smooth mouse-wheel scrolling everywhere."),
        ],
        ["1.3.1"] =
        [
            ("", "Achievement pop-ups that look like a console's or a store's, with the game's own platinum and your own sounds."),
            ("", "A Controller tab: give any action to any button, and a Home button that also opens the trophy you just earned."),
            ("", "Search every setting from the box beside the Settings title."),
            ("", "Your play time is kept when you reinstall or move a game."),
            ("", "Epic games that 1.3.0 missed are found again, and Settings fits a 1080p window."),
        ],
    };

    /// <summary>
    /// Hotfixes: the version number (what the updater compares) → the version it fixes, and its own fixes. From that version
    /// only the fixes show; from an older one the fixed version's highlights come first.
    /// </summary>
    static readonly Dictionary<string, (string Of, (string Glyph, string Text)[] Fixes)> Hotfixes = new()
    {
        ["1.3.2"] = ("1.3.1",
        [
            ("", "Settings → Sounds: the Every achievement sound plays its own file again, not gold's."),
            ("", "Settings → About, the README and the site credit every project Hybrid Launcher works with."),
        ]),
    };

    bool _whatsNewQueued;
    Web.WebModal? _whatsNew;

    /// <summary>After an update (the last version seen differs), once the window is visible and settled: the new version's welcome.</summary>
    void MaybeShowWhatsNew()
    {
        var s = AppState.Settings;
        string current = AppUpdates.DisplayVersion;
        if (!s.TourSeen || s.LastVersionSeen == current || _whatsNewQueued || _hidden) return;
        if (Environment.GetCommandLineArgs().Contains("--selftest", StringComparer.OrdinalIgnoreCase)) return;
        _whatsNewQueued = true;
        Later.Run(DispatcherQueue, TimeSpan.FromSeconds(1.5), () =>
        {
            _whatsNewQueued = false;
            if (_closed || _hidden || AppState.Settings.LastVersionSeen == current) return;
            _ = ShowWhatsNewAsync();
        });
    }

    /// <summary>Shows the window for this version (also the self-test's and Settings' way in); seen once it closes.</summary>
    internal async Task ShowWhatsNewAsync()
    {
        if (_whatsNew is not null || !await WebDialogs.ReadyAsync()) return;
        string version = AppUpdates.DisplayVersion;
        await ShowWhatsNewWebAsync(version);
    }

    /// <summary>The same window on the web pages (Modal.tsx).</summary>
    async Task ShowWhatsNewWebAsync(string version)
    {
        var shown = new List<(string Glyph, string Text)>();
        var core = AppUpdates.Current.ToString(3);
        if (Hotfixes.TryGetValue(version, out var hotfix) || Hotfixes.TryGetValue(core, out hotfix))
        {
            if (AppState.Settings.LastVersionSeen != hotfix.Of && Highlights.TryGetValue(hotfix.Of, out var main)) shown.AddRange(main);
            shown.AddRange(hotfix.Fixes);
        }
        else if (Highlights.TryGetValue(version, out var own) || Highlights.TryGetValue(core, out own)) shown.AddRange(own);
        var items = new System.Text.Json.Nodes.JsonArray();
        foreach (var (glyph, text) in shown)
            items.Add((System.Text.Json.Nodes.JsonNode)new System.Text.Json.Nodes.JsonObject { ["glyph"] = glyph, ["text"] = L.T(text) });
        Log.Info($"Welcome to {version} shown");
        AppState.Settings.LastVersionSeen = version;
        SettingsStore.Save();
        var modal = WebDialogs.Open(new System.Text.Json.Nodes.JsonObject
        {
            ["title"] = L.F("Welcome to {0} {1}", AppInfo.Name, AppUpdates.FriendlyVersion),
            ["body"] = new System.Text.Json.Nodes.JsonArray((System.Text.Json.Nodes.JsonNode)L.T("Here is what's new in this version.")),
            ["items"] = items,
            ["link"] = new System.Text.Json.Nodes.JsonObject { ["label"] = L.T("See everything that changed"), ["url"] = $"https://github.com/{AppInfo.Repository}/releases/tag/v{version}" },
            ["support"] = TourFeed.Support(),
            ["buttons"] = new System.Text.Json.Nodes.JsonArray((System.Text.Json.Nodes.JsonNode)WebDialogs.Button("close", L.T("Let's go"), "accent")),
            ["default"] = "close",
        });
        _whatsNew = modal;
        try { await modal.NextAsync(); }
        finally { _whatsNew = null; }
    }

    /// <summary>Self-test: the window is open (shown by <see cref="ShowWhatsNewAsync"/>), then closed.</summary>
    internal bool SelfTestWhatsNew(bool close)
    {
        if (_whatsNew is null) return false;
        if (close) { _whatsNew.Close(); _whatsNew.Answer(new System.Text.Json.Nodes.JsonObject { ["button"] = "close" }); }
        return true;
    }
}
