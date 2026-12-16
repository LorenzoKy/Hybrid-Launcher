using HybridLauncher.Core;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// The self-test's "snappy" step for the web UI (3.0.0-rc.9; run-perf.ps1 -Only snappy -Report -Gate, docs/snappy.md). No
/// mouse or keys: every action is sent from inside the page (window.hlTest.time in test.ts), which times it from the action to
/// the first frame drawn after the page changed, then watches 1.5 s of frames for the ones missed. The pages (first visit and
/// return), the game pages (first visit and return), each tab of one game page and Big Picture's sections are timed; the
/// "Snappy summary/verdict/memory/SLOW" lines are what run-perf reads and writes into docs/perf-history.md.
/// The kinds carry a "web-" prefix: the WinUI numbers before 3.0 were measured another way, so the gate never compares them.
/// </summary>
public sealed partial class MainWindow
{
    readonly record struct SnappyRow(string Kind, string Name, double First, int Missed, double Jank, double Worst, double Settled, double Busy, bool Changed);

    /// <summary>Budgets per kind: first frame and jank, in ms.</summary>
    static readonly Dictionary<string, (double First, double Jank)> SnappyBudget = new()
    {
        ["web-page"] = (150, 200),
        ["web-return"] = (100, 150),
        ["web-game"] = (250, 350),
        ["web-gameback"] = (120, 200),
        ["web-tab"] = (150, 200),
        ["web-bp"] = (200, 300),
    };

