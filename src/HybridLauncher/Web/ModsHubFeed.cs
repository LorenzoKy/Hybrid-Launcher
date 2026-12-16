using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Core.Ini;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Mods;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// Standalone Mods Hub section (sidebar, right after Library):
///  1. Library Mods: full database of installed mods with animated covers, non-flooding conflicts, and quick uninstall
///  2. Tracked &amp; Releases: standalone per-game update tracker (ReShade, RenoDX, Luma, DXVK/VKD3D) + full Release Notes &amp; version catalog
///  3. Batch Manager: guided 3-step multi-mod batch installer &amp; uninstaller
/// </summary>
internal static class ModsHubFeed
{
    static CancellationTokenSource? _batchCts;
    static bool _running;

    public static void Register()
    {
        WebBridge.On("modsHub.load", _ => LoadAsync());
        WebBridge.On("modsHub.catalog", a => CatalogAsync(WebBridge.Str(a, "family"), WebBridge.Bool(a, "force")));
        WebBridge.On("modsHub.toggleTrack", async a =>
        {
            var id = WebBridge.Str(a, "id");
            var kind = WebBridge.Str(a, "kind");
            bool on = WebBridge.Bool(a, "on");
            if (AppState.FindAny(id) is not { } game) return (JsonNode)new JsonObject { ["ok"] = false };
            await ModUpdates.SetFollowedAsync(AppState.Settings, game, kind, on, CancellationToken.None);
            SettingsStore.Save();
            return (JsonNode)new JsonObject { ["ok"] = true };
        });
        WebBridge.On("modsHub.toggleGlobalTrack", async a =>
        {
            var kind = WebBridge.Str(a, "kind");
            bool on = WebBridge.Bool(a, "on");
            if (kind is "opti-nightly" or "opti-stable")
            {
                await OptiUpdates.SetFollowedAsync(AppState.Settings, kind == "opti-nightly" ? "nightly" : "stable", on, CancellationToken.None);
            }
            else if (kind.StartsWith("opti-fork:", StringComparison.OrdinalIgnoreCase))
            {
                var repo = kind["opti-fork:".Length..];
                await OptiUpdates.SetFollowedAsync(AppState.Settings, OptiUpdates.Key(OptiChannel.Fork, repo), on, CancellationToken.None);
            }
            else if (kind is "reshade" or "dxvk" or "dxvk-gplasync" or "vkd3d")
            {
                await ModUpdates.SetGlobalFollowedAsync(AppState.Settings, kind, on, CancellationToken.None);
            }
            else
            {
                return (JsonNode)new JsonObject { ["ok"] = false };
            }
            SettingsStore.Save();
            return (JsonNode)new JsonObject { ["ok"] = true };
        });
        WebBridge.On("modsHub.batchInstall", a =>
        {
            var ids = (a["ids"] as JsonArray)?.Select(x => x?.GetValue<string>() ?? "").Where(x => x.Length > 0).ToList() ?? [];
            var mods = (a["mods"] as JsonArray)?.Select(x => x?.GetValue<string>() ?? "").Where(x => x.Length > 0).ToList() ?? ["opti"];
            var channel = WebBridge.Str(a, "channel");
            if (string.IsNullOrEmpty(channel)) channel = "Nightly";
            _ = RunBatchInstallAsync(ids, mods, channel);
            return Task.FromResult<JsonNode?>(new JsonObject { ["started"] = ids.Count });
        });
        WebBridge.On("modsHub.batchUninstall", a =>
        {
            var ids = (a["ids"] as JsonArray)?.Select(x => x?.GetValue<string>() ?? "").Where(x => x.Length > 0).ToList() ?? [];
            var mods = (a["mods"] as JsonArray)?.Select(x => x?.GetValue<string>() ?? "").Where(x => x.Length > 0).ToList() ?? [];
            _ = RunBatchUninstallAsync(ids, mods);
            return Task.FromResult<JsonNode?>(new JsonObject { ["started"] = ids.Count });
        });
        WebBridge.On("modsHub.uninstallOne", async a =>
        {
            var id = WebBridge.Str(a, "id");
            var modKey = WebBridge.Str(a, "mod");
            var (ok, text) = await Task.Run(() => UninstallMod(id, modKey));
            LibraryFeed.Push();
            return (JsonNode)new JsonObject { ["ok"] = ok, ["text"] = text };
        });
        WebBridge.On("modsHub.updateOne", async a =>
        {
            var id = WebBridge.Str(a, "id");
            var modKey = WebBridge.Str(a, "mod");
            var (ok, text) = await UpdateSingleModAsync(id, modKey, CancellationToken.None);
            LibraryFeed.Push();
            return (JsonNode)new JsonObject { ["ok"] = ok, ["text"] = text };
        });
        WebBridge.On("modsHub.updateAll", a =>
        {
            var items = new List<(string GameId, string ModKey)>();
            if (a["items"] is JsonArray arr)
            {
                foreach (var n in arr)
                {
                    if (n is JsonObject o)
                    {
                        var gid = o["gameId"]?.GetValue<string>() ?? "";
                        var mk = o["modKey"]?.GetValue<string>() ?? "";
                        if (gid.Length > 0 && mk.Length > 0) items.Add((gid, mk));
                    }
                }
            }
            _ = RunUpdateAllAsync(items);
            return Task.FromResult<JsonNode?>(new JsonObject { ["started"] = items.Count });
        });
        WebBridge.On("modsHub.cancel", _ => { _batchCts?.Cancel(); });
        WebBridge.On("modsHub.openGame", a =>
        {
            var id = WebBridge.Str(a, "id");
            var tab = WebBridge.Str(a, "tab");
            if (!string.IsNullOrEmpty(id) && App.Window is { } w)
            {
                if (!string.IsNullOrEmpty(tab)) AppState.Settings.GameTab = tab;
                w.OpenGameFromWeb(id);
            }
        });
        WebBridge.On("modsHub.openUrl", a =>
        {
            var url = WebBridge.Str(a, "url");
            if (!string.IsNullOrEmpty(url)) Ui.Open(url);
        });
        WebBridge.On("modsHub.openFolder", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (AppState.FindAny(id) is not { } g) return;
            var gs = AppState.Settings.For(g.Id);
            var dir = GameScanner.TargetDir(g, gs) ?? g.InstallDir;
            if (!string.IsNullOrEmpty(dir)) GameLauncher.OpenFolder(dir);
        });
        WebBridge.On("modsHub.installRelease", async a =>
        {
            var gameId = WebBridge.Str(a, "gameId");
            var sectionId = WebBridge.Str(a, "sectionId");
            var version = WebBridge.Str(a, "version");
            var (ok, text) = await InstallSpecificReleaseAsync(gameId, sectionId, version, CancellationToken.None);
            LibraryFeed.Push();
            return (JsonNode)new JsonObject { ["ok"] = ok, ["text"] = text };
        });
        WebBridge.On("modsHub.setSkipUninstallConfirm", a =>
        {
            AppState.Settings.SkipModUninstallConfirm = WebBridge.Bool(a, "on");
            SettingsStore.Save();
            return Task.FromResult<JsonNode?>(new JsonObject { ["ok"] = true, ["skipUninstallConfirm"] = AppState.Settings.SkipModUninstallConfirm });
        });
    }

    static string CoverUrl(string id)
    {
        var own = AppState.Settings.Games.TryGetValue(id, out var gs) ? gs.CustomCover : null;
        var art = ArtOverrides.Get(id, ArtKind.Cover);
        var path = art ?? own;
        string ver = "";
        if (path is not null)
        {
            ver = ((uint)HashCode.Combine(own, art)).ToString("x");
            if (path.EndsWith(".webm", StringComparison.OrdinalIgnoreCase)) ver += ".webm";
        }
        return WebFiles.HeroOrVideoUrl("cover", id, path, ver);
    }

    static async Task<JsonNode?> LoadAsync()
    {
        return await Task.Run(() =>
        {
            var installed = AppState.Games.Where(g => !g.NotInstalled && !g.Installing).OrderBy(g => g.Title, StringComparer.OrdinalIgnoreCase).ToList();
            var gamesArr = new JsonArray();
            var conflictsArr = new JsonArray();
            int moddedGames = 0;
            int totalMods = 0;
            int optiCount = 0;
            int conflictGames = 0;
            int trackedCount = 0;
            var familyCounts = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var gpuVendor = HardwareInfo.Gpus().FirstOrDefault()?.Vendor ?? GpuVendor.Other;

            foreach (var g in installed)
            {
                var settings = AppState.Settings.For(g.Id);
                var dir = GameScanner.TargetDir(g, settings);
                var tags = InstalledMods.Find(g, settings);
                var modsArr = new JsonArray();
                bool hasOpti = false;
                string optiVer = "";
                foreach (var m in tags)
                {
                    if (m.Key == "opti") { hasOpti = true; optiVer = m.Version ?? ""; }
                    familyCounts[m.Name] = familyCounts.GetValueOrDefault(m.Name) + 1;
                    modsArr.Add((JsonNode)new JsonObject
                    {
                        ["key"] = m.Key,
                        ["short"] = m.Short,
                        ["name"] = m.Name,
                        ["version"] = m.Version ?? "",
                        ["detail"] = m.Detail,
                        ["tab"] = m.Tab,
                        ["color"] = WebTheme.Css(m.Color),
                        ["removable"] = m.Key is "opti" or "rs" or "rdx" or "dxvk",
                    });
                }
                if (settings.Luma is { } luma)
                {
                    familyCounts["Luma"] = familyCounts.GetValueOrDefault("Luma") + 1;
                    modsArr.Add((JsonNode)new JsonObject
                    {
                        ["key"] = "luma",
                        ["short"] = "Luma",
                        ["name"] = "Luma",
                        ["version"] = luma.Release?.Replace("latest-", "build ") ?? luma.Mod,
                        ["detail"] = L.F("Luma {0} is installed", luma.Mod),
                        ["tab"] = "mods/luma",
                        ["color"] = "#FF6B8A",
                        ["removable"] = true,
                    });
                }

                if (modsArr.Count > 0) moddedGames++;
                totalMods += modsArr.Count;
                if (hasOpti) optiCount++;

                var mn = settings.ModNotify;
                bool tRdx = mn?.RenoDx == true, tLuma = mn?.Luma == true;
                trackedCount += (tRdx ? 1 : 0) + (tLuma ? 1 : 0);

                var gameConflicts = new JsonArray();
                if (dir is not null)
                {
                    try
                    {
                        var problems = ModCheck.Run(settings, dir).Where(p => !settings.DismissedModProblems.Contains(p.Id)).ToList();
                        if (problems.Count > 0) conflictGames++;
                        foreach (var p in problems)
                        {
                            gameConflicts.Add((JsonNode)new JsonObject
                            {
                                ["id"] = p.Id,
                                ["title"] = p.Title,
                                ["detail"] = p.Detail,
                                ["tab"] = p.Tab ?? "mods",
                            });
                            conflictsArr.Add((JsonNode)new JsonObject
                            {
                                ["gameId"] = g.Id,
                                ["gameTitle"] = g.Title,
                                ["id"] = p.Id,
                                ["title"] = p.Title,
                                ["detail"] = p.Detail,
                                ["tab"] = p.Tab ?? "mods",
                            });
                        }
                    }
                    catch { }
                }

                var opt = settings.Setup ?? new OptiSetupOptions();
                var dll = string.IsNullOrWhiteSpace(opt.DllName) ? "dxgi.dll" : opt.DllName;
                var ruleParts = new List<string> { dll };
                if (gpuVendor == GpuVendor.Nvidia) ruleParts.Add("Nvidia");
                else
                {
                    ruleParts.Add(gpuVendor == GpuVendor.Amd ? "AMD" : gpuVendor == GpuVendor.Intel ? "Intel" : "Auto GPU");
                    if (opt.Spoofing) ruleParts.Add("Spoofing");
                    if (opt.OptiPatcher) ruleParts.Add("OptiPatcher");
                }

                gamesArr.Add((JsonNode)new JsonObject
                {
                    ["id"] = g.Id,
                    ["title"] = g.Title,
                    ["storeLabel"] = g.StoreLabel,
                    ["cover"] = CoverUrl(g.Id),
                    ["canInstall"] = dir is not null,
                    ["hasOpti"] = hasOpti,
                    ["optiVersion"] = optiVer,
                    ["dll"] = settings.Install?.DllName ?? dll,
                    ["rule"] = string.Join(" · ", ruleParts),
                    ["mods"] = modsArr,
                    ["conflicts"] = gameConflicts,
                    ["tracked"] = new JsonObject
                    {
                        ["renodx"] = tRdx,
                        ["luma"] = tLuma,
                    },
                });
            }

            trackedCount += ModUpdates.FollowedGlobalCount(AppState.Settings)
                + (OptiUpdates.IsFollowed(AppState.Settings, "nightly") ? 1 : 0)
                + (OptiUpdates.IsFollowed(AppState.Settings, "stable") ? 1 : 0);

            var familiesArr = new JsonArray();
            foreach (var kv in familyCounts.OrderByDescending(k => k.Value))
                familiesArr.Add((JsonNode)new JsonObject { ["name"] = kv.Key, ["count"] = kv.Value });

            return (JsonNode)new JsonObject
            {
                ["running"] = _running,
                ["skipUninstallConfirm"] = AppState.Settings.SkipModUninstallConfirm,
                ["summary"] = new JsonObject
                {
                    ["totalGames"] = installed.Count,
                    ["moddedGames"] = moddedGames,
                    ["totalMods"] = totalMods,
                    ["optiCount"] = optiCount,
                    ["trackedCount"] = trackedCount,
                    ["conflictCount"] = conflictsArr.Count,
                    ["conflictGames"] = conflictGames,
                    ["families"] = familiesArr,
                },
                ["conflicts"] = conflictsArr,
                ["games"] = gamesArr,
            };
        });
    }

    static string CleanNotes(string? raw)
    {
        if (string.IsNullOrWhiteSpace(raw)) return "";
        var s = raw.Replace("\r\n", "\n").Trim();
        s = Regex.Replace(s, @"!\[[^\]]*\]\([^)]*\)", "");
        s = Regex.Replace(s, @"\[([^\]]+)\]\([^)]*\)", "$1");
        s = Regex.Replace(s, @"\n{3,}", "\n\n");
        return s.Trim();
    }

    /// <summary>Loads tracked standalone mods status + ALL mod families and their recent releases in dedicated sections.</summary>
    static async Task<JsonNode?> CatalogAsync(string _, bool force)
    {
        try
        {
            var ct = CancellationToken.None;
            var installedGames = AppState.Games.Where(g => !g.NotInstalled && !g.Installing).OrderBy(g => g.Title, StringComparer.OrdinalIgnoreCase).ToList();

            // Fetch ALL mod families in parallel (cached 6-12h unless force=true), including known/user OptiScaler forks
            var forks = OptiForks.All(AppState.Settings).ToList();
            var optiNightlyTask = SafeList(() => OptiReleases.GetAsync(OptiChannel.Nightly, force: force, ct: ct));
            var optiStableTask = SafeList(() => OptiReleases.GetAsync(OptiChannel.Stable, force: force, ct: ct));
            var forkTasks = forks.Select(fk => (Fork: fk, Task: SafeList(() => OptiReleases.GetForkAsync(fk.Repo, force: force, ct: ct)))).ToList();
            var rsTask = SafeList(() => ReShade.GetVersionsAsync(force: force, ct: ct));
            var dxvkTask = SafeList(() => Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, force: force, ct: ct));
            var gplTask = SafeList(() => Dxvk.GetReleasesAsync(DxvkFlavor.GplAsync, force: force, ct: ct));
            var vkd3dTask = SafeList(() => Dxvk.GetReleasesAsync(DxvkFlavor.Vkd3d, force: force, ct: ct));
            var lumaBuildsTask = SafeList(() => Luma.GetBuildsAsync(force: force, ct: ct));
            var renoTask = SafeList(() => RenoDx.GetModsAsync(force: force, ct: ct));

            await Task.WhenAll(
                new Task[] { optiNightlyTask, optiStableTask, rsTask, dxvkTask, gplTask, vkd3dTask, lumaBuildsTask, renoTask }
                    .Concat(forkTasks.Select(x => (Task)x.Task)));

            var optiNightly = optiNightlyTask.Result;
            var optiStable = optiStableTask.Result;
            var rsVers = rsTask.Result;
            var dxvkRels = dxvkTask.Result;
            var gplRels = gplTask.Result;
            var vkd3dRels = vkd3dTask.Result;
            var lumaBuilds = lumaBuildsTask.Result;
            var renoMods = renoTask.Result;

            // Count games using each mod family + build tracked standalone mods watchlist + library-wide available updates
            int useOptiNightly = 0, useOptiStable = 0, useRs = 0, useLuma = 0, useDxvk = 0, useGpl = 0, useVkd3d = 0, useReno = 0;
            var forkUsage = new Dictionary<string, int>(StringComparer.OrdinalIgnoreCase);
            var trackedRows = new JsonArray();
            var updatesArr = new JsonArray();
            foreach (var g in installedGames)
            {
                var gs = AppState.Settings.For(g.Id);
                var dir = GameScanner.TargetDir(g, gs);
                var cover = CoverUrl(g.Id);
                if (gs.Install is { } instM)
                {
                    if (instM.Channel == OptiChannel.Stable) useOptiStable++;
                    else if (instM.Channel == OptiChannel.Nightly) useOptiNightly++;
                    else if (instM.Channel == OptiChannel.Fork && !string.IsNullOrWhiteSpace(instM.Source))
                        forkUsage[instM.Source] = forkUsage.GetValueOrDefault(instM.Source) + 1;
                }
                else if (dir is not null && OptiDetector.Detect(dir) is not null)
                {
                    useOptiNightly++;
                }
                if (!string.IsNullOrEmpty(gs.ReShade.Placed) || (dir is not null && ReShade.Detect(dir) is not null)) useRs++;
                if (gs.Luma is not null) useLuma++;
                if (gs.RenoDxFiles.Count > 0 || (dir is not null && RenoDx.Installed(dir).Count > 0)) useReno++;
                if (gs.Dxvk is { } dx)
                {
                    if (dx.Flavor == DxvkFlavor.Vkd3d) useVkd3d++;
                    else if (dx.Flavor == DxvkFlavor.GplAsync) useGpl++;
                    else useDxvk++;
                }

                // Check for 1-click updatable installed mods across ALL games (OptiScaler, ReShade, DXVK/VKD3D)
                if (dir is not null)
                {
                    if (gs.Install is { } m && (m.Channel == OptiChannel.Stable || m.Channel == OptiChannel.Nightly))
                    {
                        var relList = m.Channel == OptiChannel.Nightly ? optiNightly : optiStable;
                        if (OptiUpdates.NewerThan(m, relList) is { } newer)
                        {
                            updatesArr.Add((JsonNode)new JsonObject
                            {
                                ["gameId"] = g.Id, ["gameTitle"] = g.Title, ["cover"] = cover,
                                ["modKey"] = "opti", ["modName"] = $"OptiScaler ({m.Channel})",
                                ["installed"] = m.Tag, ["latest"] = newer.Tag,
                                ["color"] = m.Channel == OptiChannel.Nightly ? "#A78BFA" : "#3FB950",
                                ["tab"] = "opti",
                            });
                        }
                    }
                    if (!string.IsNullOrEmpty(gs.ReShade.Placed) || ReShade.Detect(dir) is not null)
                    {
                        var instRs = ReShade.Detect(dir)?.Version ?? gs.ReShade.InstallerVersion;
                        var latestRs = rsVers.FirstOrDefault() ?? "";
                        if (!string.IsNullOrEmpty(instRs) && !string.IsNullOrEmpty(latestRs) && ModUpdates.IsReShadeNewer(instRs, latestRs))
                        {
                            updatesArr.Add((JsonNode)new JsonObject
                            {
                                ["gameId"] = g.Id, ["gameTitle"] = g.Title, ["cover"] = cover,
                                ["modKey"] = "rs", ["modName"] = "ReShade",
                                ["installed"] = instRs, ["latest"] = latestRs,
                                ["color"] = "#F2A13C", ["tab"] = "mods/reshade",
                            });
                        }
                    }
                    if (gs.Dxvk is { Version.Length: > 0 } dxInst)
                    {
                        var dxRels = dxInst.Flavor == DxvkFlavor.Vkd3d ? vkd3dRels : dxInst.Flavor == DxvkFlavor.GplAsync ? gplRels : dxvkRels;
                        if (dxRels.FirstOrDefault() is { } topDx && ModUpdates.IsDxvkNewer(dxInst.Version, topDx.Version))
                        {
                            updatesArr.Add((JsonNode)new JsonObject
                            {
                                ["gameId"] = g.Id, ["gameTitle"] = g.Title, ["cover"] = cover,
                                ["modKey"] = "dxvk", ["modName"] = Dxvk.Name(dxInst.Flavor),
                                ["installed"] = dxInst.Version, ["latest"] = topDx.Version,
                                ["color"] = dxInst.Flavor == DxvkFlavor.Vkd3d ? "#9A7CFF" : "#E84A5F",
                                ["tab"] = dxInst.Flavor == DxvkFlavor.Vkd3d ? "mods/vkd3d" : "mods/dxvk",
                            });
                        }
                    }
                }

                var mn = gs.ModNotify;
                if (mn is null || !(mn.RenoDx || mn.Luma)) continue;

                if (mn.Luma)
                {
                    var inst = gs.Luma?.Release?.Replace("latest-", "build ") ?? L.T("Not installed");
                    var latestBuild = lumaBuilds.FirstOrDefault();
                    var latestTag = latestBuild?.Tag ?? "";
                    bool upd = gs.Luma?.Release is { Length: > 0 } ir && latestTag.Length > 0 && ModUpdates.IsLumaNewer(ir, latestTag);
                    trackedRows.Add((JsonNode)new JsonObject
                    {
                        ["gameId"] = g.Id, ["gameTitle"] = g.Title, ["cover"] = cover,
                        ["kind"] = ModUpdates.LumaKind, ["modName"] = gs.Luma is { Mod.Length: > 0 } lm ? $"Luma · {lm.Mod}" : "Luma",
                        ["installed"] = inst, ["latest"] = latestTag.Length > 0 ? latestTag.Replace("latest-", "build ") : "—",
                        ["updateAvailable"] = upd, ["date"] = latestBuild is not null ? latestBuild.Published.ToString("d MMM yyyy") : "",
                        ["tab"] = "mods/luma", ["sectionId"] = "luma",
                    });
                }
                if (mn.RenoDx)
                {
                    var match = RenoDx.Match(renoMods, g.Title, null).FirstOrDefault()?.Mod;
                    var inst = gs.RenoDxFiles.Count > 0 ? string.Join(", ", gs.RenoDxFiles.Values.Take(1)) : L.T("Not installed");
                    trackedRows.Add((JsonNode)new JsonObject
                    {
                        ["gameId"] = g.Id, ["gameTitle"] = g.Title, ["cover"] = cover,
                        ["kind"] = ModUpdates.RenoDxKind, ["modName"] = match is not null ? $"RenoDX · {match.Name}" : "RenoDX",
                        ["installed"] = inst, ["latest"] = match?.Working == true ? L.T("Snapshot") : L.T("Wiki"),
                        ["updateAvailable"] = false, ["date"] = "", ["tab"] = "mods/renodx", ["sectionId"] = "renodx",
                    });
                }
            }

            bool IsGlobalTrackable(string id) => id is "opti-nightly" or "opti-stable" or "reshade" or "dxvk" or "dxvk-gplasync" or "vkd3d"
                || id.StartsWith("opti-fork:", StringComparison.OrdinalIgnoreCase);
            bool IsGlobalTracked(string id) => id switch
            {
                "opti-nightly" => OptiUpdates.IsFollowed(AppState.Settings, "nightly"),
                "opti-stable" => OptiUpdates.IsFollowed(AppState.Settings, "stable"),
                "reshade" => AppState.Settings.NotifyReShadeGlobal,
                "dxvk" => AppState.Settings.NotifyDxvk,
                "dxvk-gplasync" => AppState.Settings.NotifyDxvkGpl,
                "vkd3d" => AppState.Settings.NotifyVkd3d,
                _ when id.StartsWith("opti-fork:", StringComparison.OrdinalIgnoreCase) =>
                    OptiUpdates.IsFollowed(AppState.Settings, OptiUpdates.Key(OptiChannel.Fork, id["opti-fork:".Length..])),
                _ => false,
            };

            JsonObject MakeSection(string id, string name, string category, string color, string subtitle, string pageUrl, int usedCount, JsonArray releases)
            {
                var first = releases.Count > 0 ? releases[0] as JsonObject : null;
                return new JsonObject
                {
                    ["id"] = id,
                    ["name"] = name,
                    ["category"] = category,
                    ["color"] = color,
                    ["subtitle"] = subtitle,
                    ["pageUrl"] = pageUrl,
                    ["usedCount"] = usedCount,
                    ["globalTrackable"] = IsGlobalTrackable(id),
                    ["globalTracked"] = IsGlobalTracked(id),
                    ["latestVersion"] = first?["version"]?.GetValue<string>() ?? "—",
                    ["latestDate"] = first?["date"]?.GetValue<string>() ?? "",
                    ["releases"] = releases,
                };
            }

            var sections = new JsonArray();

            // 1. OptiScaler Nightly
            var optiNArr = new JsonArray();
            var optiNPage = OptiReleases.ReleasesPage(OptiChannel.Nightly);
            foreach (var r in optiNightly.Take(12))
                optiNArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = r.Tag, ["title"] = string.IsNullOrWhiteSpace(r.Title) ? r.Tag : r.Title,
                    ["date"] = r.Published.ToLocalTime().ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(r.Notes), ["url"] = string.IsNullOrEmpty(r.PageUrl) ? optiNPage : r.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("opti-nightly", "OptiScaler (Nightly)", "Upscaling & Frame Gen", "#A78BFA",
                "Latest development builds · optiscaler/OptiScaler-nightly", optiNPage, useOptiNightly, optiNArr));

            // 2. OptiScaler Stable
            var optiSArr = new JsonArray();
            var optiSPage = OptiReleases.ReleasesPage(OptiChannel.Stable);
            foreach (var r in optiStable.Take(12))
                optiSArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = r.Tag, ["title"] = string.IsNullOrWhiteSpace(r.Title) ? r.Tag : r.Title,
                    ["date"] = r.Published.ToLocalTime().ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(r.Notes), ["url"] = string.IsNullOrEmpty(r.PageUrl) ? optiSPage : r.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("opti-stable", "OptiScaler (Stable)", "Upscaling & Frame Gen", "#3FB950",
                "Official stable releases · optiscaler/OptiScaler", optiSPage, useOptiStable, optiSArr));

            // 2b. OptiScaler Community & User Forks
            foreach (var (fork, forkTask) in forkTasks)
            {
                var rels = forkTask.Result;
                var forkPage = OptiReleases.ForkPage(fork.Repo);
                var fkArr = new JsonArray();
                foreach (var r in rels.Take(10))
                    fkArr.Add((JsonNode)new JsonObject
                    {
                        ["version"] = r.Tag,
                        ["title"] = string.IsNullOrWhiteSpace(r.Title) ? r.Tag : r.Title,
                        ["date"] = r.Published.ToLocalTime().ToString("d MMM yyyy"),
                        ["notes"] = CleanNotes(r.Notes),
                        ["url"] = string.IsNullOrEmpty(r.PageUrl) ? forkPage : r.PageUrl,
                    });
                var used = forkUsage.GetValueOrDefault(fork.Repo);
                var fkName = string.IsNullOrWhiteSpace(fork.Name) ? fork.Repo : fork.Name;
                sections.Add((JsonNode)MakeSection($"opti-fork:{fork.Repo}", fkName, "OptiScaler Fork", "#38BDF8",
                    $"Community build · github.com/{fork.Repo}", forkPage, used, fkArr));
            }

            // 3. ReShade
            var rsArr = new JsonArray();
            const string rsPage = "https://reshade.me/releases";
            foreach (var v in rsVers.Take(12))
                rsArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = v, ["title"] = $"ReShade {v}", ["date"] = "",
                    ["notes"] = L.T("Official ReShade build (Standard & Full Add-on editions). Supports shaders, presets, and add-ons such as RenoDX and Luma."),
                    ["url"] = rsPage,
                });
            sections.Add((JsonNode)MakeSection("reshade", "ReShade", "Post-processing & Add-ons", "#F2A13C",
                "Official builds with full add-on support · reshade.me", rsPage, useRs, rsArr));

            // 4. Luma Framework
            var lumaArr = new JsonArray();
            const string lumaPage = "https://github.com/Filoppi/Luma-Framework/releases";
            foreach (var b in lumaBuilds.Take(12))
                lumaArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = b.Tag.Replace("latest-", "Build "),
                    ["title"] = string.IsNullOrWhiteSpace(b.Name) ? b.Tag : b.Name,
                    ["date"] = b.Published.ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(b.Notes) is { Length: > 0 } n ? n : L.F("Includes {0} per-game Luma add-on packages.", b.Assets.Count),
                    ["url"] = string.IsNullOrEmpty(b.PageUrl) ? lumaPage : b.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("luma", "Luma Framework", "HDR & Upscaling Add-ons", "#FF6B8A",
                "Per-game DirectX 11 HDR & upscaling builds · Filoppi/Luma-Framework", lumaPage, useLuma, lumaArr));

            // 5. DXVK
            var dxvkArr = new JsonArray();
            var dxvkPage = Dxvk.DxvkPage + "/releases";
            foreach (var r in dxvkRels.Take(12))
                dxvkArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = "v" + r.Version, ["title"] = $"DXVK {r.Version}",
                    ["date"] = r.Published.ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(r.Notes), ["url"] = string.IsNullOrEmpty(r.PageUrl) ? dxvkPage : r.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("dxvk", "DXVK", "D3D8–11 → Vulkan", "#E84A5F",
                "Vulkan-based translation layer for Direct3D 8/9/10/11 · doitsujin/dxvk", dxvkPage, useDxvk, dxvkArr));

            // 6. DXVK-gplasync
            var gplArr = new JsonArray();
            var gplPage = Dxvk.GplAsyncPage + "/-/releases";
            foreach (var r in gplRels.Take(10))
                gplArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = "v" + r.Version, ["title"] = $"DXVK-gplasync {r.Version}",
                    ["date"] = r.Published.ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(r.Notes), ["url"] = string.IsNullOrEmpty(r.PageUrl) ? gplPage : r.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("dxvk-gplasync", "DXVK-gplasync", "Async Shader Vulkan", "#D97757",
                "Async pipeline compilation fork of DXVK for lower shader stutter · Ph42oN/dxvk-gplasync", gplPage, useGpl, gplArr));

            // 7. VKD3D-Proton
            var vkd3dArr = new JsonArray();
            var vkd3dPage = Dxvk.Vkd3dPage + "/releases";
            foreach (var r in vkd3dRels.Take(12))
                vkd3dArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = "v" + r.Version, ["title"] = $"VKD3D-Proton {r.Version}",
                    ["date"] = r.Published.ToString("d MMM yyyy"),
                    ["notes"] = CleanNotes(r.Notes), ["url"] = string.IsNullOrEmpty(r.PageUrl) ? vkd3dPage : r.PageUrl,
                });
            sections.Add((JsonNode)MakeSection("vkd3d", "VKD3D-Proton", "D3D12 → Vulkan", "#9A7CFF",
                "Direct3D 12 to Vulkan translation layer · HansKristian-Work/vkd3d-proton", vkd3dPage, useVkd3d, vkd3dArr));

            // 8. RenoDX (matched games in library + top community mods)
            var renoArr = new JsonArray();
            var seenReno = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            foreach (var g in installedGames)
            {
                var match = RenoDx.Match(renoMods, g.Title, null).FirstOrDefault()?.Mod;
                if (match is null || !seenReno.Add(match.Name)) continue;
                renoArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = match.Working ? "Installed match" : "WIP match",
                    ["title"] = $"{match.Name} — {g.Title}",
                    ["date"] = match.Maintainer,
                    ["notes"] = string.IsNullOrWhiteSpace(match.Note) ? L.F("RenoDX HDR add-on maintained by {0}. Available for direct install in {1}'s Mods → RenoDX tab.", match.Maintainer, g.Title) : match.Note,
                    ["url"] = match.Snapshot(true)?.Url ?? match.Nexus?.Url ?? RenoDx.WikiPage,
                });
            }
            foreach (var m in renoMods.Where(x => x.Working && x.Snapshot(true) is not null).Take(12))
            {
                if (!seenReno.Add(m.Name)) continue;
                renoArr.Add((JsonNode)new JsonObject
                {
                    ["version"] = "Snapshot",
                    ["title"] = m.Name,
                    ["date"] = m.Maintainer,
                    ["notes"] = string.IsNullOrWhiteSpace(m.Note) ? L.F("Community RenoDX HDR add-on maintained by {0}.", m.Maintainer) : m.Note,
                    ["url"] = m.Snapshot(true)?.Url ?? m.Nexus?.Url ?? RenoDx.WikiPage,
                });
            }
            sections.Add((JsonNode)MakeSection("renodx", "RenoDX", "HDR ReShade Add-ons", "#4FD1C5",
                $"{renoMods.Count} community HDR mods tracked on clshortfuse/renodx", RenoDx.WikiPage, useReno, renoArr));

            return (JsonNode)new JsonObject
            {
                ["sections"] = sections,
                ["tracked"] = trackedRows,
                ["updates"] = updatesArr,
            };
        }
        catch (Exception ex)
        {
            Log.Warn($"ModsHub catalog: {ex.Message}");
            return (JsonNode)new JsonObject
            {
                ["sections"] = new JsonArray(),
                ["tracked"] = new JsonArray(),
                ["updates"] = new JsonArray(),
            };
        }
    }

    static async Task<(bool Ok, string Text)> UpdateSingleModAsync(string gameId, string modKey, CancellationToken ct)
    {
        if (AppState.FindAny(gameId) is not { NotInstalled: false } game) return (false, L.T("Game not installed"));
        var settings = AppState.Settings.For(game.Id);
        var dir = GameScanner.TargetDir(game, settings);
        if (dir is null) return (false, L.T("Game folder not found"));
        try
        {
            switch (modKey.ToLowerInvariant())
            {
                case "opti":
                {
                    var channel = settings.Install?.Channel == OptiChannel.Stable ? OptiChannel.Stable : OptiChannel.Nightly;
                    var releases = await OptiReleases.GetAsync(channel, false, ct);
                    var rel = releases.FirstOrDefault();
                    if (rel is null) return (false, L.T("No OptiScaler release found for this channel."));
                    var gpuVendor = HardwareInfo.Gpus().FirstOrDefault()?.Vendor ?? GpuVendor.Other;
                    bool isNvidia = gpuVendor == GpuVendor.Nvidia;
                    var prev = settings.Setup;
                    var opt = new OptiSetupOptions
                    {
                        DllName = string.IsNullOrWhiteSpace(prev?.DllName) ? "dxgi.dll" : prev.DllName,
                        Nvidia = prev?.Nvidia ?? isNvidia,
                        Spoofing = !(prev?.Nvidia ?? isNvidia) && (prev?.Spoofing ?? true),
                        OptiPatcher = !(prev?.Nvidia ?? isNvidia) && (prev?.OptiPatcher ?? true),
                        DeleteOldFiles = prev?.DeleteOldFiles ?? true,
                    };
                    var req = new InstallRequest
                    {
                        GameId = game.Id,
                        TargetDir = dir,
                        Release = rel,
                        Options = opt,
                        Previous = settings.Install,
                        Backup = AppState.Settings.BackupGameFiles,
                    };
                    var manifest = await OptiInstaller.InstallAsync(req, null, ct);
                    settings.Install = manifest;
                    settings.Setup = opt;
                    SettingsStore.Save();
                    return (true, $"{game.Title}: updated OptiScaler to {rel.Tag}");
                }
                case "rs":
                {
                    bool optiPresent = OptiDetector.Detect(dir) is not null;
                    bool is64 = Is64BitGame(game, settings);
                    string rsDll = !string.IsNullOrWhiteSpace(settings.ReShade.Placed) ? settings.ReShade.Placed : (optiPresent ? (is64 ? "ReShade64.dll" : "ReShade32.dll") : "dxgi.dll");
                    bool addon = settings.ReShade.Addon ?? true;
                    var version = await ReShade.InstallDirectAsync(dir, rsDll, addon: addon, is64: is64, null, ct);
                    lock (AppState.Settings)
                    {
                        settings.ReShade.Placed = rsDll;
                        settings.ReShade.InstallerVersion = version;
                        settings.ReShade.RenamedFrom = null;
                        settings.ReShade.RestoredFromBackup = false;
                    }
                    SettingsStore.Save();
                    return (true, $"{game.Title}: updated ReShade to {version}");
                }
                case "dxvk":
                {
                    if (settings.Dxvk is not { } cur) return (false, L.T("DXVK is not installed"));
                    var rels = await Dxvk.GetReleasesAsync(cur.Flavor, false, ct);
                    var top = rels.FirstOrDefault();
                    if (top is null) return (false, L.T("No release found"));
                    var d3d = cur.Api;
                    DxvkRelease? dxgiFrom = null;
                    if (Dxvk.NeedsDxgi(cur.Flavor))
                        dxgiFrom = (await Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, false, ct)).FirstOrDefault();
                    var state = await Dxvk.InstallAsync(top, d3d, dir, is64: cur.Is64, cur, dxgiFrom, null, ct, backup: AppState.Settings.BackupGameFiles);
                    lock (AppState.Settings) settings.Dxvk = state;
                    SettingsStore.Save();
                    return (true, $"{game.Title}: updated {Dxvk.Name(cur.Flavor)} to {top.Version}");
                }
                default:
                    return (false, L.T("Unsupported mod type"));
            }
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            Log.Warn($"ModsHub update ({game.Name}, {modKey}): {ex.Message}");
            return (false, $"{game.Title}: {ex.Message}");
        }
    }

    static async Task RunUpdateAllAsync(List<(string GameId, string ModKey)> items)
    {
        if (_running || items.Count == 0) return;
        _running = true;
        _batchCts?.Dispose();
        _batchCts = new CancellationTokenSource();
        var ct = _batchCts.Token;
        var results = new JsonArray();

        void PostProgress(int index, int total, string gameTitle, string stage, bool done = false)
        {
            WebHost.Post("modsHub.progress", new JsonObject
            {
                ["running"] = !done,
                ["current"] = index,
                ["total"] = total,
                ["gameTitle"] = gameTitle,
                ["stage"] = stage,
                ["results"] = results.DeepClone(),
            });
        }

        try
        {
            int i = 0;
            foreach (var (gid, mk) in items)
            {
                ct.ThrowIfCancellationRequested();
                i++;
                var title = AppState.FindAny(gid)?.Title ?? gid;
                PostProgress(i, items.Count, title, L.F("Updating {0}…", mk.ToUpperInvariant()));
                var (ok, text) = await UpdateSingleModAsync(gid, mk, ct);
                results.Add((JsonNode)new JsonObject { ["id"] = gid, ["title"] = title, ["ok"] = ok, ["text"] = text });
            }
            PostProgress(items.Count, items.Count, "", L.T("All updates finished"), done: true);
        }
        catch (OperationCanceledException)
        {
            PostProgress(results.Count, items.Count, "", L.T("Cancelled"), done: true);
        }
        catch (Exception ex)
        {
            Log.Error("ModsHub update all", ex);
            PostProgress(results.Count, items.Count, "", ex.Message, done: true);
        }
        finally
        {
            _running = false;
            LibraryFeed.Push();
        }
    }

    static bool Is64BitGame(Game game, GameSettings settings)
    {
        var exe = GameScanner.EffectiveExe(game, settings);
        return string.IsNullOrEmpty(exe) ? true : (RenoDx.Is64Bit(exe) ?? true);
    }

    static async Task<List<T>> SafeList<T>(Func<Task<List<T>>> fetch)
    {
        try { return await fetch(); }
        catch { return []; }
    }

    static (bool Ok, string Text) UninstallMod(string gameId, string modKey)
    {
        if (AppState.FindAny(gameId) is not { NotInstalled: false } game) return (false, L.T("Game not installed"));
        GameSettings settings;
        string? dir;
        lock (AppState.Settings)
        {
            settings = AppState.Settings.For(game.Id);
            dir = GameScanner.TargetDir(game, settings);
        }
        if (dir is null) return (false, L.T("Game folder not found"));
        try
        {
            switch (modKey.ToLowerInvariant())
            {
                case "opti":
                    if (settings.Install is not { } m) return (false, L.T("OptiScaler is not managed by Hybrid Launcher here"));
                    OptiInstaller.Uninstall(m);
                    lock (AppState.Settings) settings.Install = null;
                    SettingsStore.Save();
                    return (true, L.T("Removed OptiScaler"));
                case "rs":
                    lock (AppState.Settings) ReShade.Uninstall(dir, settings);
                    SettingsStore.Save();
                    return (true, L.T("Removed ReShade"));
                case "rdx":
                {
                    var files = RenoDx.Installed(dir);
                    foreach (var f in files) { try { File.Delete(f); } catch { } }
                    lock (AppState.Settings) settings.RenoDxFiles.Clear();
                    SettingsStore.Save();
                    return (true, L.T("Removed RenoDX"));
                }
                case "luma":
                    if (settings.Luma is not { } ls) return (false, L.T("Luma is not installed"));
                    Luma.Uninstall(ls, dir);
                    lock (AppState.Settings) settings.Luma = null;
                    SettingsStore.Save();
                    return (true, L.T("Removed Luma"));
                case "dxvk":
                    if (settings.Dxvk is not { } dx) return (false, L.T("DXVK is not installed"));
                    Dxvk.Uninstall(dx, dir);
                    lock (AppState.Settings) settings.Dxvk = null;
                    SettingsStore.Save();
                    return (true, L.T("Removed DXVK"));
                default:
                    return (false, L.T("Unsupported mod type"));
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"ModsHub uninstall ({game.Name}, {modKey}): {ex.Message}");
            return (false, ex.Message);
        }
    }

    static async Task RunBatchUninstallAsync(List<string> ids, List<string> mods)
    {
        if (_running || ids.Count == 0 || mods.Count == 0) return;
        _running = true;
        _batchCts?.Dispose();
        _batchCts = new CancellationTokenSource();
        var ct = _batchCts.Token;
        var results = new JsonArray();

        void PostProgress(int index, int total, string gameTitle, string stage, bool done = false)
        {
            WebHost.Post("modsHub.progress", new JsonObject
            {
                ["running"] = !done,
                ["current"] = index,
                ["total"] = total,
                ["gameTitle"] = gameTitle,
                ["stage"] = stage,
                ["results"] = results.DeepClone(),
            });
        }

        try
        {
            int i = 0;
            foreach (var id in ids)
            {
                ct.ThrowIfCancellationRequested();
                i++;
                var game = AppState.FindAny(id);
                var title = game?.Title ?? id;
                PostProgress(i, ids.Count, title, L.T("Removing selected mods…"));
                var notes = new List<string>();
                bool anyOk = false;
                foreach (var modKey in mods)
                {
                    var (ok, text) = await Task.Run(() => UninstallMod(id, modKey), ct);
                    if (ok) anyOk = true;
                    notes.Add(text);
                }
                results.Add((JsonNode)new JsonObject { ["id"] = id, ["title"] = title, ["ok"] = anyOk, ["text"] = string.Join(" · ", notes) });
            }
            PostProgress(ids.Count, ids.Count, "", L.T("Batch uninstall finished"), done: true);
        }
        catch (OperationCanceledException)
        {
            PostProgress(results.Count, ids.Count, "", L.T("Cancelled"), done: true);
        }
        catch (Exception ex)
        {
            Log.Error("ModsHub batch uninstall", ex);
            PostProgress(results.Count, ids.Count, "", ex.Message, done: true);
        }
        finally
        {
            _running = false;
            LibraryFeed.Push();
        }
    }

    static async Task RunBatchInstallAsync(List<string> ids, List<string> mods, string channelName)
    {
        if (_running || ids.Count == 0 || mods.Count == 0) return;
        _running = true;
        _batchCts?.Dispose();
        _batchCts = new CancellationTokenSource();
        var ct = _batchCts.Token;
        var results = new JsonArray();

        void PostProgress(int index, int total, string gameTitle, string stage, bool done = false)
        {
            WebHost.Post("modsHub.progress", new JsonObject
            {
                ["running"] = !done,
                ["current"] = index,
                ["total"] = total,
                ["gameTitle"] = gameTitle,
                ["stage"] = stage,
                ["results"] = results.DeepClone(),
            });
        }

        try
        {
            bool wantOpti = mods.Contains("opti", StringComparer.OrdinalIgnoreCase);
            bool wantRs = mods.Contains("rs", StringComparer.OrdinalIgnoreCase);
            bool wantReno = mods.Contains("rdx", StringComparer.OrdinalIgnoreCase);
            bool wantDxvk = mods.Contains("dxvk", StringComparer.OrdinalIgnoreCase);

            OptiRelease? optiRelease = null;
            if (wantOpti)
            {
                var channel = channelName.Equals("Stable", StringComparison.OrdinalIgnoreCase) ? OptiChannel.Stable : OptiChannel.Nightly;
                PostProgress(0, ids.Count, "", L.F("Fetching latest OptiScaler ({0})…", channel));
                var releases = await OptiReleases.GetAsync(channel, ct: ct);
                optiRelease = releases.FirstOrDefault() ?? throw new InvalidOperationException(L.T("No OptiScaler release found for this channel."));
            }

            List<RenoDxMod>? renoCatalog = null;
            if (wantReno)
            {
                PostProgress(0, ids.Count, "", L.T("Fetching RenoDX catalog…"));
                try { renoCatalog = await RenoDx.GetModsAsync(false, ct); } catch { renoCatalog = []; }
            }

            DxvkRelease? dxvkRelease = null;
            if (wantDxvk)
            {
                PostProgress(0, ids.Count, "", L.T("Fetching latest DXVK…"));
                try { dxvkRelease = (await Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, ct: ct)).FirstOrDefault(); } catch { }
            }

            var gpuVendor = HardwareInfo.Gpus().FirstOrDefault()?.Vendor ?? GpuVendor.Other;
            bool isNvidia = gpuVendor == GpuVendor.Nvidia;
            int i = 0;

            foreach (var id in ids)
            {
                ct.ThrowIfCancellationRequested();
                i++;
                if (AppState.FindAny(id) is not { NotInstalled: false } game)
                {
                    results.Add((JsonNode)new JsonObject { ["id"] = id, ["title"] = id, ["ok"] = false, ["text"] = L.T("Game not installed") });
                    continue;
                }
                var settings = AppState.Settings.For(game.Id);
                var dir = GameScanner.TargetDir(game, settings);
                if (dir is null)
                {
                    results.Add((JsonNode)new JsonObject { ["id"] = game.Id, ["title"] = game.Title, ["ok"] = false, ["text"] = L.T("Game folder not found") });
                    continue;
                }

                var doneParts = new List<string>();
                bool hadError = false;

                if (wantOpti && optiRelease is not null)
                {
                    PostProgress(i, ids.Count, game.Title, L.F("Installing OptiScaler {0}…", optiRelease.Tag));
                    try
                    {
                        var prev = settings.Setup;
                        var opt = new OptiSetupOptions
                        {
                            DllName = string.IsNullOrWhiteSpace(prev?.DllName) ? "dxgi.dll" : prev.DllName,
                            Nvidia = prev?.Nvidia ?? isNvidia,
                            Spoofing = !(prev?.Nvidia ?? isNvidia) && (prev?.Spoofing ?? true),
                            OptiPatcher = !(prev?.Nvidia ?? isNvidia) && (prev?.OptiPatcher ?? true),
                            DeleteOldFiles = prev?.DeleteOldFiles ?? true,
                        };
                        var req = new InstallRequest
                        {
                            GameId = game.Id,
                            TargetDir = dir,
                            Release = optiRelease,
                            Options = opt,
                            Previous = settings.Install,
                            Backup = AppState.Settings.BackupGameFiles,
                        };
                        var manifest = await OptiInstaller.InstallAsync(req, new Core.Net.InlineProgress<InstallProgress>(p => PostProgress(i, ids.Count, game.Title, p.Stage)), ct);
                        settings.Install = manifest;
                        settings.Setup = opt;
                        SettingsStore.Save();
                        doneParts.Add($"OptiScaler {optiRelease.Tag}");
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex) { hadError = true; doneParts.Add($"OptiScaler failed: {ex.Message}"); }
                }

                if (wantRs)
                {
                    PostProgress(i, ids.Count, game.Title, L.T("Installing ReShade…"));
                    try
                    {
                        bool optiPresent = OptiDetector.Detect(dir) is not null;
                        bool is64 = Is64BitGame(game, settings);
                        string rsDll = optiPresent ? (is64 ? "ReShade64.dll" : "ReShade32.dll") : "dxgi.dll";
                        var version = await ReShade.InstallDirectAsync(dir, rsDll, addon: true, is64: is64, null, ct);
                        settings.ReShade.Placed = rsDll;
                        settings.ReShade.Addon = true;
                        settings.ReShade.InstallerVersion = version;
                        settings.ReShade.RenamedFrom = null;
                        settings.ReShade.RestoredFromBackup = false;
                        if (optiPresent)
                        {
                            settings.IniOverrides[ReShade.IniKey] = "true";
                            var ini = Path.Combine(dir, "OptiScaler.ini");
                            if (File.Exists(ini)) { var doc = IniDocument.Load(ini); if (doc.Set(ReShade.IniKey, "true")) doc.Save(); }
                        }
                        SettingsStore.Save();
                        doneParts.Add(optiPresent ? $"ReShade {version} (via OptiScaler)" : $"ReShade {version}");
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex) { hadError = true; doneParts.Add($"ReShade failed: {ex.Message}"); }
                }

                if (wantReno && renoCatalog is not null)
                {
                    PostProgress(i, ids.Count, game.Title, L.T("Checking RenoDX match…"));
                    try
                    {
                        var match = RenoDx.Match(renoCatalog, game.Title, null).FirstOrDefault();
                        var link = match?.Mod.Snapshot(true);
                        if (link is not null)
                        {
                            var path = await RenoDx.InstallSnapshotAsync(link, dir, null, ct);
                            settings.RenoDxFiles[Path.GetFileName(path)] = "snapshot " + DateTime.Now.ToString("d MMM yyyy");
                            SettingsStore.Save();
                            doneParts.Add($"RenoDX ({Path.GetFileName(path)})");
                        }
                        else doneParts.Add("RenoDX: no match");
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex) { hadError = true; doneParts.Add($"RenoDX failed: {ex.Message}"); }
                }

                if (wantDxvk && dxvkRelease is not null)
                {
                    PostProgress(i, ids.Count, game.Title, L.T("Installing DXVK…"));
                    try
                    {
                        var files = Dxvk.Files(DxvkFlavor.Dxvk, D3dVersion.D3D11).ToList();
                        var blockers = Dxvk.Blockers(dir, files, settings.Dxvk);
                        if (blockers.Count > 0)
                        {
                            hadError = true;
                            doneParts.Add($"DXVK skipped ({blockers[0].File} belongs to {blockers[0].Owner})");
                        }
                        else
                        {
                            bool is64 = Is64BitGame(game, settings);
                            var state = await Dxvk.InstallAsync(dxvkRelease, D3dVersion.D3D11, dir, is64: is64, settings.Dxvk, null, null, ct, backup: AppState.Settings.BackupGameFiles);
                            settings.Dxvk = state;
                            SettingsStore.Save();
                            doneParts.Add($"DXVK {dxvkRelease.Version}");
                        }
                    }
                    catch (OperationCanceledException) { throw; }
                    catch (Exception ex) { hadError = true; doneParts.Add($"DXVK failed: {ex.Message}"); }
                }

                results.Add((JsonNode)new JsonObject
                {
                    ["id"] = game.Id,
                    ["title"] = game.Title,
                    ["ok"] = !hadError,
                    ["text"] = string.Join(" · ", doneParts),
                });
            }

            PostProgress(ids.Count, ids.Count, "", L.T("Batch finished"), done: true);
        }
        catch (OperationCanceledException)
        {
            PostProgress(results.Count, ids.Count, "", L.T("Cancelled"), done: true);
        }
        catch (Exception ex)
        {
            Log.Error("ModsHub batch", ex);
            PostProgress(results.Count, ids.Count, "", ex.Message, done: true);
        }
        finally
        {
            _running = false;
            LibraryFeed.Push();
        }
    }

    static async Task<(bool Ok, string Text)> InstallSpecificReleaseAsync(string gameId, string sectionId, string version, CancellationToken ct)
    {
        if (AppState.FindAny(gameId) is not { NotInstalled: false } game) return (false, L.T("Game not installed"));
        var settings = AppState.Settings.For(game.Id);
        var dir = GameScanner.TargetDir(game, settings);
        if (dir is null) return (false, L.T("Game folder not found"));

        try
        {
            switch (sectionId.ToLowerInvariant())
            {
                case "opti-nightly":
                case "opti-stable":
                {
                    var channel = sectionId.Equals("opti-stable", StringComparison.OrdinalIgnoreCase) ? OptiChannel.Stable : OptiChannel.Nightly;
                    var releases = await OptiReleases.GetAsync(channel, false, ct);
                    var rel = releases.FirstOrDefault(r => r.Tag.Equals(version, StringComparison.OrdinalIgnoreCase)) ?? releases.FirstOrDefault();
                    if (rel is null) return (false, L.T("Selected OptiScaler release could not be found."));
                    var gpuVendor = HardwareInfo.Gpus().FirstOrDefault()?.Vendor ?? GpuVendor.Other;
                    bool isNvidia = gpuVendor == GpuVendor.Nvidia;
                    var prev = settings.Setup;
                    var opt = new OptiSetupOptions
                    {
                        DllName = string.IsNullOrWhiteSpace(prev?.DllName) ? "dxgi.dll" : prev.DllName,
                        Nvidia = prev?.Nvidia ?? isNvidia,
                        Spoofing = !(prev?.Nvidia ?? isNvidia) && (prev?.Spoofing ?? true),
                        OptiPatcher = !(prev?.Nvidia ?? isNvidia) && (prev?.OptiPatcher ?? true),
                        DeleteOldFiles = prev?.DeleteOldFiles ?? true,
                    };
                    var req = new InstallRequest
                    {
                        GameId = game.Id,
                        TargetDir = dir,
                        Release = rel,
                        Options = opt,
                        Previous = settings.Install,
                        Backup = AppState.Settings.BackupGameFiles,
                    };
                    var manifest = await OptiInstaller.InstallAsync(req, null, ct);
                    settings.Install = manifest;
                    settings.Setup = opt;
                    SettingsStore.Save();
                    return (true, $"{game.Title}: installed OptiScaler {rel.Tag}");
                }
                case "reshade":
                {
                    bool optiPresent = OptiDetector.Detect(dir) is not null;
                    bool is64 = Is64BitGame(game, settings);
                    string rsDll = !string.IsNullOrWhiteSpace(settings.ReShade.Placed) ? settings.ReShade.Placed : (optiPresent ? (is64 ? "ReShade64.dll" : "ReShade32.dll") : "dxgi.dll");
                    bool addon = settings.ReShade.Addon ?? true;
                    string? pick = string.IsNullOrWhiteSpace(version) ? null : version.Trim();
                    var installed = await ReShade.InstallDirectAsync(dir, rsDll, addon: addon, is64: is64, null, ct, pick: pick);
                    lock (AppState.Settings)
                    {
                        settings.ReShade.Placed = rsDll;
                        settings.ReShade.InstallerVersion = installed;
                        settings.ReShade.RenamedFrom = null;
                        settings.ReShade.RestoredFromBackup = false;
                    }
                    SettingsStore.Save();
                    return (true, $"{game.Title}: installed ReShade {installed} ({rsDll})");
                }
                case "dxvk":
                case "dxvk-gplasync":
                case "vkd3d":
                {
                    var flavor = sectionId == "vkd3d" ? DxvkFlavor.Vkd3d : sectionId == "dxvk-gplasync" ? DxvkFlavor.GplAsync : DxvkFlavor.Dxvk;
                    var d3d = flavor == DxvkFlavor.Vkd3d ? D3dVersion.D3D12 : D3dVersion.D3D11;
                    bool is64 = Is64BitGame(game, settings);
                    var rels = await Dxvk.GetReleasesAsync(flavor, false, ct);
                    var cleanVer = version.Trim().TrimStart('v', 'V');
                    var rel = rels.FirstOrDefault(r => r.Version.TrimStart('v', 'V').Equals(cleanVer, StringComparison.OrdinalIgnoreCase)) ?? rels.FirstOrDefault();
                    if (rel is null) return (false, L.T("No release found."));
                    var files = Dxvk.Files(flavor, d3d).ToList();
                    var blockers = Dxvk.Blockers(dir, files, settings.Dxvk);
                    if (blockers.Count > 0)
                        return (false, $"{game.Title}: blocked by {blockers[0].File} ({blockers[0].Owner})");
                    DxvkRelease? dxgiFrom = null;
                    if (Dxvk.NeedsDxgi(flavor))
                        dxgiFrom = (await Dxvk.GetReleasesAsync(DxvkFlavor.Dxvk, false, ct)).FirstOrDefault();
                    var state = await Dxvk.InstallAsync(rel, d3d, dir, is64: is64, settings.Dxvk, dxgiFrom, null, ct, backup: AppState.Settings.BackupGameFiles);
                    lock (AppState.Settings) settings.Dxvk = state;
                    SettingsStore.Save();
                    return (true, $"{game.Title}: installed {Dxvk.Name(flavor)} v{rel.Version}");
                }
                case "renodx":
                {
                    var mods = await RenoDx.GetModsAsync(false, ct);
                    var match = RenoDx.Match(mods, game.Title, null).FirstOrDefault()?.Mod;
                    var snap = match?.Snapshot(true);
                    if (match is null || snap is null)
                        return (false, $"{game.Title}: no RenoDX snapshot matched on the wiki.");
                    var path = await RenoDx.InstallSnapshotAsync(snap, dir, null, ct);
                    settings.RenoDxFiles[Path.GetFileName(path)] = "snapshot " + DateTime.Now.ToString("d MMM yyyy");
                    SettingsStore.Save();
                    return (true, $"{game.Title}: installed RenoDX ({match.Name})");
                }
                default:
                    if (sectionId.StartsWith("opti-fork:", StringComparison.OrdinalIgnoreCase))
                    {
                        var repo = sectionId["opti-fork:".Length..];
                        var releases = await OptiReleases.GetForkAsync(repo, false, ct);
                        var rel = releases.FirstOrDefault(r => r.Tag.Equals(version, StringComparison.OrdinalIgnoreCase)) ?? releases.FirstOrDefault();
                        if (rel is null) return (false, L.T("Selected OptiScaler release could not be found."));
                        var gpuVendor = HardwareInfo.Gpus().FirstOrDefault()?.Vendor ?? GpuVendor.Other;
                        bool isNvidia = gpuVendor == GpuVendor.Nvidia;
                        var prev = settings.Setup;
                        var opt = new OptiSetupOptions
                        {
                            DllName = string.IsNullOrWhiteSpace(prev?.DllName) ? "dxgi.dll" : prev.DllName,
                            Nvidia = prev?.Nvidia ?? isNvidia,
                            Spoofing = !(prev?.Nvidia ?? isNvidia) && (prev?.Spoofing ?? true),
                            OptiPatcher = !(prev?.Nvidia ?? isNvidia) && (prev?.OptiPatcher ?? true),
                            DeleteOldFiles = prev?.DeleteOldFiles ?? true,
                        };
                        var req = new InstallRequest
                        {
                            GameId = game.Id,
                            TargetDir = dir,
                            Release = rel,
                            Options = opt,
                            Previous = settings.Install,
                            Backup = AppState.Settings.BackupGameFiles,
                        };
                        var manifest = await OptiInstaller.InstallAsync(req, null, ct);
                        settings.Install = manifest;
                        settings.Setup = opt;
                        SettingsStore.Save();
                        return (true, $"{game.Title}: installed OptiScaler {rel.Tag}");
                    }
                    return (false, L.T("Direct install is not supported for this mod family yet."));
            }
        }
        catch (OperationCanceledException) { throw; }
        catch (Exception ex)
        {
            Log.Warn($"ModsHub installRelease ({game.Name}, {sectionId}, {version}): {ex.Message}");
            return (false, $"{game.Title}: {ex.Message}");
        }
    }
}
