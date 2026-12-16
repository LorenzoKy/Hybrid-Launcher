using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using HybridLauncher.Core;
using HybridLauncher.Core.Ini;

namespace HybridLauncher.Helpers;

/// <summary>
/// What the OptiScaler.ini editor knows about the file, without any UI: the topics and groups of the views, the plain names and
/// descriptions of the settings people change most, the names of values, slider ranges, the Quick Panel's slots, and how a
/// setting's control is chosen (ranges and numbered choices read from the file's comments). Moved out of GamePage.Ini so the
/// web pages (Web/OptiFeed.Ini) use it without WinUI.
/// </summary>
internal static class OptiIni
{
    /// <summary>The essentials, by topic: a topic shows the keys this OptiScaler version has, and is left out when it has none.</summary>
    public static readonly (string Title, string Glyph, string Hint, string Tint, string[] Keys)[] EssentialGroups =
    [
        ("Upscaling", "E740", "Which upscaler OptiScaler uses for each graphics API, and output scaling (render above the screen's resolution).", "Green",
            ["Upscalers/Dx12Upscaler", "Upscalers/Dx11Upscaler", "Upscalers/VulkanUpscaler", "FSR/Fsr4Update", "OutputScaling/Enabled", "OutputScaling/Multiplier", "UpscaleRatio/UpscaleRatioOverrideEnabled", "UpscaleRatio/UpscaleRatioOverrideValue"]),
        ("Frame generation", "E8B2", "Turn frame generation on, where its input comes from (the game's own FG, the upscaler...) and what makes the frames.", "Pink",
            ["FrameGen/Enabled", "FrameGen/FGInput", "FrameGen/FGOutput", "FrameGen/DrawUIOverFG", "Framerate/FramerateLimit"]),
        ("Sharpening", "E7B3", "OptiScaler's own sharpening, on top of (or instead of) the game's.", "Blue",
            ["Sharpness/OverrideSharpness", "Sharpness/Sharpness", "CAS/Enabled", "CAS/MotionSharpnessEnabled"]),
        ("GPU spoofing", "E950", "Make the game see an Nvidia card, so it offers DLSS / DLSS-FG inputs on AMD and Intel.", "Orange",
            ["Spoofing/Dxgi", "Spoofing/Vulkan", "Spoofing/StreamlineSpoofing", "Spoofing/SpoofedGPUName"]),
        ("Overlay menu", "E8A1", "OptiScaler's in-game menu and FPS counter.", "Cyan",
            ["Menu/OverlayMenu", "Menu/ShortcutKey", "Menu/FpsShortcutKey", "Menu/FpsCycleShortcutKey", "Menu/FGShortcutKey", "Menu/Scale", "Menu/ShowFps"]),
        ("Plugins and logs", "E74C", "ASI plugins, ReShade, Special K, and OptiScaler's log file.", "Slate",
            ["Plugins/LoadAsiPlugins", "Plugins/LoadReshade", "Plugins/LoadSpecialK", "Log/LogLevel", "Log/LogToFile"]),
    ];

    /// <summary>
    /// Settings OptiScaler only reads at game start: not in its in-game menu, or marked there as needing a restart
    /// (from OptiScaler's menu_common.cpp / Config.cpp). Grouped for the "Before launch" topic.
    /// </summary>
    public static readonly (string Title, string[] Keys)[] RestartGroups =
    [
        ("Frame generation", ["FrameGen/FGInput", "FrameGen/FGOutput", "XeFG/ForceBorderless", "XeFG/DepthInverted", "XeFG/HighResMV", "XeFG/JitteredMV", "OptiFG/DisableHUDFix", "V-Sync/OverrideVsync"]),
        ("GPU spoofing and Nvidia", ["Spoofing/Dxgi", "Spoofing/Vulkan", "Spoofing/StreamlineSpoofing", "Spoofing/SpoofedGPUName", "DLSS/UseGenericAppIdWithDlss", "fakenvapi/UseFakenvapi", "fakenvapi/LowLatencyOutput"]),
        ("Upscaler inputs", ["Inputs/EnableDlssInputs", "Inputs/EnableXeSSInputs", "Inputs/EnableFsr2Inputs", "Inputs/UseFsr2Inputs", "Inputs/Fsr2Pattern", "Inputs/EnableFsr3Inputs", "Inputs/UseFsr3Inputs", "Inputs/Fsr3Pattern", "Inputs/EnableFfxInputs", "Inputs/UseFfxInputs"]),
        ("Loading and menu", ["Plugins/LoadAsiPlugins", "Plugins/LoadReshade", "Plugins/LoadSpecialK", "Menu/OverlayMenu", "Menu/ShortcutKey", "Hooks/EarlyHooking", "Hooks/UseNtdllHooks", "Hooks/HookOriginalNvngxOnly", "Log/LogLevel", "Log/LogToFile"]),
    ];

