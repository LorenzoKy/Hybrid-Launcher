using System.Globalization;
using System.Text.RegularExpressions;
using HybridLauncher.Core.Media;

namespace HybridLauncher.Core.Hardware;

public enum RunVerdict { Unknown, Below, Close, Well, Great }

public enum RunTone { Ok, Warn, Bad, Muted }

/// <summary>One line of the check: "Graphics · needs Radeon RX 5500 XT" / "Radeon RX 9060 XT" / "+233%".</summary>
public sealed record RunRow(string Kind, string Need, string Have, string Delta, RunTone Tone);

public sealed record RunResult(RunVerdict Verdict, IReadOnlyList<RunRow> Rows, double? SizeGb, bool AboveRecommended, bool UsedRecommended = false)
{
    public bool Known => Verdict != RunVerdict.Unknown;
}

/// <summary>
/// "Will it run?" (3.0.0-rc.9): this PC's graphics card, processor and memory against a game's minimum (and recommended)
/// requirements from its Steam store page, plus the space it needs. Parts are compared by a rough performance index per
/// model (GpuIndex / CpuIndex: about 3DMark Time Spy graphics and PassMark CPU Mark, in thousands); a model that is in
/// neither table, or a requirement written as prose ("quad-core 3 GHz"), is left out rather than guessed.
/// The CPU ratio is softened (^0.7): multi-core marks overstate what games gain from more cores.
/// </summary>
public static class RunCheck
{
    public sealed record Pc(string GpuName, string CpuName, double RamGb);

    static Pc? _pc;

    /// <summary>This PC's parts, read once (they do not change while the app runs).</summary>
    public static Pc ThisPc()
    {
        if (_pc is not null) return _pc;
        var gpu = HardwareInfo.Gpus().OrderByDescending(g => GpuIndex(g.Name) ?? 0).ThenByDescending(g => g.VramBytes).FirstOrDefault();
        string cpu = "";
        double ram = 0;
        try
        {
            using var key = Microsoft.Win32.Registry.LocalMachine.OpenSubKey(@"HARDWARE\DESCRIPTION\System\CentralProcessor\0");
            cpu = (key?.GetValue("ProcessorNameString") as string)?.Trim() ?? "";
            cpu = Regex.Replace(cpu, @"\s+", " ");
        }
        catch (Exception ex) { Log.Warn($"RunCheck: CPU name: {ex.Message}"); }
        try
        {
            var m = new Native.MEMORYSTATUSEX { dwLength = (uint)System.Runtime.InteropServices.Marshal.SizeOf<Native.MEMORYSTATUSEX>() };
            if (Native.GlobalMemoryStatusEx(ref m)) ram = m.ullTotalPhys / 1024d / 1024 / 1024;
        }
        catch (Exception ex) { Log.Warn($"RunCheck: memory: {ex.Message}"); }
        return _pc = new Pc(gpu?.Name ?? "", cpu, ram);
    }

