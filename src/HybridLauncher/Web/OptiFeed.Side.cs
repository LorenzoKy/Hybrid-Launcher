using System.Text;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;
using HybridLauncher.Core;
using HybridLauncher.Core.Media;
using HybridLauncher.Core.Opti;

namespace HybridLauncher.Web;

/// <summary>
/// The OptiScaler tab's side column and bottom sections on the web: Saved versions (SavedVersionsList), OptiScaler wiki
/// preview + full compatibility entry (OptiWikiView), and Release notes preview + full commit/markdown reader (OptiNotesView).
/// </summary>
internal static partial class OptiFeed
{
    [GeneratedRegex(@"^\s*[-*]\s+\[`?([0-9a-fA-F]{7,40})`?\]\((https?://[^)\s]+)\)\s+(.*?)\s*(?:\(([^()]+)\))?\s*$")]
    private static partial Regex CommitLineRegex();

    [GeneratedRegex(@"^\s*>\s?(.*)$")]
    private static partial Regex QuoteLineRegex();

    [GeneratedRegex(@"^\s*([-*+]|\d+[.)])\s")]
    private static partial Regex ListItemRegex();

    static async Task<JsonNode?> SavedAsync(bool refresh)
    {
        var list = await Task.Run(() => SavedVersions.ListAsync(AppState.Settings, CancellationToken.None));
        var old = SavedVersions.OldNightlies(list, AppState.Settings);
        long oldBytes = old.Sum(v => v.Bytes);
        return new JsonObject
        {
            ["summary"] = SettingsFeed.SavedVersionsSummary(list),
            ["items"] = SettingsFeed.BuildSavedVersions(AppState.Settings, list),
            ["oldCount"] = old.Count,
            ["oldText"] = old.Count == 0 ? "" : L.F("{0} older nightly builds that no game uses take {1}. The newest three stay.", old.Count, DiskUsage.Format(oldBytes)),
            ["oldButton"] = old.Count == 0 ? "" : L.F("Remove {0} ({1})", old.Count, DiskUsage.Format(oldBytes)),
        };
    }

    static async Task<JsonNode?> WikiAsync()
    {
        if (G is not { } g) return null;
        var name = GameNames.PlainOrClean(GameNames.LookupName(g));
        OptiWikiEntry? entry = null;
        try { entry = await CompatWiki.GetEntryAsync(name, _cts.Token); }
        catch (Exception ex) { Log.Warn($"Web opti wiki: {ex.Message}"); }
        if (entry is null)
        {
            return new JsonObject
            {
                ["found"] = false,
                ["listUrl"] = CompatWiki.ListUrl,
                ["title"] = g.Title,
            };
        }
        string[] summaryKeys = ["Last Tested Version", "Filename", "GPU", "OS", "Reported By"];
        var summary = new JsonArray();
        foreach (var k in summaryKeys)
            if (entry.Get(k) is { IsEmpty: false } f)
                summary.Add((JsonNode)new JsonObject { ["name"] = L.T(k), ["value"] = f.Text });

        var cards = new JsonArray();
        foreach (var field in entry.Fields.Where(f => !summaryKeys.Contains(f.Name, StringComparer.OrdinalIgnoreCase) && !f.IsEmpty))
        {
            var lower = field.Name.ToLowerInvariant();
            var (glyph, tone) = lower.Contains("issue") ? ("E7BA", "partial")
                : lower.Contains("setting") ? ("E713", "accent")
                : lower.Contains("fg") || lower.Contains("frame") ? ("E8B2", "accent")
                : lower.Contains("input") ? ("E7FC", "accent")
                : ("E946", "unknown");
            cards.Add((JsonNode)new JsonObject
            {
                ["name"] = L.T(field.Name),
                ["glyph"] = glyph,
                ["tone"] = tone,
                ["lines"] = GameFeed.Lines(field.Lines),
            });
        }
        return new JsonObject
        {
            ["found"] = true,
            ["title"] = entry.Title,
            ["url"] = entry.Url,
            ["listUrl"] = CompatWiki.ListUrl,
            ["summary"] = summary,
            ["cards"] = cards,
        };
    }

    static async Task<JsonNode?> NotesPreviewAsync()
    {
        var items = new JsonArray();
        foreach (var c in new[] { OptiChannel.Stable, OptiChannel.Nightly })
        {
            try
            {
                if ((await OptiReleases.GetAsync(c)).FirstOrDefault() is { } r)
                {
                    var first = MarkdownText.ToLines(r.Notes).Where(l => !l.Heading).Take(2).Select(l => l.Text).ToList();
                    items.Add((JsonNode)new JsonObject
                    {
                        ["channel"] = L.T(r.Channel.ToString()),
                        ["tag"] = r.Tag,
                        ["date"] = r.Published.ToLocalTime().ToString("d MMM yyyy"),
                        ["summary"] = string.Join(" ", first),
                    });
                }
            }
            catch (Exception ex) { Log.Warn($"Web notes preview ({c}): {ex.Message}"); }
        }
        return new JsonObject { ["items"] = items };
    }

