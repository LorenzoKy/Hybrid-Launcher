using Windows.UI;

namespace HybridLauncher.Helpers;

/// <summary>
/// The window's background in the dark theme (1.4.0-rc.5), painted pixel by pixel instead of one linear gradient: a deep base
/// that darkens downwards, two soft glows of the palette (its tint from the top-right, its accent low on the left), a quiet
/// vignette at the edges, and a fine dither so the long, dark gradients show no bands (a plain gradient brush steps visibly
/// on 8-bit displays, the "artefacts" of the earlier look). Scene themes paint opaque over their own colours; the others keep
/// a trace of Mica (and so of the wallpaper) through a high but not full alpha. Painted off the UI thread at the window's
/// pixel size (capped), again only when the size or the palette changes.
/// </summary>
public static class BackdropPainter
{
    /// <summary>What to paint: the base top and bottom colours, the two glows, and how opaque it is.</summary>
    public sealed record Recipe(Color Top, Color Bottom, Color? Glow, Color? Glow2, byte Alpha);

    public static Recipe For(Palette palette)
    {
        if (palette.Backdrop is { } scene)
            return new Recipe(scene.Top, scene.Bottom, palette.Tint ?? palette.Accent, palette.Accent ?? palette.Tint, 0xFF);
        // 2.0.0-rc.4: halfway back to 1.3's lighter Mica for readability (was 0x13 → 0x08 at 0xD4): a lighter base and more
        // of Mica through it, still darker than 1.3.
        var top = Color.FromArgb(0xFF, 0x19, 0x19, 0x1E);
        var bottom = Color.FromArgb(0xFF, 0x0E, 0x0E, 0x11);
        if (palette.Key == "Windows" && palette.Tint is { } tint)
        {
            // The Windows theme (the default): the base takes a breath of the accent's hue and covers a little more of Mica,
            // so a bright wallpaper never washes the window out while its tone still shows through.
            top = Mix(top, tint, 0.07);
            bottom = Mix(bottom, tint, 0.04);
            return new Recipe(top, bottom, tint, palette.Accent, 0xB4);
        }
        return new Recipe(top, bottom, palette.Tint ?? palette.Accent, palette.Accent ?? palette.Tint, 0xA0);
    }

    /// <summary>Paints <paramref name="recipe"/> into a BGRA buffer (premultiplied) of the given size. Pure: runs on any thread.</summary>
    public static byte[] Paint(Recipe recipe, int width, int height)
    {
        var pixels = new byte[width * height * 4];
        double a = recipe.Alpha / 255.0;
        // The glows: the tint from just past the top-right corner, wide; the accent low on the left, smaller and fainter.
        var g1 = recipe.Glow ?? recipe.Top;
        var g2 = recipe.Glow2 ?? g1;
        double s1 = recipe.Glow is null ? 0 : 0.20, s2 = recipe.Glow2 is null ? 0 : 0.09;
        double aspect = (double)width / Math.Max(1, height);
        double invR1Sq = 1.0 / ((0.95 * aspect) * (0.95 * aspect));
        double invR2Sq = 1.0 / ((0.7 * aspect) * (0.7 * aspect));
        uint seed = 0x9E3779B9;
        for (int y = 0; y < height; y++)
        {
            double v = (double)y / Math.Max(1, height - 1);
            // The base: top colour to bottom colour, eased so the darkening happens mostly in the lower half.
            double t = v * v * (3 - 2 * v);
            double br = recipe.Top.R + (recipe.Bottom.R - recipe.Top.R) * t;
            double bg = recipe.Top.G + (recipe.Bottom.G - recipe.Top.G) * t;
            double bb = recipe.Top.B + (recipe.Bottom.B - recipe.Top.B) * t;
            int row = y * width * 4;
            for (int x = 0; x < width; x++)
            {
                double u = (double)x / Math.Max(1, width - 1);
                // Glow 1 centred past the top-right corner; glow 2 low on the left. Smooth falloff (no hard edge).
                double ax = (u - 1.05) * aspect, ay = v + 0.15, bx = (u + 0.05) * aspect, by = v - 1.05;
                double k1 = s1 * FalloffSq((ax * ax + ay * ay) * invR1Sq), k2 = s2 * FalloffSq((bx * bx + by * by) * invR2Sq);
                // A quiet vignette: the corners a little deeper.
                double vx = (u - 0.5) * 2, vy = (v - 0.45) * 2;
                double vig = 1 - 0.18 * Math.Clamp((vx * vx + vy * vy) / 2, 0, 1);
                double r = (br + (g1.R - br) * k1 + (g2.R - br) * k2) * vig;
                double g = (bg + (g1.G - bg) * k1 + (g2.G - bg) * k2) * vig;
                double b = (bb + (g1.B - bb) * k1 + (g2.B - bb) * k2) * vig;
                // Triangular dither of about one step: the gradient never shows bands.
                seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
                double n1 = (seed & 0xFFFF) / 65535.0;
                seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
                double n2 = (seed & 0xFFFF) / 65535.0;
                double dither = n1 - n2;
                int i = row + x * 4;
                pixels[i] = Byte(b * a + dither);
                pixels[i + 1] = Byte(g * a + dither);
                pixels[i + 2] = Byte(r * a + dither);
                pixels[i + 3] = recipe.Alpha;
            }
        }
        return pixels;
    }