    /// <summary>Plain names for the keys people change most; the rest are spelled out from the key ("FpsOverlayShowLatency" → "FPS overlay show latency").</summary>
    public static readonly Dictionary<string, string> KeyNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Upscalers/Dx12Upscaler"] = "Upscaler for DirectX 12 games",
        ["Upscalers/Dx11Upscaler"] = "Upscaler for DirectX 11 games",
        ["Upscalers/VulkanUpscaler"] = "Upscaler for Vulkan games",
        ["FSR/Fsr4Update"] = "Use FSR 4 when the GPU supports it",
        ["OutputScaling/Enabled"] = "Output scaling",
        ["OutputScaling/Multiplier"] = "Output scaling ratio",
        ["UpscaleRatio/UpscaleRatioOverrideEnabled"] = "Override the upscale ratio",
        ["UpscaleRatio/UpscaleRatioOverrideValue"] = "Upscale ratio",
        ["FrameGen/Enabled"] = "Frame generation",
        ["FrameGen/FGInput"] = "Frame generation input",
        ["FrameGen/FGOutput"] = "Frame generation output",
        ["FrameGen/DrawUIOverFG"] = "Draw the UI over generated frames",
        ["Framerate/FramerateLimit"] = "Frame rate limit",
        ["Sharpness/OverrideSharpness"] = "Override the game's sharpness",
        ["Sharpness/Sharpness"] = "Sharpness strength",
        ["CAS/Enabled"] = "RCAS sharpening",
        ["CAS/MotionSharpnessEnabled"] = "Extra sharpening in motion",
        ["Spoofing/Dxgi"] = "Spoof an Nvidia GPU (DXGI)",
        ["Spoofing/Vulkan"] = "Spoof an Nvidia GPU (Vulkan)",
        ["Spoofing/StreamlineSpoofing"] = "Spoof the GPU for Streamline",
        ["Spoofing/SpoofedGPUName"] = "Spoofed GPU name",
        ["Menu/OverlayMenu"] = "In-game overlay menu",
        ["Menu/ShortcutKey"] = "Menu key",
        ["Menu/FpsShortcutKey"] = "FPS overlay key",
        ["Menu/FpsCycleShortcutKey"] = "FPS overlay style key",
        ["Menu/FGShortcutKey"] = "Frame generation on / off key",
        ["Menu/Scale"] = "Menu size",
        ["Menu/ShowFps"] = "Show the FPS counter",
        ["Plugins/LoadAsiPlugins"] = "Load ASI plugins",
        ["Plugins/LoadReshade"] = "Load ReShade",
        ["Plugins/LoadSpecialK"] = "Load Special K",
        ["Log/LogLevel"] = "Log detail",
        ["Log/LogToFile"] = "Write a log file",
        ["XeFG/ForceBorderless"] = "XeFG: force borderless window",
        ["XeFG/DepthInverted"] = "XeFG: inverted depth",
        ["XeFG/HighResMV"] = "XeFG: high-resolution motion vectors",
        ["XeFG/JitteredMV"] = "XeFG: jittered motion vectors",
        ["OptiFG/DisableHUDFix"] = "OptiFG: turn off the HUD fix",
        ["V-Sync/OverrideVsync"] = "Override V-Sync",
        ["DLSS/UseGenericAppIdWithDlss"] = "Use a generic app id with DLSS",
        ["fakenvapi/UseFakenvapi"] = "Use fakenvapi (Reflex on AMD / Intel)",
        ["fakenvapi/LowLatencyOutput"] = "Low latency output",
        ["Inputs/EnableDlssInputs"] = "Accept DLSS inputs",
        ["Inputs/EnableXeSSInputs"] = "Accept XeSS inputs",
        ["Inputs/EnableFsr2Inputs"] = "Accept FSR 2 inputs",
        ["Inputs/UseFsr2Inputs"] = "Use FSR 2 inputs",
        ["Inputs/Fsr2Pattern"] = "FSR 2 pattern matching",
        ["Inputs/EnableFsr3Inputs"] = "Accept FSR 3 inputs",
        ["Inputs/UseFsr3Inputs"] = "Use FSR 3 inputs",
        ["Inputs/Fsr3Pattern"] = "FSR 3 pattern matching",
        ["Inputs/EnableFfxInputs"] = "Accept FidelityFX SDK inputs",
        ["Inputs/UseFfxInputs"] = "Use FidelityFX SDK inputs",
        ["Hooks/EarlyHooking"] = "Hook early",
        ["Hooks/UseNtdllHooks"] = "Use ntdll hooks",
        ["Hooks/HookOriginalNvngxOnly"] = "Hook only the original nvngx",
        ["DLSSG/ForceDMFG"] = "Dynamic frame generation",
        ["FrameGen/DynamicFG"] = "Dynamic frame generation",
        ["OptiFG/DynamicFG"] = "Dynamic frame generation",
        ["DLSSG/FramerateTargetDMFG"] = "Dynamic frame generation target",
        ["FrameGen/FGRatio"] = "Frame generation ratio",
        ["OptiFG/InterpolationCount"] = "Frame generation ratio",
        ["DLSSG/InterpolationCount"] = "Frame generation ratio (DLSSG)",
        ["XeFG/InterpolationCount"] = "Frame generation ratio (XeFG)",
    };

    /// <summary>
    /// Plain descriptions for the settings people change most, shown under them instead of the file's comment (which stays in
    /// the tooltip): OptiScaler's own comments are written for its developers and often run a list of values into the sentence.
    /// </summary>
    public static readonly Dictionary<string, string> PlainHints = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Upscalers/Dx12Upscaler"] = "The upscaler OptiScaler uses in DirectX 12 games.",
        ["Upscalers/Dx11Upscaler"] = "The upscaler OptiScaler uses in DirectX 11 games. The ones marked “on DX12” run through a DirectX 12 bridge.",
        ["Upscalers/VulkanUpscaler"] = "The upscaler OptiScaler uses in Vulkan games. The ones marked “on DX12” run through a DirectX 12 bridge.",
        ["FSR/Fsr4Update"] = "Uses FSR 4 instead of FSR 3.1 when the graphics card supports it.",
        ["OutputScaling/Enabled"] = "Renders above the screen's resolution and scales down, for a sharper picture at some cost.",
        ["OutputScaling/Multiplier"] = "How far above the screen's resolution output scaling renders.",
        ["UpscaleRatio/UpscaleRatioOverrideEnabled"] = "Uses the upscale ratio below instead of the game's quality preset.",
        ["UpscaleRatio/UpscaleRatioOverrideValue"] = "Screen resolution divided by render resolution: 1.5 is Quality, 2 is Performance.",
        ["FrameGen/Enabled"] = "Turns on OptiScaler's frame generation.",
        ["FrameGen/FGInput"] = "Where frame generation takes its data from: the game's own frame generation, or the upscaler.",
        ["FrameGen/FGOutput"] = "What makes the generated frames. FSR and XeSS frame generation need their dll next to OptiScaler.",
        ["FrameGen/DrawUIOverFG"] = "Draws the game's UI over the generated frames. Needs a game that hands the UI over apart.",
        ["Framerate/FramerateLimit"] = "Caps the frame rate (through Reflex when the game has it). 0 means no limit.",
        ["Sharpness/OverrideSharpness"] = "Ignores the game's sharpness setting and uses the strength below.",
        ["Sharpness/Sharpness"] = "How much OptiScaler sharpens the picture.",
        ["CAS/Enabled"] = "AMD's RCAS sharpening, applied by OptiScaler after upscaling.",
        ["CAS/MotionSharpnessEnabled"] = "Sharpens more while the camera moves, where upscaling blurs most.",
        ["Spoofing/Dxgi"] = "Makes the game see an Nvidia card, so it offers DLSS on AMD and Intel.",
        ["Spoofing/Vulkan"] = "The same for Vulkan games.",
        ["Spoofing/StreamlineSpoofing"] = "Spoofs the card for Nvidia Streamline only, even with the switches above off.",
        ["Spoofing/SpoofedGPUName"] = "The card name the game sees while spoofing.",
        ["DLSSG/ForceDMFG"] = "Changes the frame generation ratio on the fly to reach a target frame rate. Needs an RTX 50 card or OptiScaler's own frame generation.",
        ["DLSSG/InterpolationCount"] = "How many frames are generated for each real one.",
        ["OptiFG/InterpolationCount"] = "How many frames are generated for each real one.",
        ["XeFG/InterpolationCount"] = "How many frames are generated for each real one.",
        ["Plugins/LoadAsiPlugins"] = "Loads the .asi files of the plugins folder (see Plugins & DLLs).",
        ["Plugins/LoadReshade"] = "Loads ReShade through OptiScaler, so both work in the same game.",
        ["Menu/ShowFps"] = "Shows OptiScaler's FPS counter in game.",
        ["Menu/Scale"] = "The size of OptiScaler's in-game menu.",
    };

    /// <summary>Plain names for the values of the upscaler and frame generation choices.</summary>
    public static readonly Dictionary<string, string> ValueNames = new(StringComparer.OrdinalIgnoreCase)
    {
        ["fsr21"] = "FSR 2.1", ["fsr22"] = "FSR 2.2", ["fsr31"] = "FSR 3.1", ["ffx"] = "FidelityFX SDK (FSR 2.3 / 3.1 / 4)",
        ["xess"] = "XeSS", ["xess_12"] = "XeSS (DX11 on DX12)", ["fsr21_12"] = "FSR 2.1 (on DX12)", ["fsr22_12"] = "FSR 2.2 (on DX12)",
        ["ffx_12"] = "FidelityFX SDK (on DX12)", ["dlss"] = "DLSS",
        ["nofg"] = "Off", ["dlssg"] = "DLSS frame generation", ["nvngxfg"] = "NVNGX frame generation", ["fsrfg"] = "FSR frame generation",
        ["upscaler"] = "From the upscaler", ["fsrfg30"] = "FSR 3.0 frame generation", ["xefg"] = "XeSS frame generation (XeFG)",
    };

    /// <summary>Fallback choice lists for key enumerated settings when an OptiScaler build rewords the INI comment.</summary>
    public static readonly Dictionary<string, string[]> KnownOptions = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Upscalers/Dx12Upscaler"] = ["xess", "fsr21", "fsr22", "fsr31", "ffx", "dlss"],
        ["Upscalers/Dx11Upscaler"] = ["fsr22", "fsr31", "xess", "xess_12", "fsr21_12", "fsr22_12", "ffx_12", "dlss"],
        ["Upscalers/VulkanUpscaler"] = ["fsr21", "fsr22", "fsr31", "xess", "xess_12", "fsr21_12", "fsr22_12", "ffx_12", "dlss"],
        ["FrameGen/FGInput"] = ["nofg", "dlssg", "nvngxfg", "fsrfg", "upscaler", "fsrfg30", "xefg"],
        ["FrameGen/FGOutput"] = ["nofg", "fsrfg", "xefg", "dlssg", "flipmeter"],
    };

    /// <summary>Slider ranges for the numbers people tune most; other numbers get one when the file's comment gives a range.</summary>
    public static readonly Dictionary<string, (double Min, double Max, double Step)> KnownRanges = new(StringComparer.OrdinalIgnoreCase)
    {
        ["Sharpness/Sharpness"] = (0, 1.3, 0.05),
        ["Menu/Scale"] = (0.5, 2.0, 0.05),
        ["OutputScaling/Multiplier"] = (0.5, 3.0, 0.05),
        ["UpscaleRatio/UpscaleRatioOverrideValue"] = (1.0, 3.0, 0.05),
        ["Framerate/FramerateLimit"] = (0, 360, 1),
    };

    /// <summary>
    /// The Quick Panel's slots, each the first key this OptiScaler version has (forks and versions name some differently):
    /// frame rate cap, frame generation input and output, dynamic frame generation, the frame generation ratio, ASI plugins.
    /// </summary>
    public static readonly (string Id, string Name, string[] Keys)[] QuickSlots =
    [
        ("fps", "Frame rate cap", ["Framerate/FramerateLimit"]),
        ("fgin", "Frame generation input", ["FrameGen/FGInput"]),
        ("fgout", "Frame generation output", ["FrameGen/FGOutput"]),
        ("dynfg", "Dynamic frame generation", ["DLSSG/ForceDMFG", "FrameGen/DynamicFG", "OptiFG/DynamicFG"]),
        ("ratio", "Frame generation ratio", ["FrameGen/FGRatio", "OptiFG/InterpolationCount", "DLSSG/InterpolationCount", "XeFG/InterpolationCount"]),
        ("asi", "ASI plugins", ["Plugins/LoadAsiPlugins"]),
    ];

    /// <summary>What the in-game keys do, under their names.</summary>
    public static readonly Dictionary<string, string> KeyHints = new(StringComparer.OrdinalIgnoreCase)
    {
        ["ShortcutKey"] = "Opens and closes OptiScaler's menu in game.",
        ["FpsShortcutKey"] = "Shows or hides OptiScaler's FPS counter (OSD).",
        ["FpsCycleShortcutKey"] = "Switches the FPS counter between its styles.",
        ["FGShortcutKey"] = "Turns OptiScaler's frame generation on and off while playing.",
    };

    public static bool IsAuto(string value) => value.Length == 0 || value.Equals("auto", StringComparison.OrdinalIgnoreCase);

    public static string Shorten(string s) => s.Length > 28 ? s[..26] + "…" : s;

    public static List<IniEntry> Find(IniDocument doc, IEnumerable<string> keys) => keys.Select(doc.Find).Where(e => e is not null).Select(e => e!).ToList();

    public static double? ParseNumber(string? s)
    {
        if (s is null) return null;
        var m = Regex.Match(s, @"-?\d+(?:\.\d+)?");
        return m.Success && double.TryParse(m.Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var v) ? v : null;
    }

    /// <summary>The value snapped to the step, as OptiScaler.ini writes it ("0.35", "144").</summary>
    public static string Format(double v, double step)
    {
        double snapped = Math.Round(v / step) * step;
        return step >= 1 ? Math.Round(snapped).ToString(CultureInfo.InvariantCulture) : Math.Round(snapped, 2).ToString("0.0#", CultureInfo.InvariantCulture);
    }

    /// <summary>The slider range of a number: a known one, or "0.5 to 2.0" / "0.5 - 3.0" / "between 0.0 and 1.0" / "1..3" in the file's comment.</summary>
    public static (double Min, double Max, double Step)? RangeOf(IniEntry e)
    {
        if (KnownRanges.TryGetValue(e.Path, out var known)) return known;
        if (!IsAuto(e.Value) && ParseNumber(e.Value) is null) return null;
        foreach (var line in e.Comment.Split('\n'))
        {
            var m = Regex.Match(line, @"(?:between\s+)?(-?\d+(?:\.\d+)?)\s*(?:to|-|–|and|\.\.)\s*(-?\d+(?:\.\d+)?)", RegexOptions.IgnoreCase);
            if (!m.Success) continue;
            if (!double.TryParse(m.Groups[1].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var min)
                || !double.TryParse(m.Groups[2].Value, NumberStyles.Float, CultureInfo.InvariantCulture, out var max) || max <= min) continue;
            bool ints = !m.Groups[1].Value.Contains('.') && !m.Groups[2].Value.Contains('.');
            double step = ints ? 1 : max - min > 5 ? 0.1 : 0.05;
            if (ints && max - min > 1000) continue;
            return (min, max, step);
        }
        return null;
    }

    /// <summary>"1 = 2X | 2 = 3X | 3 = 4X" in the comment: frame generation ratios.</summary>
    public static List<(string Value, string Label)>? RatioChoices(IniEntry e)
    {
        var ratios = e.Comment.Split('\n').Select(l => Regex.Matches(l, @"\b(\d+)\s*=\s*(\d+X)\b")).FirstOrDefault(m => m.Count >= 2);
        return ratios?.Select(m => (m.Groups[1].Value, m.Groups[2].Value)).DistinctBy(v => v.Item1).ToList();
    }

    /// <summary>"0 = Trace / 1 = Debug / 2 = Info" or "0: Input | 1: Present | 2: Zero" in the comment: numbered choices with names.</summary>
    public static List<(string Value, string Label)>? NumberedChoices(IniEntry e)
    {
        var line = e.Comment.Split('\n').FirstOrDefault(l => Regex.Matches(l, @"\b\d+\s*[=:]\s*[A-Za-z]").Count >= 2);
        if (line is null)
        {
            // Forks also write "0 bilinear, 1 Catmull-Rom, 2 Lanczos 2": numbers then names, comma separated, at least three.
            if (!IsAuto(e.Value) && ParseNumber(e.Value) is null) return null;
            foreach (var l in e.Comment.Split('\n'))
            {
                var bare = Regex.Matches(Regex.Replace(l, @"\([^)]*\)", ""), @"(?:^|[,:]\s*)(\d+)\s+([A-Za-z][A-Za-z0-9 \-]*?)\s*(?=,|\.\s|\.$|$)")
                    .Select(m => (m.Groups[1].Value, m.Groups[2].Value.Trim())).DistinctBy(v => v.Item1).ToList();
                if (bare.Count >= 3 && bare.All(b => b.Item2.Length <= 28)) return bare;
            }
            return null;
        }
        var list = Regex.Matches(line, @"\b(\d+)\s*[=:]\s*([A-Za-z][A-Za-z0-9 +\-/()]*?)\s*(?=\||,|;|\s+/\s+|\b\d+\s*[=:]|$)")
            .Select(m => (m.Groups[1].Value, $"{m.Groups[2].Value.Trim()}")).DistinctBy(v => v.Item1).ToList();
        return list.Count >= 2 ? list : null;
    }

    /// <summary>The key's plain name: from <see cref="KeyNames"/>, or its words spelled out with the usual acronyms.</summary>
    public static string FriendlyName(IniEntry e)
    {
        if (KeyNames.TryGetValue(e.Path, out var name)) return L.T(name);
        var words = Regex.Replace(e.Key, @"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])|(?<=[A-Za-z])(?=[0-9])", " ").Split(' ', StringSplitOptions.RemoveEmptyEntries);
        var acronyms = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
            { "fps", "ui", "hud", "fg", "fsr", "dlss", "dlssg", "dlssd", "mv", "gpu", "cpu", "ram", "vram", "dxgi", "asi", "cas", "rcas", "hdr", "drs", "vk", "dx", "rtv", "srv", "uav", "om", "di", "sl", "ngx", "nvngx", "ttf", "hq", "fov", "id", "bg", "rgb", "fp", "rr", "xell", "xefg", "ffx", "dmfg", "mfg", "hags", "sdk" };
        for (int i = 0; i < words.Length; i++)
        {
            var w = words[i];
            if (acronyms.Contains(w)) words[i] = w.ToUpperInvariant();
            else if (i > 0 && !(w.Length > 1 && w.All(char.IsUpper))) words[i] = w.ToLowerInvariant();
        }
        var text = string.Join(' ', words);
        return Regex.Replace(text, @"\bXe SS\b|\bXESS\b", "XeSS").Replace("DX 11", "DX11").Replace("DX 12", "DX12").Replace("XEFG", "XeFG").Replace("XELL", "XeLL");
    }

    /// <summary>The file's description without the "true or false - Default (auto) is..." line (the control shows that).</summary>
    public static string Description(IniEntry e)
    {
        // Keys a fork lists under one note (no comment of their own) show that note.
        var lines = (e.Comment.Length > 0 ? e.Comment : e.SharedComment).Split('\n').Select(l => l.Trim())
            .Where(l => l.Length > 0 && !l.StartsWith("true or false", StringComparison.OrdinalIgnoreCase) && !Regex.IsMatch(l, @"^Default\s*\(auto\)", RegexOptions.IgnoreCase))
            .Where(l => !(e.Kind == IniValueKind.Choice && (l.Contains(" - Default", StringComparison.OrdinalIgnoreCase) || IniDocument.OptionList([l], needsDefaultAfter: false) is not null)));
        // Runs of spaces (the file lines things up for a text editor) and a leading "Selected X dlssg -" read as one sentence.
        var text = Regex.Replace(string.Join(" ", lines), @"\s{2,}", " ").Trim();
        return Regex.Replace(text, @"^Selected [A-Za-z /]+ [a-z0-9_]+ - ", "");
    }

    /// <summary>A value in plain words when it has one ("fsr22" → "FSR 2.2", "nofg" → "Off").</summary>
    public static string Plain(string value) => ValueNames.TryGetValue(value.Trim(), out var n) ? L.T(n) : value.Trim();
}

