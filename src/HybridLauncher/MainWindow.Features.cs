using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// The feature picker: at the first start, before the welcome tour, a sheet over the window asks which tools to keep
/// (Everything, No achievements, OptiScaler + Mods, Only OptiScaler, Just a launcher, or a mix of the switches below).
/// Each choice has a card with its icons, and a live preview of a game's page shows the tabs and launch bar items that stay.
/// Turning a feature off only hides it (see <see cref="Features"/>); Settings → Features opens the picker again.
/// The sheet is drawn by the page (FeaturePicker.tsx) from <see cref="FeatureFeed"/>; the choice comes back as "features.done".
/// </summary>
public sealed partial class MainWindow
{
    Action? _pickDone;
    bool _picking;

    public bool FeaturePickerOpen => _picking;

    /// <summary>
    /// Opens the picker. <paramref name="firstStart"/>: the welcome tour follows, so there is no Cancel. <paramref name="done"/>
    /// runs once it has closed (applied or cancelled).
    /// </summary>
    public void ShowFeaturePicker(bool firstStart, Action? done = null)
    {
        if (_picking) return;
        _picking = true;
        _pickDone = done;
        var on = AppState.Settings.FeaturesChosen || !firstStart ? Features.Current(AppState.Settings) : [.. Features.Presets[0].On];
        WebHost.Post("features.open", FeatureFeed.Spec(firstStart, on));
        Log.Info($"Feature picker open (first start: {firstStart})");
    }

    /// <summary>The sheet closed: applied (<paramref name="on"/>, the features kept) or cancelled (null).</summary>
    internal void ClosePicker(HashSet<string>? on)
    {
        if (!_picking) return;
        _picking = false;
        if (on is not null)
        {
            Features.Apply(AppState.Settings, on);
            SettingsStore.Save();
            Log.Info($"Features: {(Features.Matching(on)?.Id ?? "custom")} ({string.Join(", ", on.Order())})");
            // The page behind shows the new set of tabs at once.
            if (WebGameId is { } id) ReloadGame(id);
            ShellFeed.Changed();
            SettingsFeed.Changed();
        }
        var done = _pickDone;
        _pickDone = null;
        done?.Invoke();
    }

    /// <summary>Self-test: steps through the picker (0 opens it, 1..n pick each preset, then a mix, then Everything applied).</summary>
    internal void SelfTestFeaturePicker(int step)
    {
        if (step == 0) { ShowFeaturePicker(firstStart: false); return; }
        if (step <= Features.Presets.Length)
        {
            var preset = Features.Presets[step - 1];
            WebHost.Post("features.test", new JsonObject { ["preset"] = preset.Id });
            return;
        }
        Features.Apply(AppState.Settings, Features.Presets[0].On.ToHashSet());
        SettingsStore.Save();
        WebHost.Post("features.close", null);
        _picking = false;
        if (Features.Current(AppState.Settings).Count != Features.All.Length) throw new InvalidOperationException("Everything did not bring every feature back");
    }
}

/// <summary>What the feature picker shows (FeaturePicker.tsx): the starting points, every feature, the preview's parts and the words.</summary>
internal static class FeatureFeed
{
    public static void Register()
    {
        WebBridge.On("features.done", a =>
        {
            HashSet<string>? on = WebBridge.Bool(a, "apply") && a["on"] is JsonArray arr
                ? arr.Select(x => x?.GetValue<string>() ?? "").Where(x => Features.Find(x) is not null).ToHashSet() : null;
            App.Window?.ClosePicker(on);
        });
    }

    static string Css(uint argb) => WebTheme.Css(Palettes.Adapt(Windows.UI.Color.FromArgb((byte)(argb >> 24), (byte)(argb >> 16), (byte)(argb >> 8), (byte)argb)));

