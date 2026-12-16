using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// My PC in the web UI: reads hardware, upscalers, displays and Windows switches off the UI thread and pushes "hardware".
/// </summary>
internal static class HardwareFeed
{
    sealed record DisplayMeta(List<DisplayMode> Modes, DisplayMode? Current, List<string> Profiles, string? DefaultProfile);

    static HardwareSnapshot? _last;
    static CancellationTokenSource? _cts;
    static readonly Dictionary<string, int?> Brightness = new(StringComparer.OrdinalIgnoreCase);
    static readonly Dictionary<string, DisplayMeta> DisplayCache = new(StringComparer.OrdinalIgnoreCase);

    public static void Register()
    {
        WebBridge.On("hw.refresh", async _ => { await RefreshAsync(); return null; });

        WebBridge.On("hw.setHdr", async a =>
        {
            var gdi = WebBridge.Str(a, "gdi");
            bool on = WebBridge.Bool(a, "on");
            var d = _last?.Displays.FirstOrDefault(x => x.GdiName == gdi);
            if (d is null) return null;
            try
            {
                await Task.Run(() => DisplaySettings.SetHdr(d, on));
                await Task.Delay(1400);
                _ = RefreshAsync();
                return new JsonObject { ["ok"] = true };
            }
            catch (Exception ex)
            {
                App.Window?.ShowError(L.T("Could not change HDR"), ex.Message, ex);
                _ = RefreshAsync();
                return new JsonObject { ["ok"] = false };
            }
        });

        WebBridge.On("hw.setBrightness", async a =>
        {
            var gdi = WebBridge.Str(a, "gdi");
            int pct = (int)Math.Clamp(WebBridge.Num(a, "value"), 0, 100);
            var d = _last?.Displays.FirstOrDefault(x => x.GdiName == gdi);
            if (d is null) return;
            try
            {
                bool ok = await Task.Run(() => DisplaySettings.SetBrightness(d, pct));
                if (ok) Brightness[gdi] = pct;
                else App.Window?.ShowError(L.T("Could not change the brightness"), L.T("The display did not accept the new value."));
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the brightness"), ex.Message, ex); }
        });

        WebBridge.On("hw.setColorProfile", async a =>
        {
            var gdi = WebBridge.Str(a, "gdi");
            var path = WebBridge.Str(a, "path");
            var d = _last?.Displays.FirstOrDefault(x => x.GdiName == gdi);
            if (d is null || string.IsNullOrEmpty(path)) return;
            try
            {
                var updated = await Task.Run(() =>
                {
                    DisplaySettings.SetColorProfile(d, path);
                    var (profiles, def) = DisplaySettings.ColorProfiles(d);
                    return (profiles, def);
                });
                if (DisplayCache.TryGetValue(d.GdiName, out var old))
                    DisplayCache[d.GdiName] = old with { Profiles = updated.profiles, DefaultProfile = updated.def };
                App.Window?.ShowSuccess(L.F("{0} is now the colour profile of {1}.", Path.GetFileNameWithoutExtension(path), d.Name));
                Push();
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the colour profile"), ex.Message, ex); }
        });

        WebBridge.On("hw.setMode", async a =>
        {
            var gdi = WebBridge.Str(a, "gdi");
            int w = (int)WebBridge.Num(a, "w"), h = (int)WebBridge.Num(a, "h"), hz = (int)WebBridge.Num(a, "hz");
            var before = DisplaySettings.Current(gdi);
            var wanted = new DisplayMode(w, h, hz);
            if (before is null || before == wanted) return new JsonObject { ["ok"] = false };
            try
            {
                await Task.Run(() => DisplaySettings.SetMode(gdi, wanted));
                return new JsonObject
                {
                    ["ok"] = true,
                    ["before"] = new JsonObject { ["w"] = before.Width, ["h"] = before.Height, ["hz"] = before.Hz },
                    ["wanted"] = new JsonObject { ["w"] = wanted.Width, ["h"] = wanted.Height, ["hz"] = wanted.Hz },
                };
            }
            catch (Exception ex)
            {
                App.Window?.ShowError(L.T("Could not change the display mode"), ex.Message, ex);
                _ = RefreshAsync();
                return new JsonObject { ["ok"] = false };
            }
        });

        WebBridge.On("hw.revertMode", async a =>
        {
            var gdi = WebBridge.Str(a, "gdi");
            int w = (int)WebBridge.Num(a, "w"), h = (int)WebBridge.Num(a, "h"), hz = (int)WebBridge.Num(a, "hz");
            try { await Task.Run(() => DisplaySettings.SetMode(gdi, new DisplayMode(w, h, hz))); }
            catch (Exception ex) { App.Window?.ShowError(L.T("Could not put the previous mode back"), ex.Message, ex); }
            _ = RefreshAsync();
        });

        WebBridge.On("hw.setHags", async a =>
        {
            bool on = WebBridge.Bool(a, "on");
            bool admin = Elevation.IsAdmin;
            try
            {
                bool done = await Task.Run(() => DisplaySettings.SetHardwareScheduling(on, admin));
                if (done) App.Window?.ShowInfo(L.T("Saved. Restart Windows to apply the GPU scheduling change."));
                Push();
                return new JsonObject { ["ok"] = done };
            }
            catch (Exception ex)
            {
                App.Window?.ShowError(L.F("Could not change {0}", L.T("Hardware-accelerated GPU scheduling")), ex.Message, ex);
                Push();
                return new JsonObject { ["ok"] = false };
            }
        });

        WebBridge.On("hw.openUri", a =>
        {
            var uri = WebBridge.Str(a, "uri");
            if (!string.IsNullOrEmpty(uri)) Ui.Open(uri);
        });
    }

    public static void Shown() => _ = RefreshAsync();

    public static async Task RefreshAsync()
    {
        var oldCts = _cts;
        var cts = _cts = new CancellationTokenSource();
        if (oldCts is not null) { try { oldCts.Cancel(); oldCts.Dispose(); } catch { } }
        var ct = cts.Token;
        try
        {
            var (hw, meta) = await Task.Run(() =>
            {
                var snap = HardwareInfo.Read();
                var map = new Dictionary<string, DisplayMeta>(StringComparer.OrdinalIgnoreCase);
                foreach (var d in snap.Displays)
                {
                    if (string.IsNullOrEmpty(d.GdiName)) continue;
                    var modes = DisplaySettings.Modes(d.GdiName);
                    var current = DisplaySettings.Current(d.GdiName);
                    var (profiles, def) = DisplaySettings.ColorProfiles(d);
                    map[d.GdiName] = new DisplayMeta(modes, current, profiles, def);
                }
                return (snap, map);
            }, ct);
            if (ct.IsCancellationRequested) return;
            DisplayCache.Clear();
            foreach (var kv in meta) DisplayCache[kv.Key] = kv.Value;
            _last = hw;
            Push();
            _ = ReadExtrasAsync(hw, ct);
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            Log.Error("Web hardware read failed", ex);
            App.Window?.ShowError(L.T("Could not read the hardware"), ex.Message, ex);
        }
    }

    static async Task ReadExtrasAsync(HardwareSnapshot hw, CancellationToken ct)
    {
        try
        {
            bool updatedTech = await Task.Run(() => TechVersions.RefreshAsync(ct: ct), ct);
            if (updatedTech && !ct.IsCancellationRequested) Push();

            foreach (var d in hw.Displays)
            {
                if (string.IsNullOrEmpty(d.GdiName) || ct.IsCancellationRequested) continue;
                int? v = null;
                try { v = await Task.Run(() => DisplaySettings.Brightness(d), ct); }
                catch { }
                Brightness[d.GdiName] = v;
            }
            if (!ct.IsCancellationRequested) Push();
        }
        catch (OperationCanceledException) { }
    }

    public static void Push(bool force = false)
    {
        if (_last is not { } hw) return;
        using var __perf = UiPerf.Scope("HardwareFeed.Push");
        WebFeeds.Send("hardware", Build(hw), force);
    }

    static JsonObject Build(HardwareSnapshot hw)
    {
        var firstGpu = hw.Gpus.FirstOrDefault();
        var subtitle = string.Join("  ·  ", new[]
        {
            firstGpu?.Name,
            hw.Cpu.Name,
            hw.Memory.TotalBytes > 0 ? $"{HardwareInfo.FormatBytes(hw.Memory.TotalBytes)} RAM" : null,
        }.Where(s => !string.IsNullOrWhiteSpace(s)));

        var gpus = new JsonArray();
        foreach (var g in hw.Gpus)
        {
            var techs = new JsonArray();
            foreach (var t in g.Techs)
            {
                techs.Add((JsonNode)new JsonObject
                {
                    ["kind"] = t.Kind switch
                    {
                        GpuTechKind.Upscaling => L.T("Upscaling"),
                        GpuTechKind.FrameGeneration => L.T("Frame generation"),
                        GpuTechKind.RayReconstruction => L.T("Ray reconstruction"),
                        _ => L.T("Latency"),
                    },
                    ["kindKey"] = t.Kind.ToString(),
                    ["name"] = t.Name,
                    ["version"] = t.Version,
                    ["native"] = t.Native,
                    ["how"] = t.Native ? L.T("Native") : L.T("Through OptiScaler"),
                    ["note"] = t.Note.Length > 0 ? L.T(t.Note) : "",
                });
            }
            gpus.Add((JsonNode)new JsonObject
            {
                ["name"] = g.Name,
                ["vendor"] = g.Vendor switch { GpuVendor.Nvidia => "Nvidia", GpuVendor.Amd => "AMD", GpuVendor.Intel => "Intel", _ => L.T("Other") },
                ["vram"] = g.VramBytes > 0 ? HardwareInfo.FormatBytes(g.VramBytes) : L.T("Unknown"),
                ["driver"] = g.DriverVersion,
                ["driverDate"] = g.DriverDate?.ToString("yyyy-MM-dd") ?? L.T("Unknown"),
                ["techs"] = techs,
            });
        }

        var m = hw.Memory;
        var mem = new JsonObject
        {
            ["total"] = m.TotalBytes > 0 ? HardwareInfo.FormatBytes(m.TotalBytes) : L.T("Unknown"),
            ["used"] = m.TotalBytes > 0 ? HardwareInfo.FormatBytes(m.TotalBytes - m.AvailableBytes) : "",
            ["ratio"] = m.TotalBytes > 0 ? (double)(m.TotalBytes - m.AvailableBytes) / m.TotalBytes : 0,
            ["modules"] = m.Modules.Count > 0 ? string.Join(" + ", m.Modules.GroupBy(x => x.SizeBytes).Select(g => $"{g.Count()} × {HardwareInfo.FormatBytes(g.Key)}")) : "",
            ["type"] = m.Modules.Select(x => x.Type).FirstOrDefault(t => t.Length > 0) ?? (m.Modules.Count > 0 ? L.T("Unknown") : ""),
            ["speed"] = m.Modules.Count > 0 ? (m.Modules.Max(x => x.SpeedMts) is > 0 and var sp ? $"{sp} MT/s" : L.T("Unknown")) : "",
            ["part"] = m.Modules.Count > 0 ? string.Join(", ", m.Modules.Select(x => $"{x.Manufacturer} {x.PartNumber}".Trim()).Where(s => s.Length > 0).Distinct()) : "",
        };

        var drives = new JsonArray();
        foreach (var d in hw.Drives)
        {
            drives.Add((JsonNode)new JsonObject
            {
                ["title"] = $"{d.Name}  {d.Label}".Trim(),
                ["detail"] = L.F("{0} free of {1}", HardwareInfo.FormatBytes(d.FreeBytes), HardwareInfo.FormatBytes(d.TotalBytes)) + $"  ·  {d.Format}",
                ["ratio"] = d.TotalBytes == 0 ? 0 : (double)(d.TotalBytes - d.FreeBytes) / d.TotalBytes,
            });
        }

        var displays = new JsonArray();
        foreach (var d in hw.Displays)
        {
            DisplayCache.TryGetValue(d.GdiName ?? "", out var dm);
            var modes = dm?.Modes ?? [];
            var current = dm?.Current;
            var sizesArr = new JsonArray();
            foreach (var sz in modes.Select(x => (x.Width, x.Height)).Distinct())
            {
                var rates = new JsonArray();
                foreach (var hz in modes.Where(x => x.Width == sz.Width && x.Height == sz.Height).Select(x => x.Hz).Distinct().OrderByDescending(h => h))
                    rates.Add((JsonNode)hz);
                sizesArr.Add((JsonNode)new JsonObject { ["w"] = sz.Width, ["h"] = sz.Height, ["rates"] = rates });
            }

            var profiles = dm?.Profiles ?? [];
            var def = dm?.DefaultProfile;
            var profArr = new JsonArray();
            foreach (var p in profiles)
                profArr.Add((JsonNode)new JsonObject { ["path"] = p, ["name"] = Path.GetFileNameWithoutExtension(p) });

            int? bVal = null;
            bool hasBright = !string.IsNullOrEmpty(d.GdiName) && Brightness.TryGetValue(d.GdiName, out bVal);
            displays.Add((JsonNode)new JsonObject
            {
                ["name"] = d.Name,
                ["gdi"] = d.GdiName,
                ["primary"] = d.Primary,
                ["summary"] = $"{d.Width} × {d.Height}  ·  {d.RefreshHz:0.##} Hz  ·  {(d.HdrOn ? L.T("HDR on") : d.HdrSupported ? L.T("HDR off (supported)") : "SDR")}",
                ["hdrSupported"] = d.HdrSupported,
                ["hdrOn"] = d.HdrOn,
                ["internal"] = d.Internal,
                ["currentW"] = current?.Width ?? d.Width,
                ["currentH"] = current?.Height ?? d.Height,
                ["currentHz"] = current?.Hz ?? (int)Math.Round(d.RefreshHz),
                ["modes"] = sizesArr,
                ["brightnessReady"] = hasBright,
                ["brightness"] = bVal,
                ["colorProfiles"] = profArr,
                ["colorDefault"] = def,
                ["colorDefaultName"] = def is not null ? Path.GetFileNameWithoutExtension(def) : L.T("None (Windows default)"),
            });
        }

        return new JsonObject
        {
            ["machineName"] = string.IsNullOrWhiteSpace(Environment.MachineName) ? L.T("My PC") : Environment.MachineName,
            ["subtitle"] = subtitle,
            ["gpus"] = gpus,
            ["cpu"] = new JsonObject
            {
                ["name"] = hw.Cpu.Name,
                ["cores"] = hw.Cpu.Cores > 0 ? hw.Cpu.Cores.ToString() : L.T("Unknown"),
                ["threads"] = hw.Cpu.Threads.ToString(),
            },
            ["memory"] = mem,
            ["system"] = new JsonObject
            {
                ["windows"] = L.F("{0}  (build {1})", hw.System.Os, hw.System.Build),
                ["board"] = hw.System.Board.Length > 0 ? hw.System.Board : L.T("Unknown"),
                ["bios"] = hw.System.Bios.Length > 0 ? hw.System.Bios : L.T("Unknown"),
            },
            ["drives"] = drives,
            ["displays"] = displays,
            ["switches"] = new JsonObject
            {
                ["hags"] = DisplaySettings.HardwareScheduling,
                ["gameMode"] = DisplaySettings.GameMode,
                ["windowedOpt"] = DisplaySettings.WindowedOptimizations,
                ["autoHdr"] = DisplaySettings.AutoHdr,
            },
        };
    }
}
