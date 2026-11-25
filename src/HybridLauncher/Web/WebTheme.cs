using System.Text.Json.Nodes;
using HybridLauncher.Helpers;
using Windows.UI;

namespace HybridLauncher.Web;

/// <summary>
/// The app's look as CSS colours for the web pages: the theme's colours (ThemeRes, after the palette and Material colours),
/// the state tones (Tones.ToneColor) and the Play colour. Sent with the page's hello and again whenever
/// the theme is applied (ThemeRes.Applied), so a new palette paints the web pages at once, as it does the others.
/// </summary>
internal static class WebTheme
{
    static readonly (string Css, string Key)[] Brushes =
    [
        ("text", "TextFillColorPrimaryBrush"),
        ("text2", "TextFillColorSecondaryBrush"),
        ("text3", "TextFillColorTertiaryBrush"),
        ("card", "CardBackgroundFillColorDefaultBrush"),
        ("cardStroke", "CardStrokeColorDefaultBrush"),
        ("control", "ControlFillColorDefaultBrush"),
        ("control2", "ControlFillColorSecondaryBrush"),
        ("controlStroke", "ControlStrokeColorDefaultBrush"),
        ("subtle2", "SubtleFillColorSecondaryBrush"),
        ("subtle3", "SubtleFillColorTertiaryBrush"),
        ("layer", "LayerOnAcrylicFillColorDefaultBrush"),
        ("divider", "DividerStrokeColorDefaultBrush"),
        ("accent", "AccentFillColorDefaultBrush"),
        ("accentText", "AccentTextFillColorPrimaryBrush"),
        ("onAccent", "TextOnAccentFillColorPrimaryBrush"),
        ("success", "SystemFillColorSuccessBrush"),
        ("solidBase", "SolidBackgroundFillColorBaseBrush"),
        ("flyout", "AcrylicInAppFillColorDefaultBrush"),
    ];

