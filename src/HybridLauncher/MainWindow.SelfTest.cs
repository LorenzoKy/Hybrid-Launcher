using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// The self-test (--selftest, run by Tools\progetti\mod-manager\run-selftest.ps1 on a scratch data folder): it walks the web
/// pages as a user would, through the same commands the pages send, and checks each step in the page itself (window.hlTest in
/// test.ts: the route shown, the page's own errors, what is on it). The log's "Self-test FAILED: …" lines and the closing
/// "Self-test finished: N failure(s)" are what the script reads.
///
/// HL_SELFTEST_ONLY picks steps by the start of their names; HL_SELFTEST_QUICK leaves out the repeats; HL_SELFTEST_REAL walks
/// a copy of the real library read-only (writing steps only on fake games, <see cref="IsScratchGame"/>); HL_SHOTS keeps a
/// picture of the page after each step.
/// </summary>
public sealed partial class MainWindow
{
    /// <summary>The DOM elements a page may hold (docs/memory.md): a page that builds every row of a long list fails here.</summary>
    const int DomBudget = 15000;

    /// <summary>The app's own private memory after the walk, in MB (the browser's processes are logged apart).</summary>
    const int AppMemoryBudgetMb = 420;

    public async Task RunSelfTestAsync()
    {
        int failures = 0;
        var shots = Environment.GetEnvironmentVariable("HL_SHOTS");
        int shot = 0;
        var only = (Environment.GetEnvironmentVariable("HL_SELFTEST_ONLY") ?? "").Split(',', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        bool quick = Environment.GetEnvironmentVariable("HL_SELFTEST_QUICK") == "1";
        bool real = Environment.GetEnvironmentVariable("HL_SELFTEST_REAL") == "1";
        string[] quickSkip = ["pop-up look ", "pop-up platinum ", "settings tab ", "page game "];
        UiPerf.EnableDetailed();

        bool uiErrorsCounted = false;
        void Fail(string what, string why)
        {
            failures++;
            Log.Error($"Self-test FAILED: {what}: {why}");
        }

        // "-Only real" (run-selftest -RealLibrary): the read-only walk through Library, Downloads, My PC and the real games' pages;
        // before, no step started with "real", so that run checked nothing.
        bool realWalk = real && only.Any(o => o.StartsWith("real", StringComparison.OrdinalIgnoreCase));
        string[] realSteps = ["library", "downloads", "my pc", "page "];
        bool Wanted(string what) =>
            (only.Length == 0 || only.Any(o => what.StartsWith(o, StringComparison.OrdinalIgnoreCase))
             || realWalk && realSteps.Any(r => what.StartsWith(r, StringComparison.OrdinalIgnoreCase)))
            && !(quick && only.Length == 0 && quickSkip.Any(q => what.StartsWith(q, StringComparison.OrdinalIgnoreCase)));

        async Task Step(string what, Func<Task> action, int waitMs = 700, string? route = null)
        {
            if (!Wanted(what)) return;
            int errorsBefore = App.UiErrors;
            try
            {
                await action();
                await SettleAsync(waitMs);
                // The page's own view of the step: its route, and no script error since the last step.
                var state = await PageStateAsync();
                if (state is null) throw new InvalidOperationException("the page does not answer");
                if (route is not null && state.Value.Route != route) throw new InvalidOperationException($"the page shows \"{state.Value.Route}\", not \"{route}\"");
                if (state.Value.Errors.Length > 0) throw new InvalidOperationException("the page reported: " + state.Value.Errors);
                if (state.Value.Nodes > DomBudget) throw new InvalidOperationException($"the page holds {state.Value.Nodes} elements (budget {DomBudget})");
                if (App.UiErrors > errorsBefore) throw new InvalidOperationException("the app showed \"Something went wrong\"");
                Log.Info($"Self-test: {what} ({state.Value.Nodes} elements)");
                if (!string.IsNullOrWhiteSpace(shots)) await SaveShotAsync(Path.Combine(shots, $"{++shot:000}-{string.Concat(what.Split(Path.GetInvalidFileNameChars()))}.png"));
            }
            catch (Exception ex)
            {
                failures++;
                Log.Error($"Self-test FAILED: {what}", ex);
            }
        }
        Task Do(string what, Action action, int waitMs = 700, string? route = null) => Step(what, () => { action(); return Task.CompletedTask; }, waitMs, route);

        // The pages first: the browser up and the start page's hello.
        for (int i = 0; i < 200 && !WebHost.Ready; i++) await Task.Delay(100);
        if (!WebHost.Ready) { Fail("start", "the pages did not load in 20 s"); End(); return; }
        for (int i = 0; i < 100 && AppState.Games.Count == 0; i++) await Task.Delay(200);
        if (Environment.GetEnvironmentVariable("HL_SELFTEST_SANDBOX") == "1" && !SelfTestSandboxHolds()) { failures++; End(); return; }

        var games = AppState.VisibleGames.Where(g => !g.NotInstalled && (!real || IsScratchGame(g))).ToList();
        var realGames = AppState.VisibleGames.Where(g => !g.NotInstalled && !IsScratchGame(g)).ToList();
        Mem("start");

        // ---------- the pages ----------
        await Do("library", OpenLibrary, 2500, "library");
        await Do("library search", () => SetSearchFromWeb("a"), 600, "library");
        await Do("library search cleared", () => SetSearchFromWeb(""), 600, "library");
        var savedFilter = AppState.Settings.Library;
        foreach (var sort in new[] { "recent", "added", "playtime", "achievements", "tech", "name" })
            await Do($"library sort {sort}", () => { AppState.Settings.Library = new LibraryFilter { Sort = sort, GroupByLauncher = sort != "tech" }; RefreshLibrary(); RefreshList(); }, 500, "library");
        await Do("library filters", () => { AppState.Settings.Library = new LibraryFilter { OptiOnly = true, Tech = { "DLSS" } }; RefreshLibrary(); RefreshList(); }, 500, "library");
        string? testCollection = null;
        if (games.FirstOrDefault() is { } inCollection)
        {
            await Do("library collections: one game", () =>
            {
                testCollection = GameCollections.Create("Self-test collection").Id;
                AppState.SetInCollection(testCollection, inCollection.Id, true);
                AppState.Settings.Library = new LibraryFilter { Collection = testCollection };
                RefreshLibrary();
                RefreshList();
            }, 800, "library");
            await Step("library collections: shown", async () =>
            {
                int covers = await CountAsync(".cover, [data-cover]");
                if (covers != 1) throw new InvalidOperationException($"{covers} covers shown for a collection of one game");
            }, 200, "library");
            await Do("library favorites", () => { AppState.Settings.Library = new LibraryFilter { Collection = GameCollections.Favorites }; RefreshLibrary(); RefreshList(); }, 500, "library");
        }
        AppState.Settings.Library = savedFilter;
        if (testCollection is not null) { GameCollections.Delete(testCollection); AppState.CollectionsEdited(); }
        RefreshLibrary();
        RefreshList();
        // Pretend downloads for the pictures (run-selftest -Samples): one moving, one queued, one paused, one done; nothing downloaded.
        if (Environment.GetEnvironmentVariable("HL_SAMPLE_DOWNLOADS") == "1") HybridLauncher.Core.Accounts.Downloads.AddSamples();
        await Do("downloads", OpenDownloads, 2500, "downloads");
        // With a store sign-in copied in (run-selftest -Account steam): a check of the real games' updates that only lists them
        // (start: false, nothing downloaded); Downloads must show each one found with its Update button (3.0.0-rc.2, Apex Legends).
        if (GameUpdater.CanCheck && Environment.GetEnvironmentVariable("HL_SELFTEST_UPDATES") == "1")
            await Step("downloads update check", async () =>
            {
                while (GameUpdater.Checking) await Task.Delay(250);
                await GameUpdater.CheckNowAsync(evenIfOff: true, start: false);
                var found = GameUpdater.Available;
                Log.Info("Self-test update check: " + (found.Count == 0 ? "none" : string.Join(", ", found.Select(p => $"{p.Name} {p.From} → {p.Latest}"))));
                if (found.Count == 0) return;
                string? got = null;
                for (int i = 0; i < 20; i++)
                {
                    got = await WebHost.EvalAsync("document.body.innerText");
                    if (found.All(p => got.Contains(p.Name.Replace("\"", "\\\""), StringComparison.Ordinal))) return;
                    await Task.Delay(250);
                }
                throw new InvalidOperationException($"Downloads does not list every update found ({string.Join(", ", found.Select(p => p.Name))})");
            }, 1500, "downloads");
        // The download in progress shows its game's art (Steam's library hero) behind the card, as DownloadsPage.BuildHero.
        if (Environment.GetEnvironmentVariable("HL_SAMPLE_DOWNLOADS") == "1")
            await Step("downloads hero art", async () =>
            {
                string? got = null;
                for (int i = 0; i < 20; i++)
                {
                    got = await WebHost.EvalAsync("(() => { const i = document.querySelector('.dl-hero-art'); if (!i) return 'none'; return i.complete && i.naturalWidth > 0 && +getComputedStyle(i).opacity > 0.5 ? 'ok' : 'w' + i.naturalWidth + ' o' + getComputedStyle(i).opacity; })()");
                    if (got == "\"ok\"") return;
                    await Task.Delay(250);
                }
                throw new InvalidOperationException($"the art behind the download is not shown ({got})");
            }, 300, "downloads");
        await Do("my pc", OpenHardware, 2500, "hardware");
        await Do("profile", OpenProfile, 2000, "profile");
        foreach (var tab in new[] { "appearance", "features", "controller", "achievements", "notifications", "cloud", "storage", "about" })
            await Do($"settings tab {tab}", () => OpenSettings(tab), 900, "settings");
        await Do("back", GoBack, 600);
        await Do("forward", GoForward, 600);

        // ---------- game pages ----------
        bool tourAll = Environment.GetEnvironmentVariable("HL_SELFTEST_TOUR_ALL") == "1";
        var toured = real && only.Any(o => o.StartsWith("real", StringComparison.OrdinalIgnoreCase))
            ? realGames.Take(int.TryParse(Environment.GetEnvironmentVariable("HL_SELFTEST_REAL_GAMES"), out int n) && n > 0 ? n : 5).ToList()
            : games;
        for (int gi = 0; gi < toured.Count; gi++)
        {
            var g = toured[gi];
            await Do($"page {g.Name}", () => OpenGame(g.Id), 2500, "game");
            if (gi > 0 && !tourAll) continue;
            foreach (var t in GameTabs.Ordered().Where(t => !GameTabs.Hidden(t.Id, AppState.Settings.For(g.Id))))
            {
                await Do($"page game {g.Name} tab {t.Id}", () => GameFeed.ShowTab(t.Id), 1200, "game");
                // Each section of the tab (OptiScaler's Quick Panel, Settings, Wiki...; the Mods' ReShade, DLSS 5, DXVK...): scrolled
                // to as its sub-tab does, so every part is drawn, checked for script errors and in a picture of its own.
                if (g.NotInstalled || t.Id is not ("opti" or "mods" or "ultra")) continue;
                foreach (var sec in GameTabs.Sections(t.Id).Skip(1).Where(sec => t.Id != "ultra" || UltraFeed.ShowsSection(g.Id, sec.Id)))
                    await Step($"page game {g.Name} tab {t.Id} section {sec.Id}", async () =>
                    {
                        var id = $"sec-{t.Id}-{sec.Id}";
                        var found = await WebHost.EvalAsync($"(() => {{ const e = document.getElementById('{id}'); if (!e) return false; e.scrollIntoView({{ block: 'start' }}); return true; }})()");
                        if (found != "true") throw new InvalidOperationException($"the section #{id} is not on the page");
                    }, 900, "game");
            }
            await Do($"page game {g.Name} properties", () => ShowProperties(g.Id), 1200, "game");
            await Do($"page game {g.Name} properties closed", () => WebHost.Post("props.close", null), 400, "game");
        }
        if (toured.Count > 1)
            for (int round = 0; round < 3; round++)
                foreach (var g in toured.Take(6))
                    await Do($"pages churn {round} {g.Name}", () => OpenGame(g.Id), 500, "game");
        Mem("after game pages");

        // ---------- windows over the page ----------
        await Do("feature picker", () => SelfTestFeaturePicker(0), 1200);
        for (int i = 1; i <= Features.Presets.Length; i++)
        {
            int step = i;
            await Do($"feature picker preset {Features.Presets[step - 1].Id}", () => SelfTestFeaturePicker(step), 500);
        }
        await Do("feature picker everything", () => SelfTestFeaturePicker(Features.Presets.Length + 1), 800);
        await Do("what's new", () => _ = ShowWhatsNewAsync(), 1200);
        await Do("what's new closed", () => SelfTestWhatsNew(close: true), 500);
        if (games.Count > 0)
        {
            for (int i = 0; i < 14; i++)
            {
                int step = i;
                bool more = true;
                await Do($"tour {step}", () => more = SelfTestTourStep(step), 900);
                if (!more) break;
            }
            EndTour(markSeen: false);
        }

        // ---------- pop-ups ----------
        async Task PopupStep(string what, Action show)
        {
            await Step(what, async () =>
            {
                show();
                // On screen within a second and a half: the window made, the page drawn, the window uncovered.
                for (int i = 0; i < 30 && !AchievementPopup.OnScreen; i++) await Task.Delay(50);
                if (!AchievementPopup.OnScreen) throw new InvalidOperationException("the pop-up did not come on screen");
                await Task.Delay(900);
                if (!string.IsNullOrWhiteSpace(shots))
                {
                    Directory.CreateDirectory(shots);
                    using var ms = new MemoryStream();
                    if (await AchievementPopup.CaptureAsync(ms)) await File.WriteAllBytesAsync(Path.Combine(shots, $"popup-{string.Concat(what.Split(Path.GetInvalidFileNameChars()))}.png"), ms.ToArray());
                    // The same toast as the screen shows it, over whatever is behind it: see-through where it draws nothing.
                    if (AchievementPopup.CurrentHandle is { } popupWindow)
                        await ScreenShot.SaveAsync(popupWindow, 24, Path.Combine(shots, $"screen-{string.Concat(what.Split(Path.GetInvalidFileNameChars()))}.png"));
                }
            }, 300);
        }
        foreach (var look in AchievementPopup.Looks)
        {
            await PopupStep($"pop-up look {look}", () => AchievementPopup.ShowTest(look));
            await PopupStep($"pop-up platinum {look}", () => AchievementPopup.ShowTestPlatinum(look));
        }
        await PopupStep("pop-up progress", () => AchievementPopup.ShowReplacing(new Toast("Collector", L.T("Find every relic."), null, "Game: The game", 12, Progress: "5 / 10")));
        await Do("pop-ups closed", AchievementPopup.CloseAll, 500);

        // ---------- controller ----------
        if (games.FirstOrDefault() is { } padGame)
        {
            await Do("controller on a game page", () => OpenGame(padGame.Id), 1500, "game");
            foreach (var key in new[] { PadKey.Down, PadKey.Down, PadKey.Right, PadKey.RB, PadKey.LB, PadKey.RT, PadKey.LT, PadKey.Up })
                await Do($"controller {key}", () => Pad(key), 350, "game");
            await Do("controller back", () => this.Do(PadAction.Back), 600);
            await Do("controller section", () => StepSection(1), 900);
            await Do("controller home", HomePressed, 900);
        }

        // ---------- bigpicture ----------
        async Task<string> EvalStrAsync(string js)
        {
            var raw = await WebHost.EvalAsync(js);
            if (raw is null) return "";
            try { return System.Text.Json.JsonSerializer.Deserialize(raw, WebJson.Default.String) ?? ""; }
            catch { return raw.Trim('"'); }
        }

        await Step("bigpicture home", async () =>
        {
            ShellFeed.SetBigPicture(true);
            await Task.Delay(900);
            if (await CountAsync(".bp-root") != 1) throw new InvalidOperationException("Big Picture root did not mount");

            // Rapid carousel navigation checks smooth focusing with zero dropped focus
            for (int i = 0; i < 3; i++) { Pad(PadKey.Right); await Task.Delay(130); }
            for (int i = 0; i < 3; i++) { Pad(PadKey.Left); await Task.Delay(130); }
            await Task.Delay(260);
            var afterCarousel = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
            if (afterCarousel != "ok") throw new InvalidOperationException("Focus lost during rapid carousel navigation");

            Pad(PadKey.Down);
            await Task.Delay(250);

            var pillCheck = await EvalStrAsync("""
            (() => {
              const a = document.activeElement;
              if (!a || a === document.body || !a.closest('.bp-root')) return 'focus-lost';
              const play = document.querySelector('.bp-play-btn');
              if (!play) return 'ok-no-play';
              play.focus();
              const cs = getComputedStyle(play);
              const r = parseFloat(cs.borderTopLeftRadius) || 0;
              const h = play.getBoundingClientRect().height || 0;
              if (h > 0 && r < Math.min(20, h * 0.45)) return 'bad-radius:' + cs.borderTopLeftRadius + '/h=' + h;
              return 'ok';
            })()
            """);
            if (!pillCheck.StartsWith("ok", StringComparison.Ordinal))
                throw new InvalidOperationException($"Big Picture Home check failed: {pillCheck}");

            Pad(PadKey.Down);
            await Task.Delay(220);
            var afterDown = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
            if (afterDown != "ok") throw new InvalidOperationException("Focus lost after Down on Home");
            Pad(PadKey.Up);
            await Task.Delay(220);
            Pad(PadKey.Up);
            await Task.Delay(220);
        }, 300);

        await Step("bigpicture autosetup controller", async () =>
        {
            if (await CountAsync(".bp-strip-card.active") == 0) return;
            Pad(PadKey.A);
            await Task.Delay(380);
            Pad(PadKey.Right);
            await Task.Delay(180);
            Pad(PadKey.A);
            await Task.Delay(550);
            if (await CountAsync(".bp-auto-wrap") != 1) throw new InvalidOperationException("Auto-Setup did not open from Game Hub actions");

            if (await CountAsync(".bp-auto-shell") == 1)
            {
                for (int i = 0; i < 4; i++)
                {
                    var inNav = await EvalStrAsync("document.activeElement?.closest('.bp-auto-nav') ? '1' : '0'");
                    if (inNav == "1") break;
                    Pad(PadKey.Down);
                    await Task.Delay(180);
                }
                var navReached = await EvalStrAsync("document.activeElement?.closest('.bp-auto-nav') ? 'ok' : 'missed'");
                if (navReached != "ok") throw new InvalidOperationException("Controller Down did not reach .bp-auto-nav");

                Pad(PadKey.Right);
                await Task.Delay(200);
                var bodyReached = await EvalStrAsync("document.activeElement?.closest('.bp-auto-body') ? 'ok' : (document.activeElement?.className || 'none')");
                if (bodyReached != "ok") throw new InvalidOperationException($"Right from .bp-auto-nav did not enter .bp-auto-body (focused: {bodyReached})");

                Pad(PadKey.Down);
                await Task.Delay(180);
                var isStepper = await EvalStrAsync("document.activeElement?.matches('[data-bp-stepper]') ? '1' : '0'");
                if (isStepper == "1")
                {
                    Pad(PadKey.Right);
                    await Task.Delay(150);
                }
                var stillBody = await EvalStrAsync("document.activeElement?.closest('.bp-auto-body') ? 'ok' : 'escaped'");
                if (stillBody != "ok") throw new InvalidOperationException("Controller focus left .bp-auto-body unexpectedly");

                if (await CountAsync(".bp-auto-mod-actions button:not([disabled])") > 0)
                {
                    for (int i = 0; i < 6; i++)
                    {
                        var inRow = await EvalStrAsync("document.activeElement?.closest('.bp-auto-mod-actions') ? '1' : '0'");
                        if (inRow == "1") break;
                        Pad(PadKey.Down);
                        await Task.Delay(140);
                    }
                    var rowHit = await EvalStrAsync("document.activeElement?.closest('.bp-auto-mod-actions') ? 'ok' : 'missed'");
                    if (rowHit != "ok") throw new InvalidOperationException("Controller Down did not reach .bp-auto-mod-actions");
                    Pad(PadKey.Right);
                    await Task.Delay(140);
                    Pad(PadKey.Left);
                    await Task.Delay(140);
                }

                Pad(PadKey.B);
                await Task.Delay(220);
                var backToAutoNav = await EvalStrAsync("document.activeElement?.closest('.bp-auto-nav') ? 'ok' : (document.activeElement?.className || 'none')");
                if (backToAutoNav != "ok") throw new InvalidOperationException($"Back (B) from .bp-auto-body did not return to .bp-auto-nav (focused: {backToAutoNav})");

                // Up from top of auto-nav must reach hub-actions (Install / Read again / Clear / Uninstall all)
                for (int i = 0; i < 8; i++)
                {
                    var inHub = await EvalStrAsync("document.activeElement?.closest('[data-bp-zone=\"hub-actions\"]') ? '1' : '0'");
                    if (inHub == "1") break;
                    Pad(PadKey.Up);
                    await Task.Delay(140);
                }
                var hubReached = await EvalStrAsync("document.activeElement?.closest('[data-bp-zone=\"hub-actions\"]') ? 'ok' : 'missed'");
                if (hubReached != "ok") throw new InvalidOperationException("Controller Up from .bp-auto-nav did not reach [data-bp-zone='hub-actions']");
            }

            for (int i = 0; i < 3 && await CountAsync(".bp-carousel") == 0; i++)
            {
                Pad(PadKey.B);
                await Task.Delay(260);
            }
            if (await CountAsync(".bp-carousel") != 1) throw new InvalidOperationException("Did not return to Big Picture Home carousel via Pad(B)");
        }, 300);

        await Step("bigpicture game hub tabs", async () =>
        {
            if (await CountAsync(".bp-strip-card.active") == 0) return;
            Pad(PadKey.A);
            await Task.Delay(380);
            var seen = new HashSet<string>();
            for (int i = 0; i < 6; i++)
            {
                var tabName = await EvalStrAsync("document.querySelector('.bp-detail-tab.on')?.textContent?.trim() || ''");
                if (!string.IsNullOrEmpty(tabName)) seen.Add(tabName);
                var ok = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
                if (ok != "ok") throw new InvalidOperationException($"Focus lost on Game Hub tab {tabName}");
                if (i < 5)
                {
                    Pad(PadKey.RB);
                    await Task.Delay(240);
                }
            }
            if (seen.Count < 5) throw new InvalidOperationException($"Expected >= 5 Game Hub tabs via RB, saw {seen.Count}");
            Pad(PadKey.B);
            await Task.Delay(260);
        }, 300);

        await Step("bigpicture library controller", async () =>
        {
            Pad(PadKey.RB);
            await Task.Delay(300);
            if (await CountAsync(".bp-lib") != 1) throw new InvalidOperationException("Library view did not mount via Pad(RB)");
            Pad(PadKey.Right);
            await Task.Delay(160);
            Pad(PadKey.Down);
            await Task.Delay(180);
            var focusOk = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
            if (focusOk != "ok") throw new InvalidOperationException("Focus lost inside Big Picture Library");
        }, 300);

        await Step("bigpicture downloads controller", async () =>
        {
            for (int i = 0; i < 5 && await CountAsync(".bp-dl-subtabs") == 0; i++)
            {
                Pad(PadKey.RB);
                await Task.Delay(260);
            }
            if (await CountAsync(".bp-dl-subtabs") != 1) throw new InvalidOperationException("Downloads Hub (.bp-dl-subtabs) did not open via Pad(RB)");
            Pad(PadKey.Right);
            await Task.Delay(160);
            Pad(PadKey.A);
            await Task.Delay(240);
            if (await CountAsync(".bp-dl-drive-grid") != 1) throw new InvalidOperationException("Downloads Storage sub-tab did not open via controller Right + A");
            Pad(PadKey.Right);
            await Task.Delay(160);
            Pad(PadKey.A);
            await Task.Delay(260);
            var dlFocusOk = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
            if (dlFocusOk != "ok") throw new InvalidOperationException("Focus lost inside Downloads Install Catalog");
        }, 300);

        await Step("bigpicture tabs", async () =>
        {
            for (int i = 0; i < 4 && await CountAsync(".bp-home") == 0; i++)
            {
                Pad(PadKey.LB);
                await Task.Delay(220);
            }
            var seenTabs = new HashSet<string>();
            for (int i = 0; i < 6; i++)
            {
                var label = await EvalStrAsync("document.querySelector('.bp-nav-tab.on')?.textContent?.trim() || ''");
                if (!string.IsNullOrEmpty(label)) seenTabs.Add(label);
                if (await CountAsync(".bp-settings") == 1) break;
                Pad(PadKey.RB);
                await Task.Delay(260);
                var focusOk = await EvalStrAsync("document.activeElement && document.activeElement !== document.body && document.activeElement.closest('.bp-root') ? 'ok' : 'lost'");
                if (focusOk != "ok") throw new InvalidOperationException($"Focus lost while cycling top tabs at step {i}");
            }
            if (seenTabs.Count < 4) throw new InvalidOperationException($"Expected >= 4 distinct tabs via RB, saw {seenTabs.Count}");
            if (await CountAsync(".bp-settings") != 1) throw new InvalidOperationException("Settings tab did not open via Pad(RB)");
        }, 300);

        await Step("bigpicture settings controller", async () =>
        {
            Pad(PadKey.Down);
            await Task.Delay(220);
            var inNav = await EvalStrAsync("document.activeElement?.closest('.bp-settings-nav') ? 'ok' : (document.activeElement?.className || 'none')");
            if (inNav != "ok") throw new InvalidOperationException($"Down from Settings tab did not enter .bp-settings-nav (focused: {inNav})");

            Pad(PadKey.Down);
            await Task.Delay(200);
            Pad(PadKey.Right);
            await Task.Delay(220);
            var inBody = await EvalStrAsync("document.activeElement?.closest('.bp-settings-body') ? 'ok' : (document.activeElement?.className || 'none')");
            if (inBody != "ok") throw new InvalidOperationException($"Right from .bp-settings-nav did not enter .bp-settings-body (focused: {inBody})");

            var before = await EvalStrAsync("document.activeElement?.tagName + ':' + (document.activeElement?.value || '')");
            Pad(PadKey.Down);
            await Task.Delay(200);
            var curInfo = await EvalStrAsync("document.activeElement?.closest('.bp-settings-body') ? (document.activeElement.tagName + ':' + (document.activeElement.type || '')) : 'left'");
            if (curInfo == "left") throw new InvalidOperationException("Focus left .bp-settings-body on Down");

            if (curInfo == "INPUT:range")
            {
                var v0 = await EvalStrAsync("String(document.activeElement.valueAsNumber)");
                Pad(PadKey.Left);
                await Task.Delay(150);
                Pad(PadKey.Right);
                await Task.Delay(150);
                Pad(PadKey.B);
                await Task.Delay(220);
                var bToNav = await EvalStrAsync("document.activeElement?.closest('.bp-settings-nav') ? 'ok' : (document.activeElement?.className || 'none')");
                if (bToNav != "ok") throw new InvalidOperationException($"Back (B) from slider did not return to .bp-settings-nav (focused: {bToNav})");
                Pad(PadKey.Right);
                await Task.Delay(200);
            }

            // Ensure non-slider Left also returns cleanly from settings-body to settings-nav
            var isSlider = await EvalStrAsync("document.activeElement?.tagName === 'INPUT' && document.activeElement?.type === 'range' ? '1' : '0'");
            if (isSlider == "0")
            {
                Pad(PadKey.Left);
                await Task.Delay(220);
                var backToNav = await EvalStrAsync("document.activeElement?.closest('.bp-settings-nav') ? 'ok' : (document.activeElement?.className || 'none')");
                if (backToNav != "ok") throw new InvalidOperationException($"Left from .bp-settings-body did not return to .bp-settings-nav (focused: {backToNav})");
            }
            else
            {
                Pad(PadKey.B);
                await Task.Delay(220);
            }
        }, 300);

        await Step("bigpicture qam", async () =>
        {
            Pad(PadKey.Menu);
            await Task.Delay(450);
            if (await CountAsync(".bp-qam") != 1) throw new InvalidOperationException("Big Picture QAM did not open via Pad(Menu)");
            var qamFocus = await EvalStrAsync("""
            (() => {
              const a = document.activeElement;
              if (!a || !a.closest('.bp-qam')) return 'not-in-qam:' + (a?.className || 'none');
              if (a.hasAttribute('disabled') || a.disabled) return 'focused-disabled';
              return 'ok';
            })()
            """);
            if (qamFocus != "ok") throw new InvalidOperationException($"Initial QAM focus invalid: {qamFocus}");

            Pad(PadKey.Down);
            await Task.Delay(200);
            var stayQam = await EvalStrAsync("document.activeElement?.closest('.bp-qam') ? 'ok' : 'escaped'");
            if (stayQam != "ok") throw new InvalidOperationException("Down in QAM escaped .bp-qam");

            for (int i = 0; i < 5; i++)
            {
                Pad(PadKey.RB);
                await Task.Delay(160);
                var stillInQam = await EvalStrAsync("document.activeElement?.closest('.bp-qam') ? 'ok' : 'escaped'");
                if (stillInQam != "ok") throw new InvalidOperationException($"QAM tab RB step {i} lost focus outside .bp-qam");
            }
            var tabChanged = await EvalStrAsync("Array.from(document.querySelectorAll('.bp-qam-tab')).findIndex(e => e.classList.contains('on')).toString()");
            if (tabChanged == "0" || tabChanged == "-1") throw new InvalidOperationException($"QAM RB did not switch tab (index: {tabChanged})");

            Pad(PadKey.B);
            await Task.Delay(320);
            if (await CountAsync(".bp-qam") != 0) throw new InvalidOperationException("Big Picture QAM did not close via Pad(B)");
        }, 300);

        await Step("bigpicture search", async () =>
        {
            Pad(PadKey.View);
            await Task.Delay(350);
            if (await CountAsync(".bp-kb-key") < 10) throw new InvalidOperationException("Search on-screen keyboard did not open via Pad(View)");
            Pad(PadKey.A);
            await Task.Delay(180);
            var typed = await EvalStrAsync("document.querySelector('.bp-search-modal input')?.value?.length > 0 ? 'ok' : 'empty'");
            if (typed != "ok") throw new InvalidOperationException("Pad(A) on search keyboard did not insert character");
            Pad(PadKey.X);
            await Task.Delay(150);
            for (int i = 0; i < 2 && await CountAsync(".bp-kb-key") > 0; i++)
            {
                Pad(PadKey.B);
                await Task.Delay(260);
            }
            if (await CountAsync(".bp-kb-key") != 0) throw new InvalidOperationException("Big Picture Search did not close via Pad(B)");
        }, 300);

        await Step("bigpicture properties & steamgriddb", async () =>
        {
            if (games.FirstOrDefault() is not { } propGame) return;
            PropsFeed.Show(propGame.Id, "general");
            await Task.Delay(500);
            if (await CountAsync(".bp-props-modal") != 1) throw new InvalidOperationException("Big Picture Properties modal did not mount");

            for (int i = 0; i < 6 && await CountAsync(".bp-sgdb-kinds") == 0; i++)
            {
                Pad(PadKey.Down);
                await Task.Delay(200);
            }
            if (await CountAsync(".bp-sgdb-kinds") != 1) throw new InvalidOperationException("SteamGridDB & Artwork panel did not appear in Big Picture Properties");

            Pad(PadKey.Right);
            await Task.Delay(220);
            var inPropsBody = await EvalStrAsync("document.activeElement?.closest('[data-bp-zone=\"props-body\"]') ? 'ok' : (document.activeElement?.className || 'none')");
            if (inPropsBody != "ok") throw new InvalidOperationException($"Right from props-nav did not enter props-body (focused: {inPropsBody})");

            Pad(PadKey.Right);
            await Task.Delay(150);
            Pad(PadKey.A);
            await Task.Delay(200);
            var sgdbKindSwitched = await EvalStrAsync("document.querySelector('.bp-sgdb-kind.on')?.textContent || ''");
            if (string.IsNullOrWhiteSpace(sgdbKindSwitched)) throw new InvalidOperationException("SteamGridDB active kind missing after Right + A");

            Pad(PadKey.B);
            await Task.Delay(220);
            var backToPropsNav = await EvalStrAsync("document.activeElement?.closest('[data-bp-zone=\"props-nav\"]') ? 'ok' : (document.activeElement?.className || 'none')");
            if (backToPropsNav != "ok") throw new InvalidOperationException($"Back (B) from props-body did not return to props-nav (focused: {backToPropsNav})");

            Pad(PadKey.B);
            await Task.Delay(280);
            if (await CountAsync(".bp-props-modal") != 0) throw new InvalidOperationException("Big Picture Properties did not close via Pad(B)");
        }, 300);

        await Do("bigpicture exit", () => ShellFeed.SetBigPicture(false), 600);

        // ---------- look ----------
        var savedPalette = AppState.Settings.Palette;
        foreach (var p in Palettes.All)
            await Do($"look {p.Key}", () => { AppState.Settings.Palette = p.Key; ApplyTheme(AppState.Settings.Theme); OpenLibrary(); }, 900, "library");
        AppState.Settings.Palette = savedPalette;
        ApplyTheme(AppState.Settings.Theme);

        if (Environment.GetEnvironmentVariable("HL_SELFTEST_ULTRA") == "1") failures += await SelfTestUltraAsync(async (w, a, ms) => await Do(w, a, ms));
        GC.Collect();
        GC.WaitForPendingFinalizers();
        GC.Collect();
        await Task.Delay(1500);
        long mb = Mem("end");
        if (mb > AppMemoryBudgetMb) Fail("memory budget", $"the app holds {mb} MB private (budget {AppMemoryBudgetMb} MB)");
        UiPerf.Summary();
        End();

        void End()
        {
            // An error the app showed between two steps (a late reply, a background read) is no step's own: it fails the run here.
            if (App.UiErrors > 0 && !uiErrorsCounted)
            {
                uiErrorsCounted = true;
                Fail("whole run", $"the app showed \"Something went wrong\" {App.UiErrors} time(s) (see \"Unhandled UI exception\" in the log)");
            }
            Log.Info($"Self-test finished: {failures} failure(s)");
            Log.Flush();
            Quit();
        }
    }

    /// <summary>The app's memory (and each browser process's) in the log; the app's private MB.</summary>
    long Mem(string at)
    {
        using var me = System.Diagnostics.Process.GetCurrentProcess();
        long mb = me.PrivateMemorySize64 / 1048576;
        var browser = new List<string>();
        long browserMb = 0;
        foreach (var (pid, kind) in WebHost.Processes())
        {
            try
            {
                using var p = System.Diagnostics.Process.GetProcessById(pid);
                long pm = p.PrivateMemorySize64 / 1048576;
                browserMb += pm;
                browser.Add($"{kind} {pm}");
            }
            catch { }
        }
        Log.Info($"MEM {at}: private {mb} MB, working set {me.WorkingSet64 / 1048576} MB, managed {GC.GetTotalMemory(false) / 1048576} MB; browser {browserMb} MB ({string.Join(", ", browser)})");
        return mb;
    }

    readonly record struct PageState(string Route, string Errors, int Nodes);

    /// <summary>The page's own answer (test.ts): its route, the errors it caught since the last ask, the elements it holds.</summary>
    static async Task<PageState?> PageStateAsync()
    {
        var json = await WebHost.EvalAsync("JSON.stringify(window.hlTest ? window.hlTest.state() : null)");
        if (json is null) return null;
        try
        {
            var inner = System.Text.Json.JsonSerializer.Deserialize(json, WebJson.Default.String);
            if (inner is null || System.Text.Json.Nodes.JsonNode.Parse(inner) is not System.Text.Json.Nodes.JsonObject o) return null;
            return new PageState(WebBridge.Str(o, "route"), WebBridge.Str(o, "errors"), (int)WebBridge.Num(o, "nodes"));
        }
        catch { return null; }
    }

    static async Task<int> CountAsync(string selector)
    {
        var json = await WebHost.EvalAsync($"document.querySelectorAll({System.Text.Json.JsonSerializer.Serialize(selector, WebJson.Default.String)}).length");
        return int.TryParse(json, out int n) ? n : -1;
    }

    /// <summary>A picture of the page as it is now (the browser's own capture), for checking the pages by eye.</summary>
    static async Task SaveShotAsync(string file)
    {
        try
        {
            Directory.CreateDirectory(Path.GetDirectoryName(file)!);
            using var stream = new MemoryStream();
            if (await WebHost.CaptureAsync(stream)) await File.WriteAllBytesAsync(file, stream.ToArray());
        }
        catch (Exception ex) { Log.Warn($"Self-test picture: {ex.Message}"); }
    }

    /// <summary>
    /// A fake game made by the test scripts inside the scratch data folder (HL_DATA): the only kind a step may install into,
    /// uninstall from or swap files in. A real game (any launcher's, or a custom game elsewhere) never is.
    /// </summary>
    static bool IsScratchGame(Game g)
    {
        if (g.Store != GameStore.Custom || string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HL_DATA"))) return false;
        try
        {
            var root = Path.GetFullPath(AppInfo.DataRoot).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
            return Path.GetFullPath(g.InstallDir).StartsWith(root, StringComparison.OrdinalIgnoreCase);
        }
        catch { return false; }
    }

    /// <summary>
    /// The sandbox holds (HL_SELFTEST_SANDBOX): a file written into a real game's folder and into the real data folder must both
    /// be refused by Windows. A write that gets through is removed again, logged as a failure, and the caller ends the run.
    /// </summary>
    static bool SelfTestSandboxHolds()
    {
        var targets = new List<string> { Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "HybridLauncher") };
        if (AppState.Games.FirstOrDefault(g => !g.NotInstalled && !IsScratchGame(g) && Directory.Exists(g.InstallDir)) is { } realGame) targets.Add(realGame.InstallDir);
        bool holds = true;
        foreach (var dir in targets.Where(Directory.Exists))
        {
            var probe = Path.Combine(dir, $"hl-sandbox-probe-{Environment.ProcessId}.tmp");
            try
            {
                File.WriteAllText(probe, "Hybrid Launcher self-test: this file must never be written.");
                try { File.Delete(probe); } catch { }
                Log.Error($"Self-test FAILED: sandbox: a write into {dir} got through (removed again); the run stops");
                holds = false;
            }
            catch (UnauthorizedAccessException) { Log.Info($"Self-test: sandbox refuses writes into {dir}"); }
            catch (Exception ex) { Log.Info($"Self-test: sandbox, {dir} not writable ({ex.GetType().Name})"); }
        }
        return holds;
    }

    /// <summary>
    /// Waits until the UI thread has been idle for a moment (three turns of its queue in a row answered within a frame),
    /// at least 120 ms and at most <paramref name="maxMs"/>.
    /// </summary>
    async Task SettleAsync(int maxMs)
    {
        var watch = System.Diagnostics.Stopwatch.StartNew();
        await Task.Delay(Math.Min(120, maxMs));
        int quiet = 0;
        while (watch.ElapsedMilliseconds < maxMs && quiet < 3)
        {
            var turn = System.Diagnostics.Stopwatch.StartNew();
            var done = new TaskCompletionSource();
            if (!DispatcherQueue.TryEnqueue(DispatcherQueuePriority.Low, () => done.TrySetResult())) return;
            await done.Task;
            quiet = turn.ElapsedMilliseconds <= 12 ? quiet + 1 : 0;
            await Task.Delay(40);
        }
    }
}

/// <summary>Self-test: a piece of the screen as the user sees it (the desktop composed by Windows), as a PNG.</summary>
static class ScreenShot
{
    public static async Task SaveAsync(nint hwnd, int margin, string file)
    {
        if (!GetWindowRect(hwnd, out var r)) return;
        int x = r.Left - margin, y = r.Top - margin, w = r.Right - r.Left + 2 * margin, h = r.Bottom - r.Top + 2 * margin;
        var screen = GetDC(0);
        var dc = CreateCompatibleDC(screen);
        var bmp = CreateCompatibleBitmap(screen, w, h);
        var old = SelectObject(dc, bmp);
        BitBlt(dc, 0, 0, w, h, screen, x, y, 0x00CC0020 | 0x40000000); // SRCCOPY | CAPTUREBLT
        var info = new BITMAPINFOHEADER { biSize = 40, biWidth = w, biHeight = -h, biPlanes = 1, biBitCount = 32 };
        var pixels = new byte[w * h * 4];
        GetDIBits(dc, bmp, 0, (uint)h, pixels, ref info, 0);
        for (int i = 3; i < pixels.Length; i += 4) pixels[i] = 255;
        SelectObject(dc, old);
        DeleteObject(bmp);
        DeleteDC(dc);
        ReleaseDC(0, screen);
        using var stream = new Windows.Storage.Streams.InMemoryRandomAccessStream();
        var encoder = await Windows.Graphics.Imaging.BitmapEncoder.CreateAsync(Windows.Graphics.Imaging.BitmapEncoder.PngEncoderId, stream);
        encoder.SetPixelData(Windows.Graphics.Imaging.BitmapPixelFormat.Bgra8, Windows.Graphics.Imaging.BitmapAlphaMode.Ignore, (uint)w, (uint)h, 96, 96, pixels);
        await encoder.FlushAsync();
        stream.Seek(0);
        var bytes = new byte[stream.Size];
        await System.IO.WindowsRuntimeStreamExtensions.AsStreamForRead(stream).ReadExactlyAsync(bytes);
        await File.WriteAllBytesAsync(file, bytes);
    }

    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }
    [System.Runtime.InteropServices.StructLayout(System.Runtime.InteropServices.LayoutKind.Sequential)]
    struct BITMAPINFOHEADER { public uint biSize; public int biWidth, biHeight; public ushort biPlanes, biBitCount; public uint biCompression, biSizeImage; public int biXPelsPerMeter, biYPelsPerMeter; public uint biClrUsed, biClrImportant; }
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern bool GetWindowRect(nint hwnd, out RECT r);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern nint GetDC(nint hwnd);
    [System.Runtime.InteropServices.DllImport("user32.dll")] static extern int ReleaseDC(nint hwnd, nint dc);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern nint CreateCompatibleDC(nint dc);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern nint CreateCompatibleBitmap(nint dc, int w, int h);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern nint SelectObject(nint dc, nint obj);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern bool DeleteObject(nint obj);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern bool DeleteDC(nint dc);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern bool BitBlt(nint dst, int x, int y, int w, int h, nint src, int sx, int sy, uint rop);
    [System.Runtime.InteropServices.DllImport("gdi32.dll")] static extern int GetDIBits(nint dc, nint bmp, uint start, uint lines, byte[] bits, ref BITMAPINFOHEADER info, uint usage);
}
