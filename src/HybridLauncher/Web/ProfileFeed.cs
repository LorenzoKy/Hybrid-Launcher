using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Achievements;
using HybridLauncher.Core.Media;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// Profile dashboard in the web UI: sums up games, play time, 14-day sessions, most played, achievement progress, latest
/// unlocks and linked launchers, plus profile management (create/edit with React cropper, switch, remove) and "See all" lists.
/// </summary>
internal static class ProfileFeed
{
    static double[] _twoWeeks = new double[14];
    static List<SessionRow> _twoWeekGames = [];
    static bool _sessionsLoaded;
    static readonly Dictionary<string, Game> OwnedGames = new(StringComparer.OrdinalIgnoreCase);

    sealed record SessionRow(string Id, double Minutes, int Count, DateTime Last);

    public static void Register()
    {
        Library.StatsReady += Changed;
        Library.OwnedStatsReady += Changed;
        Library.UnlocksChanged += Changed;
        Profiles.Changed += Changed;
        AppState.GamesChanged += Changed;

        WebBridge.On("bp.achFromHub", a =>
        {
            var id = WebBridge.Str(a, "gameId");
            if (!string.IsNullOrEmpty(id)) Log.Info($"BigPicture Hub -> Achievements: gameId={id}");
        });

        WebBridge.On("profile.switch", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (AppState.Settings.Profiles.FirstOrDefault(p => p.Id == id) is { } p) Profiles.Switch(p);
        });