/// <summary>Windows virtual-key codes in OptiScaler.ini: read, named, and which settings hold one (was KeyCapture's).</summary>
internal static class VirtualKeys
{
    /// <summary>"0x2D" / "45" → 45; anything else (auto, -1) → null.</summary>
    public static int? Parse(string? value)
    {
        if (value is null) return null;
        var v = value.Trim();
        if (v.StartsWith("0x", StringComparison.OrdinalIgnoreCase) && int.TryParse(v[2..], NumberStyles.HexNumber, CultureInfo.InvariantCulture, out var hex)) return hex;
        return int.TryParse(v, NumberStyles.Integer, CultureInfo.InvariantCulture, out var dec) && dec > 0 ? dec : null;
    }

    /// <summary>The key Auto stands for, from the ini comment ("Default (auto) is 0x2D").</summary>
    public static int? DefaultFromComment(string? comment) =>
        comment is not null && Regex.Match(comment, @"[Dd]efault[^\n]*?0x([0-9A-Fa-f]{1,2})") is { Success: true } m
            ? int.Parse(m.Groups[1].Value, NumberStyles.HexNumber, CultureInfo.InvariantCulture) : null;

    /// <summary>Whether an ini setting holds a key shortcut.</summary>
    public static bool IsKeySetting(string key, string? comment) =>
        key.EndsWith("ShortcutKey", StringComparison.OrdinalIgnoreCase) || key.EndsWith("Hotkey", StringComparison.OrdinalIgnoreCase)
        || (comment?.Contains("virtual-key-codes", StringComparison.OrdinalIgnoreCase) == true);

