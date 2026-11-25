using Windows.UI;

namespace HybridLauncher.Helpers;

/// <summary>
/// The theme's colours by WinUI's names (3.0: computed by <see cref="Palettes.Apply"/>, no XAML resources). Code that needs a
/// theme colour reads it here; the web pages get them as CSS through Web.WebTheme.
/// </summary>
public sealed class ThemeRes
{
    public static readonly ThemeRes Current = new();

    Dictionary<string, Color?> _colors = new(StringComparer.Ordinal);

    /// <summary>Raised after the theme, palette or Material colours were applied.</summary>
    public static event Action? Applied;

    public static void RaiseApplied() => Applied?.Invoke();

    internal static void Set(Dictionary<string, Color?> colors)
    {
        Current._colors = colors;
        RaiseApplied();
    }

    /// <summary>The colour of a theme key, or null when the theme has none for it.</summary>
    public Color? Color(string key) => _colors.TryGetValue(key, out var c) ? c : null;
}

/// <summary>The state tones (works, partly, does not, unknown) as the game pages colour them, softened by the palette.</summary>
public static class Tones
{
    public enum Tone { Good, Partial, Bad, Unknown, Accent }

    public static Color ToneColor(Tone tone) => tone switch
    {
        Tone.Good => Palettes.Adapt(Color.FromArgb(0xFF, 0x2E, 0xA0, 0x43)),
        Tone.Partial => Palettes.Adapt(Color.FromArgb(0xFF, 0xD2, 0x99, 0x22)),
        Tone.Bad => Palettes.Adapt(Color.FromArgb(0xFF, 0xD1, 0x3B, 0x3B)),
        Tone.Accent => ThemeRes.Current.Color("AccentFillColorDefaultBrush") ?? Color.FromArgb(0xFF, 0x9A, 0x5C, 0xFF),
        _ => Palettes.Adapt(Color.FromArgb(0xFF, 0x8B, 0x94, 0x9E)),
    };
}