    public static JsonObject Tokens()
    {
        // Hybrid Launcher is dark only (0.20).
        const bool dark = true;
        var o = new JsonObject { ["dark"] = dark };
        foreach (var (css, key) in Brushes)
            o[css] = Resource(key);
        // Calibrate WebUI text contrast and divider softness: calmer primary text, clearer step down for descriptions & hints.
        var customText = Palettes.Current?.Text;
        o["text"] = customText is { } ct1 ? Css(Color.FromArgb(0xF0, ct1.R, ct1.G, ct1.B)) : "rgba(255,255,255,0.94)";
        o["text2"] = customText is { } ct2 ? Css(Color.FromArgb(0xB8, ct2.R, ct2.G, ct2.B)) : "rgba(255,255,255,0.72)";
        o["text3"] = customText is { } ct3 ? Css(Color.FromArgb(0x88, ct3.R, ct3.G, ct3.B)) : "rgba(255,255,255,0.52)";
        o["divider"] = "rgba(255,255,255,0.068)";
        o["good"] = Css(Tones.ToneColor(Tones.Tone.Good));
        o["partial"] = Css(Tones.ToneColor(Tones.Tone.Partial));
        o["bad"] = Css(Tones.ToneColor(Tones.Tone.Bad));
        o["unknown"] = Css(Tones.ToneColor(Tones.Tone.Unknown));
        var playColor = Palettes.AccentColor();
        var accentFill = ThemeRes.Current.Color("AccentFillColorDefaultBrush") ?? playColor;
        o["onAccent"] = Css(Contrast.On(accentFill));
        o["play"] = Css(playColor);
        // Stop mirrors Play: the Play colour inverted, and the text that reads on each.
        var stopColor = Color.FromArgb(0xFF, (byte)(255 - playColor.R), (byte)(255 - playColor.G), (byte)(255 - playColor.B));
        o["stop"] = Css(stopColor);
        o["onStop"] = Css(Contrast.On(stopColor));
        o["onPlay"] = Css(Contrast.On(playColor));
        o["palette"] = Palettes.Current?.Accent is { } a ? Css(a) : null;
        o["paletteRgb"] = Palettes.Current?.Accent is { } ar ? $"{ar.R},{ar.G},{ar.B}" : null;
        o["navBg"] = dark ? "rgba(58,58,58,0.122)" : "rgba(255,255,255,0.349)";
        o["navBorder"] = dark ? "rgba(255,255,255,0.102)" : "rgba(0,0,0,0.059)";
        o["hideScrollBars"] = AppState.Settings.HideScrollBars;
        bool shading = AppState.Settings.Shading;
        o["shading"] = shading;
        if (shading)
        {
            var tone = Palettes.Current?.Accent ?? Palettes.Current?.Tint;
            if (AppState.Settings.Material && tone is { } ct)
            {
                var wash = Color.FromArgb(255, (byte)(255 + (ct.R - 255) * 0.55), (byte)(255 + (ct.G - 255) * 0.55), (byte)(255 + (ct.B - 255) * 0.55));
                o["cardGrad"] = $"linear-gradient(180deg, {Css(Color.FromArgb(0x24, wash.R, wash.G, wash.B))}, {Css(Color.FromArgb(0x09, wash.R, wash.G, wash.B))})";
                o["layerGrad"] = $"linear-gradient(180deg, {Css(Color.FromArgb(0x2A, wash.R, wash.G, wash.B))}, {Css(Color.FromArgb(0x10, wash.R, wash.G, wash.B))})";
            }
            else
            {
                o["cardGrad"] = "linear-gradient(180deg, rgba(255,255,255,0.09), rgba(255,255,255,0.027))";
                o["layerGrad"] = "linear-gradient(180deg, rgba(255,255,255,0.115), rgba(255,255,255,0.045))";
            }
        }
        else
        {
            o["cardGrad"] = o["card"]?.ToString();
            o["layerGrad"] = o["layer"]?.ToString();
        }
        // The window's background (the XAML pages sit on TintLayer): dark = the painted backdrop, served by WebFiles as
        // https://hl.files/backdrop/{key} (the key changes with the look, so the browser's cache never shows an old one);
        // light = the palette's faint tint as a CSS gradient over the light Mica colour.
        var palette = Palettes.Get(AppState.Settings.Palette);
        if (dark)
        {
            // As CSS gradients (BackdropPainter.Css): drawn by the browser at full resolution, no stretched noise.
            o["backdrop"] = null;
            o["backdropBase"] = "rgb(14,14,17)";
            o["backdropTint"] = BackdropPainter.Css(BackdropPainter.For(palette), Windows.UI.Color.FromArgb(255, 14, 14, 17));
        }
        else
        {
            o["backdrop"] = null;
            o["backdropBase"] = "rgb(243,243,243)";
            o["backdropTint"] = palette.Tint is { } tint
                ? $"linear-gradient(135deg, {Css(Windows.UI.Color.FromArgb(0x14, tint.R, tint.G, tint.B))}, transparent 55%, {Css(Windows.UI.Color.FromArgb(0x0D, (palette.Accent ?? tint).R, (palette.Accent ?? tint).G, (palette.Accent ?? tint).B))})"
                : null;
        }
        // The app's fixed tints (section icons) and their faint washes, as the palette left them (Palettes.ApplyResources).
        foreach (var tint in Tints)
        {
            o["tint" + tint] = Resource($"Tint{tint}Brush");
            o["tint" + tint + "Wash"] = Resource($"Tint{tint}WashBrush");
        }
        return o;
    }

    static readonly string[] Tints = ["Gold", "Amber", "Orange", "Violet", "Slate", "Blue", "Cyan", "Pink", "Green"];

    static string? Resource(string key) => ThemeRes.Current.Color(key) is { } c ? Css(c) : null;

    /// <summary>The theme was applied: the pages take the new colours at once.</summary>
    public static void Changed() => WebHost.Post("theme", Tokens());


    public static string Css(Color c) => $"rgba({c.R},{c.G},{c.B},{Math.Round(c.A / 255.0, 3).ToString(System.Globalization.CultureInfo.InvariantCulture)})";
}