        WebBridge.On("profile.remove", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (AppState.Settings.Profiles.FirstOrDefault(p => p.Id == id) is { } p) Profiles.Remove(p);
        });

        WebBridge.On("profile.pickPicture", async _ =>
        {
            if (App.Window is not { } w) return null;
            var file = await Pickers.PickFileAsync(w, ".png", ".jpg", ".jpeg", ".webp", ".bmp", ".gif");
            if (file is null || !File.Exists(file)) return null;
            var bytes = await File.ReadAllBytesAsync(file);
            var ext = Path.GetExtension(file).TrimStart('.').ToLowerInvariant();
            var mime = ext == "jpg" ? "jpeg" : ext;
            return new JsonObject { ["dataUrl"] = $"data:image/{mime};base64,{Convert.ToBase64String(bytes)}" };
        });

        WebBridge.On("profile.save", async a =>
        {
            var id = WebBridge.Str(a, "id");
            var name = WebBridge.Str(a, "name").Trim();
            var croppedDataUrl = a["croppedDataUrl"] is JsonValue cv && cv.TryGetValue<string>(out var cs) ? cs : null;
            if (string.IsNullOrEmpty(name)) return new JsonObject { ["ok"] = false };

            var existing = string.IsNullOrEmpty(id) ? null : AppState.Settings.Profiles.FirstOrDefault(p => p.Id == id);
            var profile = existing ?? new UserProfile();
            profile.Name = name;

            if (!string.IsNullOrEmpty(croppedDataUrl) && croppedDataUrl.Contains(",", StringComparison.Ordinal))
            {
                try
                {
                    var b64 = croppedDataUrl[(croppedDataUrl.IndexOf(',') + 1)..];
                    var bytes = Convert.FromBase64String(b64);
                    Directory.CreateDirectory(AppInfo.ProfilesDir);
                    var target = Path.Combine(AppInfo.ProfilesDir, $"{profile.Id}-{DateTime.UtcNow:yyyyMMddHHmmssfff}.png");
                    await File.WriteAllBytesAsync(target, bytes);
                    var old = profile.Picture;
                    profile.Picture = target;
                    if (old is not null && !old.Equals(target, StringComparison.OrdinalIgnoreCase) && File.Exists(old))
                        try { File.Delete(old); } catch { }
                }
                catch (Exception ex) { Log.Warn($"Profile picture save: {ex.Message}"); }
            }

            if (existing is null) Profiles.Add(profile);
            else
            {
                SettingsStore.Save();
                Changed();
                ShellFeed.Changed();
            }
            return new JsonObject { ["ok"] = true, ["id"] = profile.Id };
        });

        WebBridge.On("profile.toggleHidden", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (string.IsNullOrEmpty(id)) return;
            if (!AppState.Settings.HiddenFromStats.Remove(id))
                AppState.Settings.HiddenFromStats.Add(id);
            SettingsStore.Save();
            Changed();
        });

        WebBridge.On("profile.openGame", a =>
        {
            var id = WebBridge.Str(a, "id");
            if (AppState.Find(id) is { } installed && !installed.NotInstalled) App.Window?.OpenGameFromWeb(id);
            else if (OwnedLibrary.Find(id) is { } owned) OwnedLibrary.Open(owned);
            else App.Window?.OpenGameFromWeb(id);
        });

        WebBridge.On("profile.signIn", async a =>
        {
            if (!Enum.TryParse<GameStore>(WebBridge.Str(a, "store"), out var store)) return;
            try
            {
                string? done = store == GameStore.Xbox
                    ? await AccountSignIn.XboxAsync()
                    : await AccountSignIn.RunAsync(store);
                if (done is null) return;
                await OwnedLibrary.LoadAsync(force: true);
                App.Window?.RefreshList();
                Changed();
                if (App.Window?.DispatcherQueue is { } dq) _ = Library.LoadOwnedStatsAsync(dq);
            }
            catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
        });

        WebBridge.On("profile.list", a => Task.FromResult<JsonNode?>(BuildList(WebBridge.Str(a, "which"))));
    }

    public static void Shown()
    {
        if (App.Window?.DispatcherQueue is { } dq)
        {
            _ = Library.LoadStatsAsync(dq);
            _ = LoadOwnedAndSessionsAsync(dq);
        }
        Push();
    }

    static async Task LoadOwnedAndSessionsAsync(DispatcherQueue dq)
    {
        try
        {
            await OwnedLibrary.LoadAsync();
            dq.TryEnqueue(() => Changed());
            _ = Library.LoadOwnedStatsAsync(dq);
            await ReadSessionsAsync();
        }
        catch (Exception ex) { Log.Warn($"Profile owned/sessions: {ex.Message}"); }
    }

    static async Task ReadSessionsAsync()
    {
        try
        {
            var today = DateTime.Now.Date;
            var since = today.AddDays(-13);
            var sessions = await Task.Run(SessionLog.Everything);
            var days = new double[14];
            foreach (var s in sessions)
            {
                int i = DateOnly.FromDateTime(today).DayNumber - DateOnly.FromDateTime(s.Start.ToLocalTime()).DayNumber;
                if (i is >= 0 and < 14) days[13 - i] += s.Minutes;
            }
            var byGame = sessions.Where(s => s.Start.ToLocalTime() >= since)
                .GroupBy(s => s.GameId, StringComparer.OrdinalIgnoreCase)
                .Select(g => new SessionRow(g.Key, g.Sum(s => s.Minutes), g.Count(), g.Max(s => s.Start.ToLocalTime())))
                .OrderByDescending(x => x.Minutes).ToList();
            _twoWeeks = days;
            _twoWeekGames = byGame;
            _sessionsLoaded = true;
            Changed();
        }
        catch (Exception ex) { Log.Warn($"Profile sessions: {ex.Message}"); }
    }

    public static void Changed() => WebFeeds.Later("profile", () => Push());

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("ProfileFeed.Push");
        if (!_sessionsLoaded) _ = ReadSessionsAsync();
        WebFeeds.Send("profile", Build(), force);
    }

    static Game OwnedAsGame(OwnedGame o) => OwnedGames.TryGetValue(o.Id, out var g) ? g : OwnedGames[o.Id] = OwnedLibrary.AsGame(o);

    static (List<Game> All, int Installed) AllGames()
    {
        var installed = AppState.VisibleGames.Where(g => !g.NotInstalled).ToList();
        var all = new List<Game>(installed);
        if (OwnedLibrary.IsLoaded)
        {
            var hidden = AppState.Settings.HiddenGames;
            foreach (var o in OwnedLibrary.NotInstalled())
                if (!hidden.Contains(o.Id)) all.Add(AppState.FindAny(o.Id) ?? OwnedAsGame(o));
        }
        return (all, installed.Count);
    }

    static bool IsHidden(Game g) => AppState.Settings.HiddenFromStats.Contains(g.Id);

    static JsonObject Build()
    {
        var profile = Profiles.Active;
        var (games, installedCount) = AllGames();
        var rows = games.Select(g => (Game: g, Stats: Library.StatsOf(g.Id)))
            .Where(x => x.Stats is not null)
            .Select(x => (x.Game, Stats: x.Stats!))
            .ToList();

        long minutes = rows.Sum(r => r.Stats.Minutes);
        int got = rows.Sum(r => r.Stats.AchUnlocked), all = rows.Sum(r => r.Stats.AchTotal);
        var withAch = rows.Where(r => r.Stats.AchTotal > 0).ToList();
        int perfect = withAch.Count(r => r.Stats.AchUnlocked >= r.Stats.AchTotal);
        double avg = withAch.Count > 0 ? withAch.Average(r => 100.0 * r.Stats.AchUnlocked / r.Stats.AchTotal) : 0;
        int played = rows.Count(r => r.Stats.Minutes > 0);
        int weekGames = rows.Count(r => r.Stats.LastPlayed is { } lp && (DateTime.Now - lp).TotalDays < 7);

        var topGame = rows.Where(r => !IsHidden(r.Game)).OrderByDescending(r => r.Stats.Minutes).FirstOrDefault();
        string? heroUrl = topGame.Game is { } tg && topGame.Stats?.Minutes > 0 ? WebFiles.Url("hero", tg.Id) : null;

        var facts = new List<string>();
        if (profile is not null) facts.Add(L.F("Member since {0}", profile.Created.ToLocalTime().ToString("MMMM yyyy")));
        facts.Add(L.N(games.Count, "{0} game", "{0} games"));
        if (games.Count > installedCount) facts.Add(L.F("{0} installed", installedCount));
        if (minutes >= 60) facts.Add(L.F("{0:#,0} h played", Math.Round(minutes / 60.0)));

        var allProfiles = new JsonArray();
        foreach (var pr in AppState.Settings.Profiles)
        {
            string? av = pr.Picture is { } pic && File.Exists(pic)
                ? WebFiles.Url("avatar", pr.Id, ((uint)HashCode.Combine(pic, File.GetLastWriteTimeUtc(pic).Ticks)).ToString("x"))
                : null;
            allProfiles.Add((JsonNode)new JsonObject
            {
                ["id"] = pr.Id,
                ["name"] = pr.Name,
                ["initials"] = Profiles.Initials(pr.Name),
                ["avatar"] = av,
                ["active"] = profile?.Id == pr.Id,
            });
        }

        // 14-day activity
        var today = DateTime.Now.Date;
        var daysArr = new JsonArray();
        double maxDay = Math.Max(30, _twoWeeks.Length > 0 ? _twoWeeks.Max() : 30);
        double total14 = _twoWeeks.Sum();
        for (int i = 0; i < 14; i++)
        {
            var day = today.AddDays(i - 13);
            double m = _twoWeeks[i];
            daysArr.Add((JsonNode)new JsonObject
            {
                ["label"] = day.ToString("ddd")[..1].ToUpperInvariant(),
                ["today"] = day == today,
                ["minutes"] = m,
                ["share"] = m <= 0 ? 0 : Math.Max(0.04, m / maxDay),
                ["tip"] = $"{day:dddd d MMM}\n{(m < 1 ? L.T("Not played") : Library.ShortTime((long)Math.Round(m)))}",
            });
        }

        // Most played (top 8)
        var playedVisible = rows.Where(r => r.Stats.Minutes > 0 && !IsHidden(r.Game)).OrderByDescending(r => r.Stats.Minutes).ToList();
        long mostMin = Math.Max(1, playedVisible.FirstOrDefault().Stats?.Minutes ?? 1);
        var mostPlayed = new JsonArray();
        foreach (var r in playedVisible.Take(8))
        {
            mostPlayed.Add((JsonNode)new JsonObject
            {
                ["id"] = r.Game.Id,
                ["title"] = r.Game.Title,
                ["cover"] = CoverUrl(r.Game),
                ["share"] = r.Stats.Minutes / (double)mostMin,
                ["time"] = Library.ShortTime(r.Stats.Minutes),
            });
        }

        // Achievement progress (top 10)
        var achAll = rows.Where(r => r.Stats.AchTotal > 0 && !IsHidden(r.Game))
            .OrderByDescending(r => (double)r.Stats.AchUnlocked / r.Stats.AchTotal)
            .ThenByDescending(r => r.Stats.AchUnlocked).ToList();
        var topAch = achAll.Take(10).ToList();
        Dictionary<string, string>? historyLatest = null;
        if (topAch.Any(r => r.Stats.AchUnlocked > 0 && string.IsNullOrWhiteSpace(r.Stats.LatestAch)))
        {
            historyLatest = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
            foreach (var h in AchievementHistory.All())
                if (!string.IsNullOrWhiteSpace(h.GameId) && !string.IsNullOrWhiteSpace(h.Name))
                    historyLatest.TryAdd(h.GameId, h.Name);
        }
        var achProgress = new JsonArray();
        foreach (var r in topAch)
        {
            double share = (double)r.Stats.AchUnlocked / r.Stats.AchTotal;
            string? latest = !string.IsNullOrWhiteSpace(r.Stats.LatestAch)
                ? r.Stats.LatestAch
                : r.Stats.AchUnlocked > 0 && historyLatest is not null && historyLatest.TryGetValue(r.Game.Id, out var hn) ? hn : null;
            achProgress.Add((JsonNode)new JsonObject
            {
                ["id"] = r.Game.Id,
                ["title"] = r.Game.Title,
                ["cover"] = CoverUrl(r.Game),
                ["unlocked"] = r.Stats.AchUnlocked,
                ["total"] = r.Stats.AchTotal,
                ["share"] = share,
                ["platinum"] = share >= 1,
                ["text"] = $"{r.Stats.AchUnlocked} / {r.Stats.AchTotal}  ·  {share * 100:0}%",
                ["latest"] = latest,
            });
        }

        // Latest unlocks (top 8)
        var unlocks = new JsonArray();
        foreach (var u in Library.Unlocks.Take(8))
        {
            string tier = u.Item.GlobalPercent switch { null or >= 30 => "Bronze", >= 10 => "Silver", _ => "Gold" };
            unlocks.Add((JsonNode)new JsonObject
            {
                ["name"] = u.Item.Name,
                ["description"] = u.Item.Description,
                ["game"] = u.Game.Title,
                ["gameId"] = u.Game.Id,
                ["when"] = u.At.ToString("d MMM"),
                ["at"] = new DateTimeOffset(u.At).ToUnixTimeMilliseconds(),
                ["tier"] = tier,
                ["icon"] = WebFiles.Img(u.Item.IconUrl, "ach"),
            });
        }
        int weekUnlocks = Library.UnlocksThisWeek + Library.OwnedUnlocksThisWeek;

        // Launchers
        var byStore = games.GroupBy(g => StoreLogos.GroupOf(g).Key).ToDictionary(g => g.Key, g => g.ToList());
        var stores = new[] { GameStore.Steam, GameStore.Epic, GameStore.Gog, GameStore.Xbox, GameStore.Ubisoft, GameStore.Ea, GameStore.Rockstar };
        var launchers = new JsonArray();
        foreach (var store in stores)
        {
            var list = byStore.GetValueOrDefault("store:" + store) ?? [];
            bool signable = store is GameStore.Steam or GameStore.Epic or GameStore.Gog or GameStore.Xbox;
            bool signedIn = store switch
            {
                GameStore.Steam => SteamAccount.SignedIn,
                GameStore.Epic => EpicAccount.SignedIn,
                GameStore.Gog => GogAccount.SignedIn,
                GameStore.Xbox => Core.Achievements.XboxAccount.SignedIn,
                _ => false,
            };
            if (list.Count == 0 && !signable) continue;
            int inst = list.Count(g => !g.NotInstalled);
            string who = store switch
            {
                GameStore.Steam => AppState.Settings.Accounts.SteamName ?? "",
                GameStore.Epic => AppState.Settings.Accounts.EpicName ?? "",
                GameStore.Gog => AppState.Settings.Accounts.GogName ?? "",
                GameStore.Xbox => Core.Achievements.XboxAccount.Gamertag ?? "",
                _ => "",
            };
            string count = list.Count == 0 ? L.T("No games yet")
                : list.Count > inst ? L.F("{0} games, {1} installed", list.Count, inst) : L.N(list.Count, "{0} game", "{0} games");
            string note = signedIn ? (who.Length > 0 ? L.F("Signed in as {0}", who) : L.T("Signed in"))
                : signable ? store == GameStore.Xbox ? L.T("Sign in to see your Xbox achievements") : L.T("Sign in to see your whole library")
                : L.T("Installed games only");
            launchers.Add((JsonNode)new JsonObject
            {
                ["store"] = store.ToString(),
                ["label"] = StoreLogos.Label(store),
                ["folder"] = false,
                ["count"] = count,
                ["note"] = note,
                ["signedIn"] = signedIn,
                ["canSignIn"] = signable && !signedIn,
            });
        }
        foreach (var (_, list) in byStore.Where(k => !k.Key.StartsWith("store:", StringComparison.Ordinal) || k.Key == "store:" + GameStore.Custom))
        {
            var g = StoreLogos.GroupOf(list[0]);
            launchers.Add((JsonNode)new JsonObject
            {
                ["store"] = list[0].Store.ToString(),
                ["label"] = g.Label,
                ["folder"] = g.Folder is not null,
                ["count"] = L.N(list.Count, "{0} game", "{0} games"),
                ["note"] = "",
                ["signedIn"] = false,
                ["canSignIn"] = false,
            });
        }

        string? activeAvatar = profile?.Picture is { } ap && File.Exists(ap)
            ? WebFiles.Url("avatar", profile.Id, ((uint)HashCode.Combine(ap, File.GetLastWriteTimeUtc(ap).Ticks)).ToString("x"))
            : null;

        return new JsonObject
        {
            ["profile"] = profile is null ? null : new JsonObject
            {
                ["id"] = profile.Id,
                ["name"] = profile.Name,
                ["initials"] = Profiles.Initials(profile.Name),
                ["avatar"] = activeAvatar,
            },
            ["profiles"] = allProfiles,
            ["hero"] = heroUrl,
            ["facts"] = string.Join("  ·  ", facts),
            ["stats"] = new JsonObject
            {
                ["gamesValue"] = games.Count.ToString("#,0"),
                ["gamesLabel"] = L.N(games.Count, "game", "games"),
                ["gamesNote"] = games.Count > installedCount
                    ? L.F("{0} installed", installedCount) + "  ·  " + L.N(played, "{0} played", "{0} played")
                    : L.N(played, "{0} played", "{0} played"),
                ["hoursValue"] = (minutes / 60.0).ToString("#,0"),
                ["hoursLabel"] = L.T("hours played"),
                ["hoursNote"] = weekGames > 0 ? L.N(weekGames, "{0} game this week", "{0} games this week") : "",
                ["achValue"] = got.ToString("#,0"),
                ["achLabel"] = L.T("achievements"),
                ["achNote"] = all > 0 ? L.F("of {0:#,0}", all) : "",
                ["avgValue"] = $"{avg:0}%",
                ["avgLabel"] = L.T("average completion"),
                ["avgNote"] = withAch.Count > 0 ? L.N(withAch.Count, "over {0} game", "over {0} games") : "",
                ["perfectValue"] = perfect.ToString(),
                ["perfectLabel"] = L.T("perfect games"),
                ["perfectNote"] = L.T("every achievement unlocked"),
            },
            ["activity"] = new JsonObject
            {
                ["total"] = total14 >= 1 ? L.F("{0} in 14 days", Library.ShortTime((long)Math.Round(total14))) : "",
                ["days"] = daysArr,
            },
            ["mostPlayed"] = mostPlayed,
            ["mostPlayedHasMore"] = playedVisible.Count > 8 || rows.Any(r => IsHidden(r.Game)),
            ["achProgress"] = achProgress,
            ["achProgressHasMore"] = achAll.Count > 10,
            ["achSummary"] = new JsonObject
            {
                ["unlocked"] = got,
                ["total"] = all,
                ["avg"] = Math.Round(avg),
                ["perfect"] = perfect,
                ["tracked"] = achAll.Count,
                ["gamesCount"] = games.Count,
            },
            ["perfectNote"] = perfect > 0 ? L.N(perfect, "{0} perfect game", "{0} perfect games") : "",
            ["unlocks"] = unlocks,
            ["unlocksWeek"] = weekUnlocks > 0 ? L.N(weekUnlocks, "{0} this week", "{0} this week") : "",
            ["launchers"] = launchers,
        };
    }

    static string CoverUrl(Game g) => WebFiles.Url(g.NotInstalled && AppState.Find(g.Id) is null ? "owned" : "cover", g.Id);

    static JsonObject BuildList(string which)
    {
        var (games, _) = AllGames();
        var rows = games.Select(g => (Game: g, Stats: Library.StatsOf(g.Id)))
            .Where(x => x.Stats is not null)
            .Select(x => (x.Game, Stats: x.Stats!))
            .ToList();
        var items = new JsonArray();
        string title = "", subtitle = "";

        if (which == "played")
        {
            var played = rows.Where(r => r.Stats.Minutes > 0).OrderByDescending(r => r.Stats.Minutes).ToList();
            var shown = played.Where(r => !IsHidden(r.Game)).ToList();
            var hidden = played.Where(r => IsHidden(r.Game)).ToList();
            long most = Math.Max(1, played.FirstOrDefault().Stats?.Minutes ?? 1);
            int idx = 0;
            foreach (var r in shown)
            {
                idx++;
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = r.Game.Id,
                    ["rank"] = $"#{idx}",
                    ["title"] = r.Game.Title,
                    ["cover"] = CoverUrl(r.Game),
                    ["share"] = r.Stats.Minutes / (double)most,
                    ["value"] = Library.ShortTime(r.Stats.Minutes),
                    ["note"] = r.Stats.LastPlayed is { } at ? L.F("Last played {0}", Playtime.FormatLast(at)) : "",
                    ["hidden"] = false,
                    ["platinum"] = false,
                });
            }
            foreach (var r in hidden)
            {
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = r.Game.Id,
                    ["rank"] = "–",
                    ["title"] = r.Game.Title,
                    ["cover"] = CoverUrl(r.Game),
                    ["share"] = r.Stats.Minutes / (double)most,
                    ["value"] = Library.ShortTime(r.Stats.Minutes),
                    ["note"] = L.T("Hidden from Most played"),
                    ["hidden"] = true,
                    ["platinum"] = false,
                });
            }
            title = L.T("Most played");
            subtitle = L.F("{0} played, {1} in all", L.N(shown.Count, "{0} game", "{0} games"), Library.ShortTime(played.Sum(r => r.Stats.Minutes)));
        }
        else if (which == "weeks")
        {
            double most = Math.Max(1, _twoWeekGames.FirstOrDefault()?.Minutes ?? 1);
            double total = 0;
            foreach (var x in _twoWeekGames)
            {
                var game = AppState.FindAny(x.Id) ?? games.FirstOrDefault(g => g.Id.Equals(x.Id, StringComparison.OrdinalIgnoreCase));
                if (game is null || IsHidden(game)) continue;
                total += x.Minutes;
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = game.Id,
                    ["rank"] = $"#{items.Count + 1}",
                    ["title"] = game.Title,
                    ["cover"] = CoverUrl(game),
                    ["share"] = x.Minutes / most,
                    ["value"] = Library.ShortTime((long)Math.Round(x.Minutes)),
                    ["note"] = L.N(x.Count, "{0} session", "{0} sessions") + "  ·  " + L.F("last {0}", Playtime.FormatLast(x.Last)),
                    ["hidden"] = false,
                    ["platinum"] = false,
                });
            }
            title = L.T("The last two weeks");
            subtitle = items.Count == 0 ? L.T("No game played in the last 14 days.") : L.F("{0} in 14 days", Library.ShortTime((long)Math.Round(total)));
        }
        else
        {
            var list = rows.Where(r => r.Stats.AchTotal > 0 && !IsHidden(r.Game))
                .OrderByDescending(r => (double)r.Stats.AchUnlocked / r.Stats.AchTotal)
                .ThenByDescending(r => r.Stats.AchUnlocked).ToList();
            int got = list.Sum(r => r.Stats.AchUnlocked);
            foreach (var r in list)
            {
                double share = (double)r.Stats.AchUnlocked / r.Stats.AchTotal;
                items.Add((JsonNode)new JsonObject
                {
                    ["id"] = r.Game.Id,
                    ["rank"] = $"#{items.Count + 1}",
                    ["title"] = r.Game.Title,
                    ["cover"] = CoverUrl(r.Game),
                    ["share"] = share,
                    ["value"] = $"{r.Stats.AchUnlocked} / {r.Stats.AchTotal}  ·  {share * 100:0}%",
                    ["note"] = StoreLogos.Label(r.Game.Store),
                    ["hidden"] = false,
                    ["platinum"] = share >= 1,
                });
            }
            title = L.T("Achievement progress");
            subtitle = L.F("{0} achievements over {1}", got.ToString("#,0"), L.N(list.Count, "{0} game", "{0} games"));
        }

        return new JsonObject
        {
            ["which"] = which,
            ["title"] = title,
            ["subtitle"] = subtitle,
            ["items"] = items,
        };
    }
}
