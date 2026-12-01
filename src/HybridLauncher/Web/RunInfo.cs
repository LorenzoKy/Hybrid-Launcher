using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Hardware;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Net;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// "Will it run?" and Steam Deck for the pages (3.0.0-rc.9): the card JSON (game page Home, Big Picture's About, a game
/// not installed yet), and the facts of every owned Steam game for the Downloads filters (size, runs on this PC, Steam
/// Deck), fetched in the background one game at a time (store data cached 14 days, the Deck report 30) and pushed again
/// with the owned list as they come in.
/// </summary>
internal static class RunInfo
{
    public static string Verdict(RunVerdict v) => v switch
    {
        RunVerdict.Great => "great", RunVerdict.Well => "well", RunVerdict.Close => "close", RunVerdict.Below => "below", _ => "",
    };

    public static string Deck(DeckRating d) => d switch
    {
        DeckRating.Verified => "verified", DeckRating.Playable => "playable", DeckRating.Unsupported => "unsupported", _ => "",
    };

    public static string DeckLabel(DeckRating d) => d switch
    {
        DeckRating.Verified => L.T("Verified"), DeckRating.Playable => L.T("Playable"), DeckRating.Unsupported => L.T("Unsupported"), _ => L.T("Not tested"),
    };

    /// <summary>Free space on the drive of a folder, in GB (null when it cannot be read).</summary>
    public static (double Gb, string Drive)? FreeSpace(string? folder)
    {
        try
        {
            if (string.IsNullOrEmpty(folder)) folder = Environment.GetFolderPath(Environment.SpecialFolder.System);
            var root = Path.GetPathRoot(Path.GetFullPath(folder));
            if (string.IsNullOrEmpty(root)) return null;
            var d = new DriveInfo(root);
            return d.IsReady ? (d.AvailableFreeSpace / 1024d / 1024 / 1024, root.TrimEnd('\\')) : null;
        }
        catch { return null; }
    }

    /// <summary>The card: { verdict, title, sub, rows[{kind,label,have,delta,tone}] }, or null without requirements.</summary>
    public static JsonObject? Card(StoreDetails? store, bool installed, string? folder)
    {
        if (store is null || (store.Minimum.Count == 0 && store.Recommended.Count == 0)) return null;
        var space = installed ? null : FreeSpace(folder);
        var r = RunCheck.Check(store.Minimum, store.Recommended, RunCheck.ThisPc(), space?.Gb, installed);
        if (r.Rows.Count == 0) return null;
        var below = r.Rows.Where(x => x.Tone == RunTone.Bad && x.Kind != "disk").Select(x => PartName(x.Kind)).ToList();
        var (title, sub) = r.Verdict switch
        {
            RunVerdict.Great => (L.T("Meets recommended specs"), L.T("Above the recommended specs")),
            RunVerdict.Well => (L.T("Meets minimum specs"), r.UsedRecommended ? L.T("Meets minimum specs, below recommended") : L.T("Above the minimum on graphics and processor")),
            RunVerdict.Close => (L.T("Near minimum specs"), L.T("Lower settings may be needed")),
            RunVerdict.Below => (L.T("Below minimum specs"), below.Count > 0 ? L.F("{0} under what the game asks for", string.Join(", ", below)) : L.T("Some parts are under what the game asks for")),
            _ => (L.T("Can't tell yet"), L.T("The store lists parts Hybrid Launcher does not know")),
        };
        var rows = new JsonArray();
        foreach (var x in r.Rows)
        {
            var label = x.Kind == "disk"
                ? L.F("Space · Games on {0}", space?.Drive ?? "")
                : L.F("{0} · needs {1}", PartName(x.Kind), x.Need);
            string delta = x.Delta switch
            {
                "enough" => L.T("Enough"),
                "fits" => L.T("Fits"),
                var s when s.StartsWith("minok:") => L.F("Min ok · {0} rec", s[6..]),
                var s when s.StartsWith("short:") => L.F("{0} short", s[6..]),
                var s when s.StartsWith("more:") => L.F("Needs {0} more", s[5..]),
                var s => s,
            };
            var have = x.Kind == "disk" ? L.F("{0} free", x.Have) : x.Have;
            rows.Add((JsonNode)new JsonObject
            {
                ["kind"] = x.Kind, ["label"] = label, ["have"] = have, ["delta"] = delta,
                ["tone"] = x.Tone switch { RunTone.Ok => "ok", RunTone.Warn => "warn", RunTone.Bad => "bad", _ => "muted" },
            });
        }
        return new JsonObject
        {
            ["verdict"] = Verdict(r.Verdict), ["title"] = title, ["sub"] = sub, ["rows"] = rows,
            ["aside"] = r.UsedRecommended ? L.T("This PC vs recommended") : L.T("This PC vs minimum"),
        };
    }