    static readonly Dictionary<int, string> Names = new()
    {
        [0x08] = "Backspace", [0x09] = "Tab", [0x0D] = "Enter", [0x10] = "Shift", [0x11] = "Ctrl", [0x12] = "Alt", [0x13] = "Pause",
        [0x14] = "Caps Lock", [0x1B] = "Esc", [0x20] = "Space", [0x21] = "Page Up", [0x22] = "Page Down", [0x23] = "End", [0x24] = "Home",
        [0x25] = "←", [0x26] = "↑", [0x27] = "→", [0x28] = "↓", [0x2C] = "Print Screen", [0x2D] = "Insert", [0x2E] = "Delete",
        [0x5B] = "Win", [0x5C] = "Win (right)", [0x5D] = "Menu", [0x6A] = "Num *", [0x6B] = "Num +", [0x6D] = "Num -", [0x6E] = "Num .",
        [0x6F] = "Num /", [0x90] = "Num Lock", [0x91] = "Scroll Lock", [0xA0] = "Shift (left)", [0xA1] = "Shift (right)",
        [0xA2] = "Ctrl (left)", [0xA3] = "Ctrl (right)", [0xA4] = "Alt (left)", [0xA5] = "Alt (right)",
        [0x05] = "Mouse 4", [0x06] = "Mouse 5", [0x04] = "Middle mouse",
    };

    /// <summary>The key's name: "Insert", "F12", "Num 5", "A", or the layout's own name for punctuation keys.</summary>
    public static string KeyName(int vk)
    {
        if (Names.TryGetValue(vk, out var n)) return n;
        if (vk is >= 0x30 and <= 0x39 or >= 0x41 and <= 0x5A) return ((char)vk).ToString();
        if (vk is >= 0x60 and <= 0x69) return $"Num {vk - 0x60}";
        if (vk is >= 0x70 and <= 0x87) return $"F{vk - 0x6F}";
        // Punctuation depends on the keyboard layout: ask Windows for its name.
        try
        {
            uint scan = MapVirtualKey((uint)vk, 0);
            if (scan != 0)
            {
                var sb = new StringBuilder(64);
                if (GetKeyNameText((int)(scan << 16), sb, sb.Capacity) > 0) return sb.ToString();
            }
        }
        catch { }
        return $"0x{vk:X2}";
    }

    [DllImport("user32.dll")]
    static extern uint MapVirtualKey(uint code, uint mapType);

    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern int GetKeyNameText(int lParam, StringBuilder buffer, int size);
}