    public static JsonObject Spec(bool firstStart, IEnumerable<string> on)
    {
        var features = new JsonArray();
        foreach (var f in Features.All)
            features.Add((JsonNode)new JsonObject
            {
                ["id"] = f.Id,
                ["name"] = L.T(f.Name),
                ["description"] = L.T(f.Description),
                ["glyph"] = f.Glyph,
                ["tint"] = Css(f.Tint),
                ["tabs"] = new JsonArray(f.Tabs.Select(t => (JsonNode)t).ToArray()),
            });
        var presets = new JsonArray();
        foreach (var p in Features.Presets)
        {
            var lead = p.Hero.Select(Features.Find).FirstOrDefault(f => f is not null);
            presets.Add((JsonNode)new JsonObject
            {
                ["id"] = p.Id,
                ["name"] = L.T(p.Name),
                ["description"] = L.T(p.Description),
                ["on"] = new JsonArray(p.On.Select(x => (JsonNode)x).ToArray()),
                ["count"] = L.F("{0} of {1}", p.On.Length, Features.All.Length),
                ["hero"] = new JsonArray(p.Hero.Select(h => (JsonNode)new JsonObject
                {
                    ["glyph"] = Features.Find(h)?.Glyph ?? h,
                    ["tint"] = Features.Find(h) is { } hf ? Css(hf.Tint) : "rgba(232,232,236,1)",
                }).ToArray()),
                ["crossed"] = p.CrossedOut,
                ["leadTint"] = lead is null ? "rgba(138,144,156,1)" : Css(lead.Tint),
            });
        }
        // The preview's tabs: the game page's, each with the feature it belongs to (none: always there).
        var tabs = new JsonArray();
        foreach (var t in GameTabs.Ordered())
        {
            var owner = Features.All.FirstOrDefault(f => f.Tabs.Contains(t.Id));
            if (owner is null && AppState.Settings.HiddenTabs.Contains(t.Id)) continue;
            tabs.Add((JsonNode)new JsonObject { ["id"] = t.Id, ["name"] = t.Name, ["glyph"] = t.Glyph, ["tint"] = WebTheme.Css(t.Tint), ["feature"] = owner?.Id });
        }
        var chips = new JsonArray(
            (JsonNode)Chip(null, "", L.T("Play time"), L.T("2 h 14 min"), "rgba(200,200,208,1)"),
            (JsonNode)Chip(Features.Hdr, "", L.T("HDR"), L.T("Smart"), Css(Features.Find(Features.Hdr)!.Tint)),
            (JsonNode)Chip(Features.Cloud, "", L.T("Cloud"), L.T("Synced"), Css(Features.Find(Features.Cloud)!.Tint)),
            (JsonNode)Chip(Features.Achievements, Icons.TrophyGlyph, L.T("Achievements"), L.T("12 / 40"), WebTheme.Css(Icons.Gold)));
        return new JsonObject
        {
            ["firstStart"] = firstStart,
            ["on"] = new JsonArray(on.Select(x => (JsonNode)x).ToArray()),
            ["features"] = features,
            ["presets"] = presets,
            ["tabs"] = tabs,
            ["chips"] = chips,
            ["words"] = new JsonObject
            {
                ["eyebrow"] = firstStart ? L.T("WELCOME · STEP 1 OF 2") : L.T("FEATURES"),
                ["title"] = L.T("Choose what you need"),
                ["lead"] = L.T("Pick a starting point. What you leave out is only hidden: no tabs, buttons or pop-ups for it. Nothing is installed or removed, and Settings → Features brings it back any time."),
                ["starting"] = L.T("Starting point"),
                ["each"] = L.T("Each feature"),
                ["preview"] = L.T("Preview"),
                ["previewNote"] = L.T("A game's page with this choice: the launch bar and the tabs that stay."),
                ["game"] = L.T("Your game"),
                ["play"] = L.T("Play").ToUpper(System.Globalization.CultureInfo.CurrentCulture),
                ["note"] = L.T("Change it any time in Settings → Features."),
                ["cancel"] = L.T("Cancel"),
                ["go"] = firstStart ? L.T("Continue to the tour") : L.T("Apply"),
                ["mix"] = L.T("Your own mix"),
                ["matchFormat"] = L.F("{0} · {1} of {2} features", "{name}", "{count}", Features.All.Length),
            },
        };
    }

    static JsonObject Chip(string? feature, string glyph, string label, string value, string tint) =>
        new() { ["feature"] = feature, ["glyph"] = glyph, ["label"] = label, ["value"] = value, ["tint"] = tint };
}