    /// <summary>
    /// Checks a game's requirements against this PC starting from Recommended when present (falling back per part to Minimum) and
    /// indicating when a part sits in the Minimum range below Recommended.
    /// </summary>
    public static RunResult Check(IReadOnlyList<Requirement> minimum, IReadOnlyList<Requirement> recommended, Pc pc, double? freeGb, bool installed)
    {
        var rows = new List<RunRow>();
        var min = Parse(minimum);
        var rec = Parse(recommended);
        bool anyBelow = false, anyClose = false, anyMinOnly = false, anyKnown = false;
        bool hasRec = rec.Gpu is not null || rec.Cpu is not null || rec.RamGb is not null;
        bool allAboveRec = hasRec;

        void EvaluatePart(string kind, Part? minPart, Part? recPart, double? pcIndex, string pcLabel, string? fallbackText, Func<double, double> scale)
        {
            if (recPart is { } rp && pcIndex is { } hg)
            {
                anyKnown = true;
                var recRatio = scale(hg / rp.Index);
                if (recRatio >= 1)
                {
                    rows.Add(new RunRow(kind, rp.Label, pcLabel, Percent(recRatio), RunTone.Ok));
                    return;
                }
                allAboveRec = false;
                if (minPart is { } mp)
                {
                    var minRatio = scale(hg / mp.Index);
                    if (minRatio >= 1)
                    {
                        anyMinOnly = true;
                        rows.Add(new RunRow(kind, rp.Label, pcLabel, "minok:" + Percent(recRatio), RunTone.Ok));
                        return;
                    }
                    var tone = minRatio >= 0.85 ? RunTone.Warn : RunTone.Bad;
                    if (tone == RunTone.Bad) anyBelow = true; else anyClose = true;
                    rows.Add(new RunRow(kind, mp.Label, pcLabel, Percent(minRatio), tone));
                    return;
                }
                anyClose = true;
                rows.Add(new RunRow(kind, rp.Label, pcLabel, Percent(recRatio), RunTone.Warn));
                return;
            }
            if (recPart is not null) allAboveRec = false;
            if (minPart is { } m && pcIndex is { } hv)
            {
                anyKnown = true;
                var ratio = scale(hv / m.Index);
                var tone = ratio >= 1 ? RunTone.Ok : ratio >= 0.85 ? RunTone.Warn : RunTone.Bad;
                if (tone == RunTone.Bad) anyBelow = true; else if (tone == RunTone.Warn) anyClose = true;
                rows.Add(new RunRow(kind, m.Label, pcLabel, Percent(ratio), tone));
                return;
            }
            if (fallbackText is { Length: > 0 } text) rows.Add(new RunRow(kind, Clip(text), pcLabel, "", RunTone.Muted));
        }

        EvaluatePart("gpu", min.Gpu, rec.Gpu, GpuIndex(pc.GpuName), Short(pc.GpuName), rec.GpuText ?? min.GpuText, x => x);
        EvaluatePart("cpu", min.Cpu, rec.Cpu, CpuIndex(pc.CpuName), Short(pc.CpuName), rec.CpuText ?? min.CpuText, x => Math.Pow(x, 0.7));

        if ((rec.RamGb ?? min.RamGb) is { } targetRam && pc.RamGb > 0)
        {
            anyKnown = true;
            var have = Math.Round(pc.RamGb);
            if (rec.RamGb is { } rr)
            {
                if (have + 0.01 >= rr)
                {
                    rows.Add(new RunRow("ram", Gb(rr), Gb(have), "enough", RunTone.Ok));
                }
                else
                {
                    allAboveRec = false;
                    if (min.RamGb is { } mr && have + 0.01 >= mr)
                    {
                        anyMinOnly = true;
                        rows.Add(new RunRow("ram", Gb(rr), Gb(have), "minok:" + Gb(mr) + "–" + Gb(rr), RunTone.Ok));
                    }
                    else
                    {
                        var need = min.RamGb ?? rr;
                        bool close = have >= need * 0.75;
                        if (close) anyClose = true; else anyBelow = true;
                        rows.Add(new RunRow("ram", Gb(need), Gb(have), "short:" + Gb(need - have), close ? RunTone.Warn : RunTone.Bad));
                    }
                }
            }
            else
            {
                var ok = have + 0.01 >= targetRam;
                if (!ok) { if (have >= targetRam * 0.75) anyClose = true; else anyBelow = true; }
                rows.Add(new RunRow("ram", Gb(targetRam), Gb(have), ok ? "enough" : "short:" + Gb(targetRam - have), ok ? RunTone.Ok : have >= targetRam * 0.75 ? RunTone.Warn : RunTone.Bad));
            }
        }

        var size = rec.DiskGb ?? min.DiskGb;
        if (size is { } needDisk && freeGb is { } free && !installed)
        {
            var ok = free >= needDisk;
            rows.Add(new RunRow("disk", Gb(needDisk), Gb(free), ok ? "fits" : "more:" + Gb(needDisk - free), ok ? RunTone.Ok : RunTone.Bad));
        }

        var verdict = !anyKnown ? RunVerdict.Unknown
            : anyBelow ? RunVerdict.Below
            : anyClose ? RunVerdict.Close
            : allAboveRec && !anyMinOnly ? RunVerdict.Great
            : RunVerdict.Well;
        return new RunResult(verdict, rows, size, verdict == RunVerdict.Great, hasRec);
    }