    static string PartName(string kind) => kind switch
    {
        "gpu" => L.T("Graphics"), "cpu" => L.T("Processor"), "ram" => L.T("Memory"), _ => L.T("Space"),
    };

    // ---------- Owned games' facts (Downloads filters) ----------

    public sealed record Facts(double? SizeGb, RunVerdict Run, DeckRating Deck);

    static readonly Dictionary<string, Facts> Known = new(StringComparer.OrdinalIgnoreCase);
    static Task? _worker;
    static Action? _changed;

    public static Facts? FactsOf(string id)
    {
        lock (Known) return Known.TryGetValue(id, out var f) ? f : null;
    }

    public static (int Done, int Total) Progress(IReadOnlyCollection<OwnedGame> games)
    {
        var steam = games.Where(g => g.Store == GameStore.Steam).ToList();
        lock (Known) return (steam.Count(g => Known.ContainsKey(g.Id)), steam.Count);
    }

    /// <summary>Starts (once at a time) fetching the facts of the owned Steam games not known yet; changed runs on the UI
    /// thread every few games and at the end.</summary>
    public static void Ensure(IEnumerable<OwnedGame> owned, Action changed)
    {
        _changed = changed;
        var todo = owned.Where(g => g.Store == GameStore.Steam && g.Id.StartsWith("steam:", StringComparison.OrdinalIgnoreCase)).ToList();
        lock (Known) todo = todo.Where(g => !Known.ContainsKey(g.Id)).ToList();
        if (todo.Count == 0 || _worker is { IsCompleted: false }) return;
        _worker = Task.Run(async () =>
        {
            var folder = Downloads.InstallRootFor(GameStore.Steam);
            int since = 0;
            // Cached first (no network, quick), then the rest at a polite pace.
            var ordered = todo.OrderBy(g => File.Exists(Path.Combine(AppInfo.CacheDir, "store", $"app-{g.Id[6..]}.json")) ? 0 : 1).ToList();
            foreach (var g in ordered)
            {
                var appId = g.Id[6..];
                var cached = File.Exists(Path.Combine(AppInfo.CacheDir, "store", $"app-{appId}.json"))
                    && File.Exists(Path.Combine(AppInfo.CacheDir, "store", $"deck-{appId}.json"));
                try
                {
                    var store = await StoreDetails.GetAsync(appId);
                    var deck = await DeckCompat.GetAsync(appId);
                    RunVerdict run = RunVerdict.Unknown;
                    double? size = null;
                    if (store is { Minimum.Count: > 0 })
                    {
                        var r = RunCheck.Check(store.Minimum, store.Recommended, RunCheck.ThisPc(), null, false);
                        run = r.Verdict;
                        size = r.SizeGb;
                    }
                    lock (Known) Known[g.Id] = new Facts(size, run, deck);
                }
                catch (Exception ex) { Log.Warn($"RunInfo: {g.Id}: {ex.Message}"); lock (Known) Known[g.Id] = new Facts(null, RunVerdict.Unknown, DeckRating.Unknown); }
                if (++since >= (cached ? 40 : 6)) { since = 0; Notify(); }
                if (!cached) await Task.Delay(1300);
                if (Http.IsLikelyOffline) break;
            }
            Notify();
        });
    }

    static void Notify()
    {
        if (_changed is { } c) App.Window?.DispatcherQueue.TryEnqueue(DispatcherQueuePriority.Low, () => c());
    }
}