    static Color Mix(Color a, Color b, double t) => Color.FromArgb(255,
        (byte)(a.R + (b.R - a.R) * t), (byte)(a.G + (b.G - a.G) * t), (byte)(a.B + (b.B - a.B) * t));

    static double FalloffSq(double d2) { if (d2 >= 1) return 0; double f = 1 - d2; return f * f; }

    static byte Byte(double v) => (byte)Math.Clamp(Math.Round(v), 0, 255);

    /// <summary>The background as a PNG (the web pages draw it under themselves, see Web/WebFiles "backdrop"). Any thread.</summary>
    public static async Task<byte[]> PngAsync(Recipe recipe, int width, int height)
    {
        var pixels = Paint(recipe, width, height);
        using var stream = new Windows.Storage.Streams.InMemoryRandomAccessStream();
        var encoder = await Windows.Graphics.Imaging.BitmapEncoder.CreateAsync(Windows.Graphics.Imaging.BitmapEncoder.PngEncoderId, stream);
        encoder.SetPixelData(Windows.Graphics.Imaging.BitmapPixelFormat.Bgra8, Windows.Graphics.Imaging.BitmapAlphaMode.Premultiplied,
            (uint)width, (uint)height, 96, 96, pixels);
        await encoder.FlushAsync();
        var bytes = new byte[stream.Size];
        stream.Seek(0);
        using var reader = new Windows.Storage.Streams.DataReader(stream);
        await reader.LoadAsync((uint)stream.Size);
        reader.ReadBytes(bytes);
        return bytes;
    }

    /// <summary>
    /// The same background as CSS gradients for the web pages: the browser draws (and dithers) them at the window's full
    /// resolution on the GPU, where the painted PNG stretched from half size showed blotchy noise and blurry banding. Each
    /// layer is blended over the page's base (<paramref name="baseColor"/>) at the recipe's alpha, as the PNG was; the
    /// glows fade in many stops along the painter's falloff, interpolated in Oklab so the hue shifts evenly into the base.
    /// </summary>
    public static string Css(Recipe recipe, Color baseColor)
    {
        double a = recipe.Alpha / 255.0;
        Color Over(Color c) => Color.FromArgb(255, (byte)Math.Round(c.R * a + baseColor.R * (1 - a)),
            (byte)Math.Round(c.G * a + baseColor.G * (1 - a)), (byte)Math.Round(c.B * a + baseColor.B * (1 - a)));
        static string Rgba(Color c, double alpha) =>
            $"rgba({c.R},{c.G},{c.B},{Math.Round(alpha, 4).ToString(System.Globalization.CultureInfo.InvariantCulture)})";
        static string Pct(double v) => Math.Round(v * 100, 2).ToString(System.Globalization.CultureInfo.InvariantCulture) + "%";
        string Glow(Color g, double strength, string size, string at)
        {
            var stops = new List<string>();
            for (int i = 0; i <= 12; i++)
            {
                double d = i / 12.0;
                stops.Add($"{Rgba(g, strength * a * Falloff(d))} {Pct(d)}");
            }
            return $"radial-gradient(in oklab circle {size} at {at}, {string.Join(", ", stops)})";
        }
        var layers = new List<string>
        {
            // The vignette: the corners about 18% deeper.
            "radial-gradient(in oklab farthest-corner at 50% 45%, rgba(0,0,0,0) 0%, rgba(0,0,0,0.012) 25%, rgba(0,0,0,0.045) 50%, rgba(0,0,0,0.1) 75%, rgba(0,0,0,0.17) 100%)",
        };
        if (recipe.Glow is { } g1) layers.Add(Glow(g1, 0.20, "95vw", "105% -15%"));
        if (recipe.Glow2 is { } g2) layers.Add(Glow(g2, 0.09, "70vw", "-5% 105%"));
        var top = Over(recipe.Top); var bottom = Over(recipe.Bottom);
        var baseStops = new List<string>();
        for (int i = 0; i <= 8; i++)
        {
            double v = i / 8.0, t = v * v * (3 - 2 * v);
            baseStops.Add($"{Rgba(Mix(top, bottom, t), 1)} {Pct(v)}");
        }
        layers.Add($"linear-gradient(in oklab 180deg, {string.Join(", ", baseStops)})");
        return string.Join(", ", layers);
    }

    /// <summary>The glows' fade from the centre (0) to the edge (1): smoother than (1-d²)², with no shoulder at the rim.</summary>
    static double Falloff(double d) { if (d >= 1) return 0; double f = 1 - d * d; return f * f * (1 - 0.35 * d * d); }
}