    static string Percent(double ratio)
    {
        var p = (int)Math.Round((ratio - 1) * 100);
        if (p > 999) p = 999;
        return p >= 0 ? $"+{p}%" : $"{p}%";
    }

    static string Gb(double gb) => gb >= 10 || Math.Abs(gb - Math.Round(gb)) < 0.05
        ? $"{Math.Round(gb).ToString(CultureInfo.InvariantCulture)} GB"
        : $"{gb.ToString("0.#", CultureInfo.InvariantCulture)} GB";

    static string Clip(string s) => s.Length > 60 ? s[..57].TrimEnd() + "…" : s;

    /// <summary>A part's name without the brand noise: "NVIDIA GeForce RTX 3060 Ti" → "GeForce RTX 3060 Ti".</summary>
    public static string Short(string name)
    {
        var s = Regex.Replace(name, @"\((R|TM|tm|r)\)|®|™", "");
        s = Regex.Replace(s, @"\b(NVIDIA|AMD|Intel|Graphics|Processor|CPU|\d+-Core|\d+th Gen|with Radeon.*$)\b", "", RegexOptions.IgnoreCase);
        s = Regex.Replace(s, @"@.*$", "");
        return Regex.Replace(s, @"\s+", " ").Trim();
    }

    // ---------- Requirements text ----------

    sealed record Part(double Index, string Label);
    sealed record Parsed(Part? Gpu, string? GpuText, Part? Cpu, string? CpuText, double? RamGb, double? DiskGb);

    static Parsed Parse(IReadOnlyList<Requirement> list)
    {
        Part? gpu = null, cpu = null;
        string? gpuText = null, cpuText = null;
        double? ram = null, disk = null;
        foreach (var r in list)
        {
            var name = r.Name.ToLowerInvariant();
            var v = r.Value;
            if (name.Contains("graphic") || name.Contains("video") || name.Contains("gpu"))
            {
                gpuText ??= v;
                gpu ??= Easiest(v, GpuIndex);
            }
            else if (name.Contains("processor") || name.Contains("cpu"))
            {
                cpuText ??= v;
                cpu ??= Easiest(v, CpuIndex);
            }
            else if (name.Contains("memory") || name == "ram") ram ??= Size(v);
            else if (name.Contains("storage") || name.Contains("hard") || name.Contains("disk") || name.Contains("space")) disk ??= Size(v);
        }
        return new Parsed(gpu, gpuText, cpu, cpuText, ram, disk);
    }

    /// <summary>"GTX 1060 6GB / RX 580 8GB or better": every model named, the easiest one counts (any of them is enough).</summary>
    static Part? Easiest(string text, Func<string, double?> index)
    {
        Part? best = null;
        foreach (var piece in Regex.Split(text, @"\s*(?:/|\||,|;|\bor\b|\band\b|\(|\))\s*", RegexOptions.IgnoreCase))
        {
            if (piece.Length < 3) continue;
            if (index(piece) is { } i && (best is null || i < best.Index)) best = new Part(i, Short(piece.Trim()));
        }
        return best;
    }

    static double? Size(string text)
    {
        var m = Regex.Match(text, @"(\d+(?:[.,]\d+)?)\s*(TB|GB|MB|G\b|GiB)", RegexOptions.IgnoreCase);
        if (!m.Success) return null;
        var n = double.Parse(m.Groups[1].Value.Replace(',', '.'), CultureInfo.InvariantCulture);
        return m.Groups[2].Value.ToUpperInvariant() switch { "TB" => n * 1024, "MB" => n / 1024, _ => n };
    }

    // ---------- Performance indexes ----------