    static async Task<JsonNode?> NotesAsync(string channelName, string repoArg)
    {
        var m = _gameId is null ? null : S.Install;
        string? installedFork = m?.Channel == OptiChannel.Fork && !string.IsNullOrEmpty(m.Source) ? m.Source : null;
        string? picked = AppState.Settings.SelectedFork;
        var sources = new List<(OptiChannel Channel, string? Repo)> { (OptiChannel.Stable, null), (OptiChannel.Nightly, null) };
        if (installedFork is not null) sources.Add((OptiChannel.Fork, installedFork));
        if (picked is not null && !string.Equals(picked, installedFork, StringComparison.OrdinalIgnoreCase)) sources.Add((OptiChannel.Fork, picked));

        (OptiChannel Channel, string? Repo) selected;
        if (channelName.Length > 0 && Enum.TryParse<OptiChannel>(channelName, true, out var parsed))
            selected = (parsed, string.IsNullOrEmpty(repoArg) ? null : repoArg);
        else
            selected = m?.Channel switch
            {
                OptiChannel.Nightly => (OptiChannel.Nightly, null),
                OptiChannel.Fork when installedFork is not null => (OptiChannel.Fork, installedFork),
                _ => (OptiChannel.Stable, null),
            };

        var srcArr = new JsonArray();
        foreach (var src in sources)
        {
            var label = src.Channel == OptiChannel.Fork ? OptiUpdates.Name(OptiUpdates.Key(OptiChannel.Fork, src.Repo), AppState.Settings) : L.T(src.Channel.ToString());
            srcArr.Add((JsonNode)new JsonObject
            {
                ["channel"] = src.Channel.ToString(),
                ["repo"] = src.Repo ?? "",
                ["label"] = label,
                ["active"] = src.Channel == selected.Channel && string.Equals(src.Repo ?? "", selected.Repo ?? "", StringComparison.OrdinalIgnoreCase),
            });
        }

        string? error = null;
        List<OptiRelease> releases = [];
        try
        {
            releases = selected is (OptiChannel.Fork, { } repo) ? await OptiReleases.GetForkAsync(repo) : await OptiReleases.GetAsync(selected.Channel);
        }
        catch (Exception ex) { error = ex.Message; }

        var relArr = new JsonArray();
        foreach (var r in releases.Take(12))
        {
            bool mine = m is not null && m.Channel == r.Channel && m.Tag == r.Tag
                && (r.Channel != OptiChannel.Fork || string.Equals(m.Source, r.Repo, StringComparison.OrdinalIgnoreCase));
            var (blocks, commits) = ParseReleaseNotes(r.Notes);
            relArr.Add((JsonNode)new JsonObject
            {
                ["tag"] = r.Tag,
                ["title"] = r.Title.Length > 0 ? r.Title : r.Tag,
                ["date"] = r.Published.ToLocalTime().ToString("d MMM yyyy"),
                ["installed"] = mine,
                ["commits"] = commits > 0 ? L.N(commits, "{0} change", "{0} changes") : "",
                ["pageUrl"] = r.PageUrl,
                ["blocks"] = blocks,
            });
        }

        return new JsonObject
        {
            ["sources"] = srcArr,
            ["releases"] = relArr,
            ["error"] = error,
        };
    }

    static (JsonArray Blocks, int Commits) ParseReleaseNotes(string markdown)
    {
        var blocks = new JsonArray();
        var plain = new StringBuilder();
        var detail = new List<string>();
        JsonObject? currentCommit = null;
        int commits = 0;

        void FlushPlain()
        {
            if (plain.Length == 0) return;
            var lines = MarkdownText.ToLines(plain.ToString());
            if (lines.Count > 0) blocks.Add((JsonNode)new JsonObject { ["kind"] = "rich", ["lines"] = GameFeed.Lines(lines) });
            plain.Clear();
        }
        void FlushDetail()
        {
            if (currentCommit is null || detail.Count == 0) { detail.Clear(); currentCommit = null; return; }
            var joined = new List<string>();
            foreach (var d in detail)
            {
                bool item = ListItemRegex().IsMatch(d);
                if (joined.Count == 0 || item || d.Trim().Length == 0) joined.Add(d);
                else joined[^1] = joined[^1].TrimEnd() + " " + d.Trim();
            }
            var lines = MarkdownText.ToLines(string.Join("\n", joined));
            if (lines.Count > 0) currentCommit["detail"] = GameFeed.Lines(lines);
            detail.Clear();
            currentCommit = null;
        }

        foreach (var raw in markdown.Replace("\r", "").Split('\n'))
        {
            if (CommitLineRegex().Match(raw) is { Success: true } m)
            {
                FlushDetail();
                FlushPlain();
                commits++;
                var hash = m.Groups[1].Value;
                var author = m.Groups[4].Success ? m.Groups[4].Value.Trim() : "";
                string? color = null;
                if (author.Length > 0 && author.Length < 40)
                {
                    string[] palette = ["#22B8B0", "#E05CB8", "#F2B82E", "#3D9BFF", "#3FC26A", "#F07F2A"];
                    int idx = (int)((uint)author.Aggregate(17, (h, ch) => h * 31 + char.ToLowerInvariant(ch)) % (uint)palette.Length);
                    color = palette[idx];
                }
                currentCommit = new JsonObject
                {
                    ["kind"] = "commit",
                    ["hash"] = hash.Length > 8 ? hash[..8] : hash,
                    ["url"] = m.Groups[2].Value,
                    ["lines"] = GameFeed.Lines(MarkdownText.ToLines(m.Groups[3].Value), 4),
                    ["author"] = author.Length > 0 && author.Length < 40 ? author : null,
                    ["color"] = color,
                };
                blocks.Add((JsonNode)currentCommit);
                continue;
            }
            if (currentCommit is not null && QuoteLineRegex().Match(raw) is { Success: true } q)
            {
                detail.Add(q.Groups[1].Value);
                continue;
            }
            if (currentCommit is not null && raw.Trim().Length == 0) continue;
            FlushDetail();
            plain.AppendLine(raw);
        }
        FlushDetail();
        FlushPlain();
        return (blocks, commits);
    }
}