    async Task SnappyWebAsync(IReadOnlyList<Game> games)
    {
        var rows = new List<SnappyRow>();
        int rounds = int.TryParse(Environment.GetEnvironmentVariable("HL_PERF_ROUNDS"), out int r) && r > 0 ? Math.Min(r, 4) : 2;
        static string J(string s) => System.Text.Json.JsonSerializer.Serialize(s, WebJson.Default.String);

        async Task Time(string kind, string name, string actionJs, int restMs = 350)
        {
            var label = kind + ":" + name + ":" + rows.Count;
            await WebHost.EvalAsync($"window.hlTest && window.hlTest.time({J(label)}, () => {{ {actionJs} }})");
            System.Text.Json.Nodes.JsonObject? o = null;
            for (int i = 0; i < 90 && o is null; i++)
            {
                await Task.Delay(100);
                var json = await WebHost.EvalAsync($"JSON.stringify(window.hlTest ? window.hlTest.timed({J(label)}) : null)");
                if (json is null) continue;
                try
                {
                    var inner = System.Text.Json.JsonSerializer.Deserialize(json, WebJson.Default.String);
                    if (inner is not null && inner != "null") o = System.Text.Json.Nodes.JsonNode.Parse(inner) as System.Text.Json.Nodes.JsonObject;
                }
                catch { }
            }
            if (o is null) { Log.Warn($"Snappy: {name} gave no timing in 9 s"); return; }
            var row = new SnappyRow(kind, name, WebBridge.Num(o, "first"), (int)WebBridge.Num(o, "missed"), WebBridge.Num(o, "jank"),
                WebBridge.Num(o, "worst"), WebBridge.Num(o, "settled"), WebBridge.Num(o, "busy"), o["changed"]?.GetValue<bool>() == true);
            rows.Add(row);
            Log.Info($"Snappy [{kind}] {name}: first frame {row.First:0} ms (busy {row.Busy:0}), {row.Missed} missed, worst gap {row.Worst:0} ms, jank {row.Jank:0} ms, settled {row.Settled:0} ms{(row.Changed ? "" : ", page did not change")}");
            await Task.Delay(restMs);
        }

        static string Nav(string route, string? id = null) =>
            $"window.hlTest.send('shell.navigate', {{ route: '{route}'{(id is null ? "" : ", id: " + System.Text.Json.JsonSerializer.Serialize(id, WebJson.Default.String))} }})";

        // The app finishes its start (feeds, covers, the first scan) before the clock starts, as a user's first look would.
        await Task.Delay(4000);
        Log.Info("Snappy: start (web UI)");
        string[] pages = ["library", "downloads", "hardware", "settings"];
        // Each page once from cold, then the returns.
        foreach (var p in pages) await Time("web-page", p, Nav(p), 600);
        for (int round = 0; round < rounds; round++)
            foreach (var p in pages) await Time("web-return", p, Nav(p));

        // Game pages: the first visit of each (built then), then the way back to each.
        var some = games.Take(6).ToList();
        foreach (var g in some) await Time("web-game", g.Name, Nav("game", g.Id), 700);
        for (int round = 0; round < rounds; round++)
            foreach (var g in some) await Time("web-gameback", g.Name, Nav("game", g.Id));

        // Every tab of the first game page, by its tab button.
        if (some.Count > 0)
        {
            await Time("web-gameback", some[0].Name, Nav("game", some[0].Id), 600);
            // The game page's tabs on screen (any drawing of the page: classic, Fluent, shadcn), the hidden pages' left out.
            // (shadcn's tabs switch on mousedown, the classic ones on click: both are sent.)
            const string Tabs = "[...document.querySelectorAll('.page:not(.hidden) [data-tour=tabs] [role=tab]')]";
            static string Press(string el) => $"(e => {{ if (!e) return; e.dispatchEvent(new MouseEvent('mousedown', {{ bubbles: true, button: 0 }})); e.click(); }})({el})";
            var countJson = await WebHost.EvalAsync(Tabs + ".length");
            int tabs = int.TryParse(countJson, out int n) ? Math.Min(n, 12) : 0;
            for (int i = 1; i < tabs; i++)
            {
                var name = await WebHost.EvalAsync($"(({Tabs})[{i}]?.textContent?.trim() || 'tab {i}')");
                try { name = System.Text.Json.JsonSerializer.Deserialize(name ?? "", WebJson.Default.String); } catch { name = null; }
                await Time("web-tab", "tab " + (string.IsNullOrWhiteSpace(name) ? i.ToString() : name), Press($"({Tabs})[{i}]"), 500);
            }
            if (tabs > 0) await Time("web-tab", "tab home", Press($"({Tabs})[0]"), 500);
        }

        // Big Picture: opening it, each section with RB, and leaving.
        await Time("web-bp", "open", "window.hlTest.send('shell.bigPicture', { on: true })", 1500);
        for (int i = 0; i < 4; i++) await Time("web-bp", $"section {i + 1}", "window.hlTest.pad('RB')", 500);
        await Time("web-bp", "leave", "window.hlTest.send('shell.bigPicture', { on: false })", 1200);

        // Summary per kind, the verdict, memory.
        int over = 0;
        foreach (var row in rows)
        {
            var b = SnappyBudget.TryGetValue(row.Kind, out var bb) ? bb : (150, 200);
            if (row.First > b.Item1 || row.Jank > b.Item2)
            {
                over++;
                Log.Info($"Snappy SLOW [{row.Kind}] {row.Name}: first frame {row.First:0} ms (busy {row.Busy:0}), {row.Missed} missed, worst gap {row.Worst:0} ms, jank {row.Jank:0} ms, settled {row.Settled:0} ms  (budget {b.Item1:0} / {b.Item2:0})");
            }
        }
        foreach (var kind in rows.Select(x => x.Kind).Distinct())
        {
            var k = rows.Where(x => x.Kind == kind).ToList();
            static double Median(IEnumerable<double> v) { var s = v.OrderBy(x => x).ToList(); return s.Count == 0 ? 0 : s.Count % 2 == 1 ? s[s.Count / 2] : (s[s.Count / 2 - 1] + s[s.Count / 2]) / 2; }
            Log.Info($"Snappy summary [{kind}]: first frame median {Median(k.Select(x => x.First)):0} ms, worst {k.Max(x => x.First):0} ms; jank median {Median(k.Select(x => x.Jank)):0} ms, worst {k.Max(x => x.Jank):0} ms");
        }
        GC.Collect();
        await Task.Delay(800);
        using (var me = System.Diagnostics.Process.GetCurrentProcess())
        {
            long browser = 0;
            foreach (var (pid, _) in WebHost.Processes())
            {
                try { using var p = System.Diagnostics.Process.GetProcessById(pid); browser += p.PrivateMemorySize64 / 1048576; } catch { }
            }
            Log.Info($"Snappy memory: {me.PrivateMemorySize64 / 1048576} MB private, {me.WorkingSet64 / 1048576} MB working set; browser {browser} MB");
        }
        Log.Info($"Snappy verdict: {(over == 0 ? "PASS" : "FAIL")} ({over} of {rows.Count} over budget)");
    }
}