    /// <summary>A graphics card's index (about 3DMark Time Spy graphics / 1000), or null when the model is not known.</summary>
    public static double? GpuIndex(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var s = " " + Regex.Replace(name.ToLowerInvariant().Replace("™", "").Replace("®", ""), @"[^a-z0-9]+", " ") + " ";
        bool laptop = Regex.IsMatch(s, @" (laptop|mobile|max q|notebook) ");
        // RTX / GTX / RX ... + number (+ ti/super/xt/xtx/gre)
        double? best = null;
        int bestLen = 0;
        foreach (var (key, val) in Gpus)
        {
            if (key.Length <= bestLen) continue;
            if (s.Contains(" " + key + " ")) { best = val; bestLen = key.Length; }
        }
        if (best is null)
        {
            // "GTX1060", "RX580": the number glued to the family.
            var g = Regex.Match(s, @" (rtx|gtx|gt|rx|r9|r7|hd|arc) ?([a-z]?\d{3,4})( ti| super| xtx| xt| gre)?");
            if (g.Success)
            {
                var key = $"{g.Groups[1].Value} {g.Groups[2].Value}{g.Groups[3].Value}";
                if (Gpus.TryGetValue(key, out var v)) best = v;
                else if (Gpus.TryGetValue($"{g.Groups[1].Value} {g.Groups[2].Value}", out var v2)) best = v2;
            }
        }
        return best is { } b && laptop ? b * 0.75 : best;
    }

    /// <summary>A processor's index (about PassMark CPU Mark / 1000), or null when the model is not known.</summary>
    public static double? CpuIndex(string name)
    {
        if (string.IsNullOrWhiteSpace(name)) return null;
        var s = Regex.Replace(name.ToLowerInvariant().Replace("™", "").Replace("®", "").Replace("(tm)", "").Replace("(r)", ""), @"\s+", " ");
        Match m;
        if ((m = Regex.Match(s, @"\bi([3579])[\s-]?(\d{3,5})([a-z]{0,2}\d?)?\b")).Success)
        {
            var num = m.Groups[2].Value;
            var sfx = m.Groups[3].Value.Replace("f", "");
            if (sfx == "kf") sfx = "k";
            return Look($"i{m.Groups[1].Value}-{num}{sfx}") ?? Look($"i{m.Groups[1].Value}-{num}k") ?? Look($"i{m.Groups[1].Value}-{num}");
        }
        if ((m = Regex.Match(s, @"ultra ?([579]) ?(\d{3})(k|f|kf|hx|h|v|u)?\b")).Success)
            return Look($"ultra {m.Groups[1].Value} {m.Groups[2].Value}");
        if ((m = Regex.Match(s, @"ryzen\s+z([12])\s*(extreme|go)?\b")).Success)
        {
            var suf = m.Groups[2].Value.Length > 0 ? " " + m.Groups[2].Value : "";
            return Look($"ryzen z{m.Groups[1].Value}{suf}") ?? Look($"ryzen z{m.Groups[1].Value}");
        }
        if ((m = Regex.Match(s, @"ryzen\s+ai\s+(max\+?\s*\d{3}|[579]\s*(?:hx\s*)?\d{3})")).Success)
        {
            var key = Regex.Replace("ryzen ai " + m.Groups[1].Value, @"\s+", " ").Trim();
            return Look(key) ?? Look(key.Replace("+", ""));
        }
        if ((m = Regex.Match(s, @"ryzen\s*(?:threadripper\s*)?([3579])\s*(?:pro\s*)?(\d{4})\s*(x3d|xt|hx|hs|h|u|x|g|ge|f)?\b")).Success)
        {
            var b = $"ryzen {m.Groups[1].Value} {m.Groups[2].Value}";
            var sfx = m.Groups[3].Value;
            return Look(b + sfx) ?? Look(b) ?? Look(b + "x");
        }
        if ((m = Regex.Match(s, @"\bfx[\s-]?(\d{4})")).Success) return Look($"fx-{m.Groups[1].Value}");
        if ((m = Regex.Match(s, @"\b(q|e)(\d{4})\b")).Success && s.Contains("core")) return Look($"{m.Groups[1].Value}{m.Groups[2].Value}");
        if (s.Contains("custom apu 0405") || s.Contains("steam deck")) return 5.6;
        return null;

        static double? Look(string key) => Cpus.TryGetValue(key, out var v) ? v : null;
    }

