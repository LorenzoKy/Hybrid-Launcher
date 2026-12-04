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
        byte b = Byte(recipe.Top.B * a);
        byte g = Byte(recipe.Top.G * a);
        byte r = Byte(recipe.Top.R * a);
        byte alpha = recipe.Alpha;
        for (int i = 0; i < pixels.Length; i += 4)
        {
            pixels[i] = b;
            pixels[i + 1] = g;
            pixels[i + 2] = r;
            pixels[i + 3] = alpha;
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
        Color Blend(Color c, double alpha) => Color.FromArgb(255,
            (byte)Math.Round(c.R * alpha + baseColor.R * (1 - alpha)),
            (byte)Math.Round(c.G * alpha + baseColor.G * (1 - alpha)),
            (byte)Math.Round(c.B * alpha + baseColor.B * (1 - alpha)));

        double a = recipe.Alpha / 255.0;
        var top = Blend(recipe.Top, a);
        var bot = Blend(recipe.Bottom, a);

        // Infuse the base gradient subtly with the palette tint (except Total Dark's pure OLED black) so the backdrop feels cohesive rather than black + corner spotlights.
        bool pureBlack = recipe.Top.R == 0 && recipe.Top.G == 0 && recipe.Top.B == 0 && recipe.Bottom.R == 0 && recipe.Bottom.G == 0 && recipe.Bottom.B == 0;
        if (!pureBlack && (recipe.Glow ?? recipe.Glow2) is { } wash)
        {
            top = Mix(top, wash, 0.09);
            bot = Mix(bot, recipe.Glow2 ?? wash, 0.06);
        }

        string Rgba(Color c, double alpha) =>
            $"rgba({c.R},{c.G},{c.B},{alpha.ToString("0.###", System.Globalization.CultureInfo.InvariantCulture)})";

        var layers = new List<string>();
        if (recipe.Glow is { } g1)
        {
            // Wide top-right ambient tint fading evenly across the window so the tone feels homogeneous.
            double s1 = recipe.Alpha == 0xFF ? 0.19 : 0.15;
            layers.Add($"radial-gradient(ellipse 96% 84% at 80% 10%, {Rgba(g1, s1 * Falloff(0))} 0%, {Rgba(g1, s1 * Falloff(0.45))} 38%, {Rgba(g1, s1 * Falloff(0.78))} 72%, transparent 100%)");
        }
        if (recipe.Glow2 is { } g2)
        {
            // Wide bottom-left ambient accent glow balancing the backdrop.
            double s2 = recipe.Alpha == 0xFF ? 0.14 : 0.11;
            layers.Add($"radial-gradient(ellipse 90% 78% at 18% 86%, {Rgba(g2, s2 * Falloff(0))} 0%, {Rgba(g2, s2 * Falloff(0.5))} 42%, {Rgba(g2, s2 * Falloff(0.8))} 76%, transparent 100%)");
        }
        layers.Add($"linear-gradient(180deg, rgb({top.R},{top.G},{top.B}) 0%, rgb({bot.R},{bot.G},{bot.B}) 100%)");
        return string.Join(", ", layers);
    }

    /// <summary>The glows' fade from the centre (0) to the edge (1): smoother than (1-d²)², with no shoulder at the rim.</summary>
    static double Falloff(double d) { if (d >= 1) return 0; double f = 1 - d * d; return f * f * (1 - 0.35 * d * d); }
}