    static readonly Dictionary<string, double> Gpus = new()
    {
        // NVIDIA
        ["gt 730"] = 0.5, ["gt 1030"] = 1.4, ["gtx 460"] = 0.9, ["gtx 560"] = 1.1, ["gtx 560 ti"] = 1.3, ["gtx 570"] = 1.4, ["gtx 580"] = 1.6,
        ["gtx 650"] = 0.9, ["gtx 650 ti"] = 1.4, ["gtx 660"] = 2.0, ["gtx 660 ti"] = 2.4, ["gtx 670"] = 2.6, ["gtx 680"] = 2.9, ["gtx 690"] = 3.6,
        ["gtx 750"] = 1.4, ["gtx 750 ti"] = 1.7, ["gtx 760"] = 2.4, ["gtx 770"] = 3.0, ["gtx 780"] = 3.6, ["gtx 780 ti"] = 4.2,
        ["gtx 950"] = 2.4, ["gtx 960"] = 2.9, ["gtx 970"] = 4.6, ["gtx 980"] = 5.4, ["gtx 980 ti"] = 6.2, ["titan x"] = 6.5,
        ["gtx 1050"] = 2.3, ["gtx 1050 ti"] = 2.6, ["gtx 1060"] = 4.2, ["gtx 1060 3gb"] = 3.9, ["gtx 1070"] = 6.0, ["gtx 1070 ti"] = 6.9,
        ["gtx 1080"] = 7.4, ["gtx 1080 ti"] = 9.8, ["titan xp"] = 10.0,
        ["gtx 1630"] = 2.6, ["gtx 1650"] = 3.6, ["gtx 1650 super"] = 5.0, ["gtx 1660"] = 5.4, ["gtx 1660 super"] = 6.0, ["gtx 1660 ti"] = 6.3,
        ["rtx 2060"] = 7.6, ["rtx 2060 super"] = 8.8, ["rtx 2070"] = 9.1, ["rtx 2070 super"] = 10.2, ["rtx 2080"] = 11.0, ["rtx 2080 super"] = 11.6, ["rtx 2080 ti"] = 13.7,
        ["rtx 3050"] = 6.2, ["rtx 3060"] = 8.7, ["rtx 3060 ti"] = 11.6, ["rtx 3070"] = 13.4, ["rtx 3070 ti"] = 14.4, ["rtx 3080"] = 17.5,
        ["rtx 3080 ti"] = 19.5, ["rtx 3090"] = 20.0, ["rtx 3090 ti"] = 21.5,
        ["rtx 4060"] = 10.6, ["rtx 4060 ti"] = 13.5, ["rtx 4070"] = 17.8, ["rtx 4070 super"] = 20.5, ["rtx 4070 ti"] = 22.5, ["rtx 4070 ti super"] = 24.0,
        ["rtx 4080"] = 28.0, ["rtx 4080 super"] = 28.5, ["rtx 4090"] = 36.0,
        ["rtx 5050"] = 9.5, ["rtx 5060"] = 13.0, ["rtx 5060 ti"] = 15.5, ["rtx 5070"] = 22.5, ["rtx 5070 ti"] = 28.5, ["rtx 5070 ti super"] = 30.5, ["rtx 5080"] = 32.5, ["rtx 5090"] = 48.0,
        // AMD
        ["hd 7770"] = 1.2, ["hd 7790"] = 1.5, ["hd 7850"] = 2.0, ["hd 7870"] = 2.4, ["hd 7950"] = 2.8, ["hd 7970"] = 3.2,
        ["r7 260x"] = 1.4, ["r7 265"] = 1.9, ["r7 360"] = 1.4, ["r7 370"] = 1.9, ["r9 270"] = 2.2, ["r9 270x"] = 2.4, ["r9 280"] = 2.8, ["r9 280x"] = 3.1,
        ["r9 285"] = 2.8, ["r9 290"] = 4.2, ["r9 290x"] = 4.4, ["r9 380"] = 2.9, ["r9 380x"] = 3.2, ["r9 390"] = 4.4, ["r9 390x"] = 4.7,
        ["r9 fury"] = 5.4, ["r9 fury x"] = 5.9, ["r9 nano"] = 5.2,
        ["rx 460"] = 1.6, ["rx 470"] = 3.4, ["rx 480"] = 4.1, ["rx 550"] = 1.1, ["rx 560"] = 1.7, ["rx 570"] = 3.8, ["rx 580"] = 4.3, ["rx 590"] = 4.8,
        ["vega 56"] = 6.3, ["vega 64"] = 7.1, ["rx vega 56"] = 6.3, ["rx vega 64"] = 7.1, ["radeon vii"] = 8.7,
        ["rx 5500"] = 4.3, ["rx 5500 xt"] = 4.6, ["rx 5600 xt"] = 7.3, ["rx 5700"] = 8.2, ["rx 5700 xt"] = 9.0,
        ["rx 6400"] = 3.6, ["rx 6500 xt"] = 4.2, ["rx 6600"] = 8.0, ["rx 6600 xt"] = 9.3, ["rx 6650 xt"] = 9.9, ["rx 6700"] = 10.8, ["rx 6700 xt"] = 12.0,
        ["rx 6750 xt"] = 12.8, ["rx 6800"] = 15.5, ["rx 6800 xt"] = 18.5, ["rx 6900 xt"] = 20.0, ["rx 6950 xt"] = 21.5,
        ["rx 7600"] = 10.8, ["rx 7600 xt"] = 11.3, ["rx 7700 xt"] = 17.0, ["rx 7800 xt"] = 19.8, ["rx 7900 gre"] = 22.0, ["rx 7900 xt"] = 26.5, ["rx 7900 xtx"] = 30.0,
        ["rx 9060"] = 13.0, ["rx 9060 xt"] = 15.0, ["rx 9070"] = 24.0, ["rx 9070 xt"] = 26.5,
        ["vega 8"] = 1.1, ["vega 11"] = 1.3, ["680m"] = 2.4, ["760m"] = 2.0, ["780m"] = 2.8, ["880m"] = 3.2, ["890m"] = 3.6, ["8060s"] = 10.5,
        // Intel
        ["hd 520"] = 0.4, ["hd 620"] = 0.45, ["hd 630"] = 0.55, ["uhd 620"] = 0.5, ["uhd 630"] = 0.6, ["uhd 770"] = 0.8, ["iris xe"] = 1.5,
        ["arc a310"] = 2.4, ["arc a380"] = 3.0, ["arc a580"] = 8.0, ["arc a750"] = 9.5, ["arc a770"] = 10.2, ["arc b570"] = 11.0, ["arc b580"] = 12.5,
        ["arc 130v"] = 3.1, ["arc 140v"] = 3.9, ["arc 140t"] = 3.6,
    };

    static readonly Dictionary<string, double> Cpus = new()
    {
        // Intel
        ["q6600"] = 1.6, ["e8400"] = 1.0, ["i7-920"] = 2.9, ["i7-950"] = 3.1,
        ["i3-2100"] = 1.9, ["i5-2400"] = 3.6, ["i5-2500"] = 3.9, ["i5-2500k"] = 4.1, ["i7-2600"] = 5.0, ["i7-2600k"] = 5.2,
        ["i3-3220"] = 2.2, ["i5-3470"] = 4.6, ["i5-3570"] = 4.6, ["i5-3570k"] = 4.7, ["i7-3770"] = 6.2, ["i7-3770k"] = 6.4, ["i7-3820"] = 6.0, ["i7-3930k"] = 8.4,
        ["i3-4130"] = 3.3, ["i3-4160"] = 3.4, ["i5-4430"] = 4.6, ["i5-4440"] = 4.6, ["i5-4460"] = 4.7, ["i5-4570"] = 5.1, ["i5-4590"] = 5.3,
        ["i5-4670"] = 5.3, ["i5-4670k"] = 5.5, ["i5-4690"] = 5.5, ["i5-4690k"] = 5.6, ["i7-4770"] = 7.0, ["i7-4770k"] = 7.1, ["i7-4790"] = 7.2, ["i7-4790k"] = 8.1,
        ["i7-4930k"] = 9.2, ["i7-5820k"] = 9.9, ["i7-5930k"] = 10.5, ["i7-5960x"] = 12.6, ["i7-6800k"] = 10.9, ["i7-6850k"] = 11.5, ["i7-6900k"] = 14.0,
        ["i3-6100"] = 4.1, ["i5-6400"] = 5.4, ["i5-6500"] = 5.7, ["i5-6600"] = 6.2, ["i5-6600k"] = 6.4, ["i7-6700"] = 8.0, ["i7-6700k"] = 8.9,
        ["i3-7100"] = 4.3, ["i5-7400"] = 5.9, ["i5-7500"] = 6.4, ["i5-7600"] = 7.0, ["i5-7600k"] = 7.3, ["i7-7700"] = 8.7, ["i7-7700k"] = 9.7,
        ["i3-8100"] = 6.1, ["i3-8350k"] = 7.0, ["i5-8400"] = 9.2, ["i5-8500"] = 9.6, ["i5-8600"] = 10.0, ["i5-8600k"] = 10.3, ["i7-8700"] = 13.0, ["i7-8700k"] = 13.8,
        ["i3-9100"] = 6.6, ["i5-9400"] = 9.6, ["i5-9600k"] = 11.1, ["i7-9700"] = 13.9, ["i7-9700k"] = 14.6, ["i9-9900"] = 17.0, ["i9-9900k"] = 18.0,
        ["i3-10100"] = 8.7, ["i5-10400"] = 12.3, ["i5-10500"] = 13.0, ["i5-10600k"] = 14.3, ["i7-10700"] = 17.4, ["i7-10700k"] = 19.0, ["i9-10850k"] = 22.0, ["i9-10900k"] = 22.7,
        ["i5-11400"] = 17.0, ["i5-11600k"] = 19.4, ["i7-11700"] = 22.0, ["i7-11700k"] = 24.5, ["i9-11900k"] = 25.5,
        ["i3-12100"] = 14.0, ["i5-12400"] = 19.5, ["i5-12600k"] = 27.5, ["i7-12700"] = 31.0, ["i7-12700k"] = 34.5, ["i9-12900k"] = 41.0,
        ["i3-13100"] = 14.8, ["i5-13400"] = 25.5, ["i5-13500"] = 31.5, ["i5-13600k"] = 38.0, ["i7-13700"] = 39.0, ["i7-13700k"] = 46.5, ["i9-13900k"] = 59.0,
        ["i5-14400"] = 25.9, ["i5-14500"] = 32.0, ["i5-14600k"] = 39.5, ["i7-14700"] = 47.0, ["i7-14700k"] = 53.5, ["i9-14900k"] = 60.5,
        ["i5-1135g7"] = 10.0, ["i7-1165g7"] = 10.6, ["i5-1235u"] = 13.5, ["i5-12450h"] = 16.5, ["i7-1255u"] = 14.0, ["i7-12700h"] = 27.0,
        ["i5-13420h"] = 19.0, ["i7-13700h"] = 29.0, ["i9-13900h"] = 32.0, ["i7-14700hx"] = 39.0, ["i9-14900hx"] = 46.0,
        ["ultra 5 125"] = 21.0, ["ultra 7 155"] = 25.0, ["ultra 9 185"] = 29.5,
        ["ultra 5 225"] = 31.0, ["ultra 5 245"] = 43.0, ["ultra 7 255"] = 37.0, ["ultra 7 258"] = 21.0, ["ultra 7 265"] = 59.0, ["ultra 9 275"] = 49.0, ["ultra 9 285"] = 67.0,
        // AMD
        ["fx-4300"] = 3.3, ["fx-6300"] = 4.4, ["fx-6350"] = 4.7, ["fx-8300"] = 5.6, ["fx-8320"] = 5.9, ["fx-8350"] = 6.0, ["fx-8370"] = 6.2, ["fx-9590"] = 7.7,
        ["ryzen 3 1200"] = 6.2, ["ryzen 3 1300x"] = 6.8, ["ryzen 5 1400"] = 7.5, ["ryzen 5 1500x"] = 8.1, ["ryzen 5 1600"] = 12.3, ["ryzen 5 1600x"] = 13.0,
        ["ryzen 7 1700"] = 14.6, ["ryzen 7 1700x"] = 15.2, ["ryzen 7 1800x"] = 15.7,
        ["ryzen 3 2200g"] = 6.8, ["ryzen 5 2400g"] = 8.8, ["ryzen 5 2600"] = 13.2, ["ryzen 5 2600x"] = 14.2, ["ryzen 7 2700"] = 15.8, ["ryzen 7 2700x"] = 17.6,
        ["ryzen 3 3100"] = 11.6, ["ryzen 3 3300x"] = 12.8, ["ryzen 5 3400g"] = 9.3, ["ryzen 5 3500"] = 12.5, ["ryzen 5 3600"] = 17.7, ["ryzen 5 3600x"] = 18.3,
        ["ryzen 7 3700x"] = 22.7, ["ryzen 7 3800x"] = 23.7, ["ryzen 9 3900x"] = 32.5, ["ryzen 9 3950x"] = 39.0,
        ["ryzen 5 5500"] = 19.6, ["ryzen 5 5600"] = 21.5, ["ryzen 5 5600x"] = 22.1, ["ryzen 5 5600g"] = 19.8, ["ryzen 7 5700g"] = 24.5, ["ryzen 7 5700x"] = 26.6,
        ["ryzen 7 5800x"] = 27.8, ["ryzen 7 5800x3d"] = 28.4, ["ryzen 7 5700x3d"] = 26.5, ["ryzen 9 5900x"] = 39.3, ["ryzen 9 5950x"] = 46.0,
        ["ryzen 5 7500f"] = 26.5, ["ryzen 5 7600"] = 27.0, ["ryzen 5 7600x"] = 28.7, ["ryzen 5 7600x3d"] = 29.0, ["ryzen 7 7700"] = 34.5, ["ryzen 7 7700x"] = 35.5, ["ryzen 7 7800x3d"] = 34.5,
        ["ryzen 9 7900"] = 49.0, ["ryzen 9 7900x"] = 51.5, ["ryzen 9 7950x"] = 62.5, ["ryzen 9 7950x3d"] = 61.9,
        ["ryzen 5 8600g"] = 25.5, ["ryzen 7 8700g"] = 30.5,
        ["ryzen 5 9600"] = 28.5, ["ryzen 5 9600x"] = 30.0, ["ryzen 7 9700x"] = 37.5, ["ryzen 7 9800x3d"] = 40.0, ["ryzen 7 9850x3d"] = 42.0, ["ryzen 9 9900x"] = 55.0, ["ryzen 9 9950x"] = 66.0, ["ryzen 9 9950x3d"] = 67.0,
        ["ryzen 7 6800h"] = 23.5, ["ryzen 7 7840hs"] = 29.0, ["ryzen 7 7840u"] = 24.5, ["ryzen 9 7940hs"] = 30.0, ["ryzen 7 8840hs"] = 29.0, ["ryzen 7 8840u"] = 25.0,
        ["ryzen z1"] = 17.5, ["ryzen z1 extreme"] = 24.5, ["ryzen z2 go"] = 16.5, ["ryzen z2 extreme"] = 28.5,
        ["ryzen ai 7 350"] = 26.5, ["ryzen ai 9 365"] = 31.0, ["ryzen ai 9 hx 370"] = 36.0, ["ryzen ai max+ 395"] = 62.0, ["ryzen ai max 395"] = 62.0,
    };
}
