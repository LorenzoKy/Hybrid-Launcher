using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Achievements;
using HybridLauncher.Core.Cloud;
using HybridLauncher.Core.Net;
using HybridLauncher.Core.Opti;
using HybridLauncher.Core.Steam;
using HybridLauncher.Helpers;
using Windows.Gaming.Input;

namespace HybridLauncher.Web;

/// <summary>
/// Settings in the web UI: all 8 tabs (Appearance, Features, Controller, Achievements, Notifications, Cloud saves,
/// Storage, About) + live mutations, disk size reads off the UI thread, and actions.
/// </summary>
internal static class SettingsFeed
{
    static long _pageCacheBytes = -1;
    static List<SavedVersion> _savedVersions = [];
    static string? _cliLogin;
    static bool _cliChecked;

    public static void Register()
    {
        ThemeRes.Applied += Changed;
        Inbox.Changed += Changed;
        AppUpdater.Changed += Changed;
        AppState.GamesChanged += Changed;

        WebBridge.On("settings.tab", a =>
        {
            var tab = WebBridge.Str(a, "tab");
            if (!string.IsNullOrEmpty(tab))
            {
                AppState.Settings.SettingsTab = tab;
                SettingsStore.Save();
                Push();
            }
        });

        WebBridge.On("settings.set", a => SetValue(a));
        WebBridge.On("settings.action", a => RunActionAsync(a));
        WebBridge.On("settings.history", _ => Task.FromResult<JsonNode?>(BuildHistory()));
    }

    public static void Shown()
    {
        _ = LoadAsyncSizes();
        Push();
    }

    public static void SelectTab(string tab)
    {
        if (string.IsNullOrEmpty(tab)) return;
        AppState.Settings.SettingsTab = tab;
        SettingsStore.Save();
        Push();
    }

    static async Task LoadAsyncSizes()
    {
        try
        {
            var cacheTask = Task.Run(CacheJanitor.Size);
            var versionsTask = Task.Run(() => SavedVersions.ListAsync(AppState.Settings, CancellationToken.None));
            var cliTask = _cliChecked ? Task.FromResult<(bool Ok, string? Login)>((true, _cliLogin)) : CheckCliAsync();
            await Task.WhenAll(cacheTask, versionsTask, cliTask);
            _pageCacheBytes = cacheTask.Result;
            _savedVersions = versionsTask.Result;
            Changed();
        }
        catch (Exception ex) { Log.Warn($"Settings sizes: {ex.Message}"); }
    }

    static async Task<(bool Ok, string? Login)> CheckCliAsync()
    {
        _cliChecked = true;
        try
        {
            var found = await GitHubAuth.FindCliAsync();
            _cliLogin = found?.Login;
            return (true, _cliLogin);
        }
        catch { return (false, null); }
    }

    /// <summary>Sync all now's last line ("Checking …", then what it did), as CloudSettingsView shows it under the button.</summary>
    static string? _syncState;
    /// <summary>The About tab's update line while a check runs and after it ("Checking GitHub…", "You have the newest version").</summary>
    static string? _appUpdateState;

    public static void Changed() => WebFeeds.Later("settings", () => Push());

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("SettingsFeed.Push");
        WebFeeds.Send("settings", Build(), force);
    }

    static AppSettings S => AppState.Settings;

    static JsonObject Build()
    {
        // ---- Appearance ----
        var langs = new JsonArray();
        foreach (var (k, name) in L.Choices)
            langs.Add((JsonNode)new JsonObject { ["key"] = k, ["label"] = name == "Automatic (Windows)" ? L.T(name) : name });
        var wantedLang = S.Language == "auto" ? L.AutoLanguage : S.Language;

        var palettes = new JsonArray();
        foreach (var p0 in Palettes.All)
        {
            var p = Palettes.Get(p0.Key);
            var bg = p.Backdrop?.Top ?? (p.Tint is { } t
                ? Windows.UI.Color.FromArgb(0xFF, (byte)(0x14 + t.R / 10), (byte)(0x14 + t.G / 10), (byte)(0x18 + t.B / 10))
                : Windows.UI.Color.FromArgb(0xFF, 0, 0, 0));
            palettes.Add((JsonNode)new JsonObject
            {
                ["key"] = p.Key,
                ["name"] = L.T(p.Name),
                ["description"] = L.T(p.Description),
                ["bg"] = WebTheme.Css(bg),
                ["accent"] = WebTheme.Css(p.Accent ?? Windows.UI.Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF)),
            });
        }

        var uiSizes = new JsonArray();
        foreach (var step in UiScale.Steps) uiSizes.Add((JsonNode)step);

        var iconSpots = new JsonArray();
        foreach (var (key, label, desc) in IconSpots.All)
        {
            iconSpots.Add((JsonNode)new JsonObject
            {
                ["key"] = key,
                ["label"] = L.T(label),
                ["description"] = L.T(desc),
                ["on"] = !S.HiddenIcons.Contains(key),
            });
        }

        var pageParts = new JsonArray();
        foreach (var (key, label) in PageParts.All)
        {
            pageParts.Add((JsonNode)new JsonObject
            {
                ["key"] = key,
                ["label"] = L.T(label),
                ["on"] = !S.HiddenPageParts.Contains(key),
            });
        }

        // ---- Features ----
        var featOn = Features.Current(S);
        var featuresSummary = (Features.Matching(featOn) is { } fp ? L.T(fp.Name) : L.T("Your own mix")) + " · "
            + (featOn.Count == 0 ? L.T("only the launcher") : string.Join(", ", Features.All.Where(f => featOn.Contains(f.Id)).Select(f => L.T(f.Name))))
            + ". " + L.T("What is left out is only hidden, nothing is uninstalled.");

        var tabsArr = new JsonArray();
        foreach (var t in GameTabs.Ordered())
        {
            tabsArr.Add((JsonNode)new JsonObject
            {
                ["id"] = t.Id,
                ["name"] = t.Name,
                ["info"] = t.Info,
                ["glyph"] = t.Glyph,
                ["tint"] = WebTheme.Css(t.Tint),
                ["on"] = !S.HiddenTabs.Contains(t.Id),
            });
        }

        var coverTags = new JsonArray();
        foreach (var (key, label) in AppSettings.CoverTagKinds)
        {
            bool on = key == "tech" ? S.ShowCoverTags : key == "deck" ? S.ShowDeckCoverBadge : !S.HiddenCoverTags.Contains(key);
            coverTags.Add((JsonNode)new JsonObject { ["key"] = key, ["label"] = L.T(label), ["on"] = on });
        }

        string ghAbout = GitHubAuth.SignedIn
            ? L.F("Signed in as {0}", GitHubAuth.Login is { Length: > 0 } l ? l : "GitHub")
                + (GitHubAuth.Source == "gh" ? "  ·  " + L.T("from the GitHub CLI") : "")
                + "  ·  " + L.T("up to 5000 version lists an hour.")
            : L.T("Versions of OptiScaler, its forks, ReShade and mods are read from GitHub, which allows 60 requests an hour without sign-in: past that, lists show as offline. Signing in raises the limit to 5000.")
                + (Http.GitHubLimitedUntil is { } until ? "\n" + L.F("The limit is used up until {0:HH:mm}.", until.ToLocalTime()) : "");

        var modBackupsModes = new JsonArray();
        foreach (var m in ModBackups.Modes) modBackupsModes.Add((JsonNode)new JsonObject { ["key"] = m, ["label"] = L.T(m) });

        var libs = new JsonArray();
        foreach (var d in S.GameLibraries) libs.Add((JsonNode)d);

        var custom = new JsonArray();
        foreach (var c in S.CustomGames)
            custom.Add((JsonNode)new JsonObject { ["exe"] = c.ExePath, ["name"] = string.IsNullOrWhiteSpace(c.Name) ? Path.GetFileNameWithoutExtension(c.ExePath) : c.Name });

        var hidden = new JsonArray();
        foreach (var id in S.HiddenGames.OrderBy(x => x, StringComparer.OrdinalIgnoreCase))
        {
            var g = AppState.FindAny(id);
            hidden.Add((JsonNode)new JsonObject { ["id"] = id, ["title"] = g?.Title ?? id });
        }

        // ---- Controller ----
        string padConnected;
        try
        {
            var names = new List<string>();
            if (DualSensePad.ConnectedName() is { } dsName) names.Add(dsName);
            foreach (var n in Gamepad.Gamepads.Select(p => RawGameController.FromGameController(p)?.DisplayName).Where(n => !string.IsNullOrWhiteSpace(n)))
                if (n is not null && !names.Contains(n, StringComparer.OrdinalIgnoreCase)) names.Add(n);
            var xSlots = XInputPad.ConnectedIndices();
            int count = Math.Max(Gamepad.Gamepads.Count, Math.Max(xSlots.Count, DualSensePad.AnyConnected() ? 1 : 0));
            padConnected = count == 0 ? L.T("No controller connected right now.")
                : names.Count > 0 ? L.F("Connected: {0}.", string.Join(", ", names))
                : xSlots.Count > 0 ? L.F("Connected: {0}.", string.Join(", ", xSlots.Select(i => $"XInput Controller {i + 1}")))
                : L.T("A controller is connected.");
        }
        catch { padConnected = ""; }

        var padChoices = new JsonArray { (JsonNode)new JsonObject { ["key"] = "", ["label"] = L.T("None") } };
        foreach (var b in PadActions.Buttons)
            padChoices.Add((JsonNode)new JsonObject { ["key"] = b.ToString(), ["label"] = L.T(PadActions.Label(b)) });

        var padButtons = new JsonArray();
        foreach (var (action, name, desc) in PadActions.All)
        {
            var cur = PadActions.ButtonOf(action);
            padButtons.Add((JsonNode)new JsonObject
            {
                ["action"] = action.ToString(),
                ["name"] = L.T(name),
                ["description"] = L.T(desc),
                ["button"] = cur?.ToString() ?? "",
            });
        }

        // ---- Achievements ----
        var po = S.Popup;
        var previewGames = new JsonArray();
        foreach (var g in AchievementWatcher.PreviewGames())
            previewGames.Add((JsonNode)new JsonObject { ["id"] = g.Id, ["title"] = g.Title });

        var coloursLook = po.Look == "Auto" ? "Steam" : po.Look;
        var lc = po.LookColours.TryGetValue(coloursLook, out var lookC) ? lookC : new PopupLookColours();
        var lookColours = new JsonObject();
        foreach (var lk in new[] { "Steam", "Gog", "Epic", "Xbox", "Hybrid", "PlayStation", "PlayStation4", "PlayStation4Black", "Minimal" })
        {
            var c = po.LookColours.TryGetValue(lk, out var cc) ? cc : new PopupLookColours();
            lookColours[lk] = new JsonObject { ["back"] = c.Background ?? "", ["text"] = c.Text ?? "" };
        }

        var soundPresets = new JsonArray();
        var curSound = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
        if (po.SoundFile is { Length: > 0 } sf) curSound["All"] = sf;
        foreach (var kv in po.TierSounds) if (kv.Value is { Length: > 0 }) curSound[kv.Key] = kv.Value;
        string? matchedPreset = null;
        foreach (var name in po.SoundPresets.Keys.OrderBy(k => k, StringComparer.CurrentCultureIgnoreCase))
        {
            var p = po.SoundPresets[name];
            if (p.Count == curSound.Count && p.All(kv => curSound.TryGetValue(kv.Key, out var v) && string.Equals(v, kv.Value, StringComparison.OrdinalIgnoreCase)))
                matchedPreset = name;
            soundPresets.Add((JsonNode)name);
        }

        var tiersArr = new JsonArray();
        foreach (var (tier, name, range) in new[]
        {
            ("All", "Every achievement", "Plays for a rarity that has no sound of its own."),
            ("Bronze", "Bronze", "Common: over 50% of players, or the rarity is not known."),
            ("Silver", "Silver", "Uncommon: 30% to 50% of players."),
            ("Gold", "Gold", "Rare: 30% of players or fewer."),
            ("Platinum", "Platinum", "The game's own platinum: its achievement for unlocking all the others (most games have one)."),
        })
        {
            var file = tier == "All" ? po.SoundFile : po.TierSounds.GetValueOrDefault(tier);
            bool missing = file is { Length: > 0 } && !File.Exists(file);
            tiersArr.Add((JsonNode)new JsonObject
            {
                ["tier"] = tier,
                ["name"] = L.T(name),
                ["description"] = L.T(range),
                ["file"] = file is { Length: > 0 } ? Path.GetFileName(file) : "",
                ["hasFile"] = file is { Length: > 0 },
                ["missing"] = missing,
            });
        }

        var localRoots = LocalAchievements.Roots();
        var localFolders = new JsonArray();
        foreach (var dir in localRoots.Concat(S.LocalAchievementFolders.Where(d => !Directory.Exists(d))).Distinct(StringComparer.OrdinalIgnoreCase))
        {
            localFolders.Add((JsonNode)new JsonObject
            {
                ["path"] = dir,
                ["mine"] = S.LocalAchievementFolders.Contains(dir, StringComparer.OrdinalIgnoreCase),
                ["exists"] = Directory.Exists(dir),
            });
        }
        var achHist = AchievementHistory.All();
        int missingPlaces = LocalAchievements.KnownPlaces().Select(k => k.Root).Distinct(StringComparer.OrdinalIgnoreCase).Count(r => !Directory.Exists(r));
        // The XAML source tiles' words (AchievementExtrasView), already in the user's language.
        var srcText = new JsonObject
        {
            ["steam"] = SteamAchievements.StatsDir is null ? L.T("Steam is not installed on this PC.") : L.T("Read from Steam's own files on this PC: no sign-in."),
            ["local"] = L.F("Games that keep achievements in save files on this PC (Steam emulators). {0} folders read.", AchievementWatcher.LocalFolderCount),
            ["xbox"] = XboxAchievements.CacheFile is null ? L.T("From the Xbox app on this PC: open it once and sign in there first.")
                : XboxAccount.SignedIn ? L.F("Live from your Microsoft account ({0}).", XboxAccount.Gamertag ?? "Xbox")
                : L.T("From the Xbox app on this PC, as fresh as its last look at the game."),
            ["gog"] = GogAccount.SignedIn ? L.T("From your GOG account, checked while a GOG game runs.") : L.T("Needs your GOG account: sign in under Downloads → Accounts."),
            ["epic"] = EpicAccount.SignedIn
                ? EpicStats.Refused ? L.T("Epic asks you to confirm on its store page first: Confirm on Epic, below.") : L.T("From your Epic Games account, also for games not installed.")
                : L.T("Needs your Epic Games account: sign in under Downloads → Accounts."),
            ["epicCheck"] = EpicStats.Refused
                ? L.T("Epic stopped answering until you confirm on its store page. Open it, answer what Epic asks, then close the window.")
                : L.T("If Epic achievements stop showing, Epic may want you to confirm on its store page: open it here and answer what it asks."),
            ["folders"] = L.F("{0} folders on this PC are read now. Add one that holds a folder per game (named by its Steam app id), or a single game's folder with its achievement file.", localRoots.Count),
            ["foldersMore"] = missingPlaces > 0 ? L.N(missingPlaces, "{0} more known place is read as soon as it appears on this PC.", "{0} more known places are read as soon as they appear on this PC.") : "",
            ["xboxWho"] = XboxAccount.SignedIn ? L.F("Signed in as {0}. While an Xbox game runs its achievements are checked every 40 seconds and new unlocks pop up.", XboxAccount.Gamertag ?? "Xbox")
                : L.T("Optional. With your Microsoft account, Xbox achievements are always current and their unlocks pop up while you play. Sign in on Microsoft's own page: Hybrid Launcher never sees your password."),
            ["screenshot"] = L.F("A picture of the screen the game is on with each unlock, saved in {0} under the game's name.", UnlockExtras.ScreenshotRoot),
            ["history"] = achHist.Count == 0 ? L.T("Every unlock Hybrid Launcher shows is written down with its date, game and screenshot. Nothing yet.")
                : L.F("{0} unlocks so far, the latest {1:d MMM yyyy}. Export it as CSV (a spreadsheet) or JSON.", achHist.Count, achHist[0].At),
        };

        // ---- Notifications ----
        var follow = S.OptiFollow.Select(k => OptiUpdates.Name(k, S)).ToList();
        int modFollowCount = Core.Mods.ModUpdates.FollowedGameCount(S);

        // ---- Cloud ----
        var cs = CloudSaves.Settings;
        var od = OneDrive.Folder();

        // ---- Storage ----
        var savedVersArr = BuildSavedVersions(S, _savedVersions);
        var oldNightlies = SavedVersions.OldNightlies(_savedVersions, S);
        var budgetChoices = new JsonArray();
        foreach (var gb in CacheJanitor.BudgetChoices) budgetChoices.Add((JsonNode)gb);

        // ---- About ----
        var rel = AppUpdater.Available;

        return new JsonObject
        {
            ["tab"] = S.SettingsTab,
            ["appearance"] = new JsonObject
            {
                ["language"] = S.Language,
                ["languages"] = langs,
                ["needsRestart"] = wantedLang != L.Language,
                ["palette"] = S.Palette,
                ["palettes"] = palettes,
                ["myColours"] = new JsonObject
                {
                    ["accent"] = S.CustomAccent,
                    ["tint"] = S.CustomTint,
                    ["background"] = S.CustomBackground,
                    ["backdropOn"] = S.CustomBackdrop,
                    ["text"] = S.CustomText,
                    ["textOn"] = S.CustomTextOn,
                },
                ["material"] = S.Material,
                ["shading"] = S.Shading,
                ["bannerMirror"] = S.BannerMirror,
                ["cover3d"] = S.Cover3DCases,
                ["animateOnHover"] = S.AnimateCoversOnHover,
                ["interfaceSize"] = S.InterfaceSize,
                ["interfaceSizes"] = uiSizes,
                ["scrollBarsShown"] = !S.HideScrollBars,
                ["webUi"] = S.WebUi,
                ["tabIcons"] = S.TabIcons,
                ["iconSpots"] = iconSpots,
                ["pageParts"] = pageParts,
            },
            ["features"] = new JsonObject
            {
                ["hardwareAccel"] = S.HardwareAcceleration,
                ["pauseInGame"] = S.PauseEffectsInGame,
                ["backgroundSaver"] = S.BackgroundSaver,
                ["autoBrightness"] = S.AutoBrightness,
                ["gameBrightness"] = Math.Clamp(S.GameBrightness, 0, 100),
                ["featuresSummary"] = featuresSummary,
                ["closeToTray"] = S.CloseToTray,
                ["hideWhilePlaying"] = S.HideWhilePlaying,
                ["startWithWindows"] = S.StartWithWindows,
                ["startOpensWindow"] = S.StartOpensWindow,
                ["startInBigPicture"] = S.StartInBigPicture,
                ["xboxFseMode"] = S.XboxFseMode,
                ["tabs"] = tabsArr,
                ["showCoverOverlays"] = S.ShowCoverOverlays,
                ["coverTags"] = coverTags,
                ["github"] = new JsonObject
                {
                    ["signedIn"] = GitHubAuth.SignedIn,
                    ["canSignIn"] = GitHubAuth.CanSignIn,
                    ["cliLogin"] = _cliLogin,
                    ["limited"] = !GitHubAuth.SignedIn && Http.GitHubLimitedUntil is not null,
                    ["about"] = ghAbout,
                },
                ["backupGameFiles"] = S.BackupGameFiles,
                ["modBackupsMode"] = S.ModBackups,
                ["modBackupsModes"] = modBackupsModes,
                ["showHltb"] = S.ShowHltb,
                ["showMetacritic"] = S.ShowMetacritic,
                ["scanSteam"] = S.ScanSteam,
                ["scanEpic"] = S.ScanEpic,
                ["scanGog"] = S.ScanGog,
                ["scanXbox"] = S.ScanXbox,
                ["scanUbisoft"] = S.ScanUbisoft,
                ["scanEa"] = S.ScanEa,
                ["scanRockstar"] = S.ScanRockstar,
                ["libraries"] = libs,
                ["customGames"] = custom,
                ["hiddenGames"] = hidden,
            },
            ["controller"] = new JsonObject
            {
                ["connected"] = padConnected,
                ["gamepadInput"] = S.GamepadInput,
                ["buttons"] = padButtons,
                ["choices"] = padChoices,
                ["buttonsChanged"] = PadActions.Changed,
                ["homeButton"] = S.Controller.HomeButton,
                ["homeTrigger"] = S.Controller.HomeTrigger,
                ["homeOpens"] = S.Controller.HomeOpens,
                ["homeGoesBack"] = S.Controller.HomeGoesBack,
                ["homePlayStation"] = S.Controller.HomePlayStation,
            },
            ["achievements"] = new JsonObject
            {
                ["popupsOn"] = S.AchievementPopups,
                ["previewGames"] = previewGames,
                ["look"] = po.Look,
                ["corner"] = po.Corner,
                ["placeX"] = Math.Round(Math.Clamp(po.X, 0, 1) * 100, 1),
                ["placeY"] = Math.Round(Math.Clamp(po.Y, 0, 1) * 100, 1),
                ["screen"] = po.Screen,
                ["size"] = po.Size,
                ["style"] = po.Style,
                ["customColor"] = po.CustomColor,
                ["seconds"] = po.Seconds,
                ["showRarity"] = po.ShowRarity,
                ["lookBack"] = lc.Background,
                ["lookText"] = lc.Text,
                ["lookColours"] = lookColours,
                ["text"] = srcText,
                ["opacity"] = Math.Round(Math.Clamp(po.Opacity, 0.6, 1) * 100),
                ["soundMode"] = po.Sound,
                ["soundVolume"] = Math.Round(Math.Clamp(po.Volume, 0, 1) * 100),
                ["soundPresets"] = soundPresets,
                ["matchedPreset"] = matchedPreset,
                ["canSavePreset"] = curSound.Count > 0,
                ["tiers"] = tiersArr,
                ["sources"] = new JsonObject
                {
                    ["steam"] = S.ReadSteamAchievements,
                    ["steamAvailable"] = SteamAchievements.StatsDir is not null,
                    ["local"] = S.ReadSteamEmulator,
                    ["localCount"] = AchievementWatcher.LocalFolderCount,
                    ["localRootsCount"] = localRoots.Count,
                    ["localFolders"] = localFolders,
                    ["xbox"] = S.ReadXboxAchievements,
                    ["xboxAvailable"] = XboxAchievements.CacheFile is not null,
                    ["xboxSignedIn"] = XboxAccount.SignedIn,
                    ["xboxGamertag"] = XboxAccount.Gamertag ?? "Xbox",
                    ["xboxLivePopups"] = S.XboxLivePopups,
                    ["gog"] = S.ReadGogAchievements,
                    ["gogSignedIn"] = GogAccount.SignedIn,
                    ["epic"] = S.ReadEpicAchievements,
                    ["epicSignedIn"] = EpicAccount.SignedIn,
                    ["epicRefused"] = EpicStats.Refused,
                },
                ["extras"] = new JsonObject
                {
                    ["screenshot"] = S.AchScreenshot,
                    ["screenshotWithPopup"] = S.AchScreenshotWithPopup,
                    ["screenshotDir"] = UnlockExtras.ScreenshotRoot,
                    ["screenshotCustom"] = S.AchScreenshotDir.Length > 0,
                    ["progressOn"] = S.AchProgressPopupsOn,
                    ["progressStep"] = S.AchProgressStep,
                    ["rumble"] = S.AchRumble,
                    ["historyOn"] = S.AchHistory,
                    ["historyCount"] = achHist.Count,
                    ["historyLatest"] = achHist.Count > 0 ? achHist[0].At.ToString("d MMM yyyy") : "",
                },
            },
            ["notifications"] = new JsonObject
            {
                ["showBell"] = S.ShowBell,
                ["keepDays"] = S.InboxKeepDays,
                ["inboxCount"] = Inbox.Entries.Count,
                ["optiFollowCount"] = follow.Count,
                ["optiFollowText"] = follow.Count == 0
                    ? L.T("You follow no OptiScaler build. Turn on Get notified on updates in a game's OptiScaler tab, for Stable, Nightly or a fork.")
                    : L.F("New versions of the builds you follow: {0}. Following is chosen in a game's OptiScaler tab.", string.Join(", ", follow)),
                ["optiInbox"] = !S.InboxOff.Contains(Inbox.Opti),
                ["optiPopup"] = !S.PopupOff.Contains(Inbox.Opti),
                ["modsFollowCount"] = modFollowCount,
                ["modsFollowText"] = modFollowCount == 0
                    ? L.T("You follow no per-game mods. Turn on Update alerts on ReShade, RenoDX, Luma or DXVK in a game's Mods tab.")
                    : L.N(modFollowCount, "Checking ReShade, RenoDX, Luma and DXVK updates for {0} game.", "Checking ReShade, RenoDX, Luma and DXVK updates for {0} games."),
                ["modsInbox"] = !S.InboxOff.Contains(Inbox.Mods),
                ["modsPopup"] = !S.PopupOff.Contains(Inbox.Mods),
                ["ultraInbox"] = !S.InboxOff.Contains(Inbox.Ultra),
                ["ultraPopup"] = S.UltraPlusNotify,
                ["appInbox"] = !S.InboxOff.Contains(Inbox.App),
                ["appPopup"] = !S.PopupOff.Contains(Inbox.App),
                ["quietWhilePlaying"] = S.QuietWhilePlaying,
            },
            ["cloud"] = new JsonObject
            {
                ["enabled"] = cs.Enabled,
                ["oneDriveFolder"] = od,
                ["oneDriveEmail"] = OneDrive.Email(),
                ["oneDriveUse"] = CloudSaves.Uses("onedrive"),
                ["megaSignedIn"] = MegaAuth.SignedIn,
                ["megaEmail"] = MegaAuth.Email,
                ["megaUse"] = CloudSaves.Uses("mega"),
                ["folderPath"] = cs.Folder,
                ["folderExists"] = cs.Folder is not null && Directory.Exists(cs.Folder),
                ["folderUse"] = CloudSaves.Uses("folder"),
                ["keepVersions"] = cs.KeepVersions,
                ["canSyncAll"] = CloudSaves.On,
                ["syncConfig"] = cs.SyncConfig,
                ["configKey"] = ConfigSync.Key,
                ["lastSync"] = ConfigSync.LastSync?.ToLocalTime().ToString("g"),
                // CloudSettingsView's words, already in the user's language.
                ["oneDriveText"] = od is null
                    ? L.T("The OneDrive app is not set up on this PC: sign in to it with your Microsoft account, then come back here.")
                    : (OneDrive.Email() is { } mail ? L.F("Signed in as {0}", mail) + "  ·  " : "")
                      + L.F("Saves go to \"{0}\" in your OneDrive; Windows' OneDrive app keeps them in sync.", FolderStore.RootName),
                ["megaText"] = MegaAuth.SignedIn ? L.F("Signed in as {0}", MegaAuth.Email ?? "MEGA")
                    : L.F("Sign in with your MEGA account in your browser. Saves go to \"{0}\" in your Cloud Drive, end-to-end encrypted.", FolderStore.RootName),
                ["configText"] = L.F("Your preferences, play time, sessions, achievement history, profile and the covers you picked go to the cloud as \"{0}\", merged with what your other PCs send: no hours or unlocks are ever lost, and a setting changed on two PCs keeps the newer one. Folders, accounts and installed mods stay per PC.", ConfigSync.Key)
                    + (ConfigSync.LastSync is { } at ? "  " + L.F("Last synced {0:g}.", at.ToLocalTime()) : ""),
                ["syncState"] = _syncState,
            },
            ["storage"] = new JsonObject
            {
                ["autoUpdateGames"] = S.AutoUpdateGames,
                ["shortcutOnInstall"] = S.ShortcutOnInstall,
                ["savedVersionsSummary"] = SavedVersionsSummary(_savedVersions),
                ["savedVersions"] = savedVersArr,
                ["oldNightliesCount"] = oldNightlies.Count,
                ["oldNightliesSize"] = DiskUsage.Format(oldNightlies.Sum(v => v.Bytes)),
                ["cacheBudgetGb"] = S.CacheBudgetGb,
                ["budgetChoices"] = budgetChoices,
                ["pageCacheText"] = _pageCacheBytes < 0 ? L.T("Measuring…") : L.F("{0} in use now.", DiskUsage.Format(_pageCacheBytes)),
                ["customBuildsDir"] = CustomBuilds.Dir(S),
                ["customBuildsIsDefault"] = string.IsNullOrWhiteSpace(S.CustomBuildsDir),
                ["dataRoot"] = AppInfo.DataRoot,
                ["cacheText"] = L.F("Downloaded releases (the newest 3 per channel are kept, in {0}) and the custom builds you imported.", AppInfo.DownloadsDir),
                ["customBuildsText"] = L.T("Each sub-folder (or .zip / .7z) holding an OptiScaler DLL is a build you can install from a game's Custom box."),
                ["oldNightliesText"] = oldNightlies.Count == 0 ? "" : L.F("{0} older nightly builds that no game uses take {1}. The newest three stay.", oldNightlies.Count, DiskUsage.Format(oldNightlies.Sum(v => v.Bytes))),
                ["oldNightliesButton"] = oldNightlies.Count == 0 ? "" : L.F("Remove {0} ({1})", oldNightlies.Count, DiskUsage.Format(oldNightlies.Sum(v => v.Bytes))),
            },
            ["about"] = new JsonObject
            {
                ["version"] = $"{AppInfo.Name} {AppUpdates.FriendlyVersion}" + (Elevation.IsAdmin ? "  " + L.T("(running as administrator)") : ""),
                ["friendlyVersion"] = AppUpdates.FriendlyVersion,
                ["updateVersion"] = rel?.FriendlyName,
                ["checkAppUpdates"] = S.CheckAppUpdates,
                ["updateStatus"] = _appUpdateState ?? (rel is not null
                    ? L.F("{0} is out: update now, the app opens again by itself.", rel.FriendlyName)
                    : AppUpdates.IsBetaChannel
                        ? L.F("You have {0} (V3 beta channel). Updates come from GitHub for every V3 release, beta or stable.", AppUpdates.FriendlyVersion)
                        : L.F("You have {0}. New versions come from GitHub and install with one click.", AppUpdates.FriendlyVersion)),
            },
        };
    }

    static void SetValue(JsonObject a)
    {
        var key = WebBridge.Str(a, "key");
        var str = a["value"] is JsonValue jv && jv.TryGetValue<string>(out var sv) ? sv : "";
        double num = a["value"] is JsonValue jn && jn.TryGetValue<double>(out var dv) ? dv : 0;
        bool on = a["value"] is JsonValue jb && jb.TryGetValue<bool>(out var bv) && bv;
        var sub = WebBridge.Str(a, "sub");

        switch (key)
        {
            case "language": S.Language = str; break;
            case "palette":
                S.Palette = str;
                App.Window?.ApplyTheme(S.Theme);
                break;
            case "customColor":
                switch (sub)
                {
                    case "accent": S.CustomAccent = str; break;
                    case "tint": S.CustomTint = str; break;
                    case "background": S.CustomBackground = str; S.CustomBackdrop = true; break;
                    case "backdropOn": S.CustomBackdrop = on; break;
                    case "text": S.CustomText = str; S.CustomTextOn = true; break;
                    case "textOn": S.CustomTextOn = on; break;
                    case "fromPalette":
                        var from = Palettes.Get(str);
                        if (from.Accent is { } ac) S.CustomAccent = Palettes.ToHex(ac);
                        if ((from.Tint ?? from.Accent) is { } ti) S.CustomTint = Palettes.ToHex(ti);
                        S.CustomBackdrop = from.Backdrop is not null;
                        if (from.Backdrop is { } bk) S.CustomBackground = Palettes.ToHex(bk.Top);
                        S.CustomTextOn = from.Text is not null;
                        if (from.Text is { } tx) S.CustomText = Palettes.ToHex(tx);
                        break;
                }
                S.Palette = "Custom";
                App.Window?.ApplyTheme(S.Theme);
                break;
            case "material": S.Material = on; App.Window?.ApplyTheme(S.Theme); break;
            case "shading": S.Shading = on; App.Window?.ApplyTheme(S.Theme); break;
            case "bannerMirror": S.BannerMirror = on; break;
            case "cover3d": S.Cover3DCases = on; LibraryFeed.Changed(); break;
            case "animateOnHover": S.AnimateCoversOnHover = on; LibraryFeed.Changed(); break;
            case "autoBrightness": S.AutoBrightness = on; break;
            case "gameBrightness": S.GameBrightness = Math.Clamp((int)Math.Round(num), 0, 100); break;
            case "interfaceSize":
                S.InterfaceSize = (int)num;
                UiScale.Set(S.InterfaceSize);
                break;
            case "scrollBarsShown":
                S.HideScrollBars = !on;
                WebHost.Post("theme", WebTheme.Tokens());
                break;
            case "tabIcons": S.TabIcons = str; break;
            case "iconSpot": if (on) S.HiddenIcons.Remove(sub); else S.HiddenIcons.Add(sub); break;
            case "pagePart": if (on) S.HiddenPageParts.Remove(sub); else S.HiddenPageParts.Add(sub); break;

            case "hardwareAccel": S.HardwareAcceleration = on; MediaPolicy.NotifyEffectsChanged(); break;
            case "pauseInGame": S.PauseEffectsInGame = on; MediaPolicy.NotifyEffectsChanged(); break;
            case "backgroundSaver": S.BackgroundSaver = on; MediaPolicy.NotifyEffectsChanged(); break;
            case "closeToTray": S.CloseToTray = on; break;
            case "hideWhilePlaying": S.HideWhilePlaying = on; break;
            case "startWithWindows":
                try { Startup.Set(on); S.StartWithWindows = on; }
                catch (Exception ex) { App.Window?.ShowError(L.T("Could not change the start with Windows setting"), ex.Message, ex); }
                break;
            case "startOpensWindow": S.StartOpensWindow = on; break;
            case "startInBigPicture": S.StartInBigPicture = on; break;
            case "xboxFseMode":
                S.XboxFseMode = on;
                App.Window?.GamepadSettingChanged();
                break;
            case "tabToggle":
                if (on) S.HiddenTabs.Remove(sub); else S.HiddenTabs.Add(sub);
                if (GameTabs.All.All(x => S.HiddenTabs.Contains(x.Id))) S.HiddenTabs.Remove("overview");
                break;
            case "showCoverOverlays": S.ShowCoverOverlays = on; LibraryFeed.Changed(); break;
            case "coverTag": S.SetCoverTag(sub, on); LibraryFeed.Changed(); break;
            case "backupGameFiles": S.BackupGameFiles = on; break;
            case "modBackupsMode": S.ModBackups = str; break;
            case "showHltb": S.ShowHltb = on; break;
            case "showMetacritic": S.ShowMetacritic = on; break;
            case "scanStore":
                switch (sub)
                {
                    case "Steam": S.ScanSteam = on; break;
                    case "Epic": S.ScanEpic = on; break;
                    case "GOG": S.ScanGog = on; break;
                    case "Xbox": S.ScanXbox = on; break;
                    case "Ubisoft": S.ScanUbisoft = on; break;
                    case "EA": S.ScanEa = on; break;
                    case "Rockstar": S.ScanRockstar = on; break;
                }
                SettingsStore.Save();
                _ = AppState.RescanAsync();
                Push();
                return;

            case "gamepadInput":
                S.GamepadInput = on;
                App.Window?.GamepadSettingChanged();
                break;
            case "padButton":
                if (Enum.TryParse<PadAction>(sub, out var pa))
                {
                    PadKey? pk = Enum.TryParse<PadKey>(str, out var parsed) ? parsed : null;
                    PadActions.Set(pa, pk);
                }
                break;
            case "homeButton": S.Controller.HomeButton = on; App.Window?.HomeButtonSettingChanged(); break;
            case "homeTrigger": S.Controller.HomeTrigger = str; break;
            case "homeOpens": S.Controller.HomeOpens = str; break;
            case "homeGoesBack": S.Controller.HomeGoesBack = on; break;
            case "homePlayStation": S.Controller.HomePlayStation = on; App.Window?.HomeButtonSettingChanged(); break;

            case "popupsOn": S.AchievementPopups = on; break;
            case "popupLook":
                S.Popup.Look = str;
                SettingsStore.Save();
                AchievementPopup.ShowTest();
                Push();
                return;
            case "popupCorner": S.Popup.Corner = str; break;
            case "popupPlaceX": S.Popup.X = Math.Clamp(num / 100.0, 0, 1); AchievementPopup.MovePlacement(); break;
            case "popupPlaceY": S.Popup.Y = Math.Clamp(num / 100.0, 0, 1); AchievementPopup.MovePlacement(); break;
            case "popupScreen": S.Popup.Screen = str; break;
            case "popupSize": S.Popup.Size = str; break;
            case "popupStyle": S.Popup.Style = str; break;
            case "popupCustomColor": S.Popup.CustomColor = str; break;
            case "popupSeconds": S.Popup.Seconds = num; break;
            case "popupRarity": S.Popup.ShowRarity = on; break;
            case "popupLookBack": S.Popup.ColoursOf(sub is { Length: > 0 } ? sub : S.Popup.Look == "Auto" ? "Steam" : S.Popup.Look).Background = str; break;
            case "popupLookText": S.Popup.ColoursOf(sub is { Length: > 0 } ? sub : S.Popup.Look == "Auto" ? "Steam" : S.Popup.Look).Text = str; break;
            case "popupOpacity": S.Popup.Opacity = Math.Clamp(num / 100.0, 0.6, 1); break;
            case "soundMode": S.Popup.Sound = str; break;
            case "soundVolume": S.Popup.Volume = Math.Clamp(num / 100.0, 0, 1); break;
            case "soundPreset":
                if (S.Popup.SoundPresets.TryGetValue(str, out var preset)) AchievementSounds.Apply(S.Popup, preset);
                break;
            case "achSource":
                switch (sub)
                {
                    case "steam": S.ReadSteamAchievements = on; break;
                    case "local": S.ReadSteamEmulator = on; AchievementWatcher.RestartLocal(); break;
                    case "xbox": S.ReadXboxAchievements = on; break;
                    case "xboxLive": S.XboxLivePopups = on; break;
                    case "gog": S.ReadGogAchievements = on; break;
                    case "epic":
                        S.ReadEpicAchievements = on;
                        if (on && EpicAccount.SignedIn && App.Window?.DispatcherQueue is { } dq) Library.RefreshAfterEpicChange(dq);
                        break;
                }
                break;
            case "achScreenshot": S.AchScreenshot = on; break;
            case "achScreenshotPopup": S.AchScreenshotWithPopup = on; break;
            case "achProgressOn": S.AchProgressPopupsOn = on; break;
            case "achProgressStep": S.AchProgressStep = (int)num; break;
            case "achRumble": S.AchRumble = on; break;
            case "achHistoryOn": S.AchHistory = on; break;

            case "showBell": S.ShowBell = on; App.Window?.InboxSettingsChanged(); break;
            case "inboxKeepDays": S.InboxKeepDays = (int)num; App.Window?.InboxSettingsChanged(); break;
            case "inboxSource":
                if (on) S.InboxOff.Remove(sub); else S.InboxOff.Add(sub);
                App.Window?.InboxSettingsChanged();
                break;
            case "popupSource":
                if (sub == Inbox.Ultra)
                {
                    S.UltraPlusNotify = on;
                    if (on) MainWindow.MarkUltraUpdatesSeen();
                    S.PopupOff.Remove(Inbox.Ultra);
                }
                else
                {
                    if (on) S.PopupOff.Remove(sub); else S.PopupOff.Add(sub);
                }
                App.Window?.InboxSettingsChanged();
                break;
            case "quietWhilePlaying": S.QuietWhilePlaying = on; App.Window?.InboxSettingsChanged(); break;

            case "cloudEnabled": CloudSaves.Settings.Enabled = on; break;
            case "cloudUse":
                CloudSaves.Use(sub, on);
                if (on) App.Window?.ShowSuccess(L.F("Cloud saves go to {0} now.", CloudSaves.StoreName));
                break;
            case "cloudKeep": CloudSaves.Settings.KeepVersions = Math.Clamp((int)num, 1, 30); break;
            case "cloudSyncConfig":
                CloudSaves.Settings.SyncConfig = on;
                if (on && CloudSaves.On) _ = Task.Run(() => ConfigSync.PushAsync(CancellationToken.None));
                break;

            case "autoUpdateGames": S.AutoUpdateGames = on; break;
            case "shortcutOnInstall": S.ShortcutOnInstall = on; break;
            case "cacheBudgetGb":
                S.CacheBudgetGb = (int)num;
                SettingsStore.Save();
                _ = CacheJanitor.RunAsync().ContinueWith(_ => _ = LoadAsyncSizes(), TaskScheduler.Default);
                Push();
                return;
            case "checkAppUpdates": S.CheckAppUpdates = on; break;
        }

        SettingsStore.Save();
        Changed();
    }

    static async Task<JsonNode?> RunActionAsync(JsonObject a)
    {
        var action = WebBridge.Str(a, "action");
        var arg = WebBridge.Str(a, "arg");
        var w = App.Window;

        switch (action)
        {
            case "restart": App.Restart(); break;
            case "chooseFeatures": w?.ShowFeaturePicker(firstStart: false, () => Changed()); break;
            case "startTour": w?.StartTour(); break;
            case "resetTabs":
                S.TabOrder.Clear();
                S.HiddenTabs.Clear();
                foreach (var g in S.Games.Values) g.HiddenTabs.Clear();
                SettingsStore.Save();
                w?.ShowSuccess(L.T("Every tab is back, in the default order, on every game."));
                break;
            case "resetPad":
                PadActions.Reset();
                SettingsStore.Save();
                break;
            case "githubCli":
                if (await GitHubAuth.UseCliAsync()) w?.ShowSuccess(L.F("Signed in to GitHub as {0}.", GitHubAuth.Login ?? "GitHub"));
                else w?.ShowError(L.T("GitHub sign-in"), L.T("The GitHub CLI is not signed in any more."));
                break;
            case "githubSignIn":
                await GitHubSignIn.SignInAsync();
                break;
            case "githubSignOut":
                GitHubAuth.SignOut();
                break;
            case "addLibrary":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } libDir && !S.GameLibraries.Contains(libDir, StringComparer.OrdinalIgnoreCase))
                {
                    S.GameLibraries.Add(libDir);
                    SettingsStore.Save();
                    _ = AppState.RescanAsync();
                }
                break;
            case "removeLibrary":
                S.GameLibraries.Remove(arg);
                SettingsStore.Save();
                _ = AppState.RescanAsync();
                break;
            case "removeCustom":
                S.CustomGames.RemoveAll(c => c.ExePath.Equals(arg, StringComparison.OrdinalIgnoreCase));
                SettingsStore.Save();
                _ = AppState.RescanAsync();
                break;
            case "unhideGame":
                S.HiddenGames.Remove(arg);
                SettingsStore.Save();
                w?.RefreshList();
                LibraryFeed.Changed();
                break;
            case "restoreDefaults":
                RestoreDefaults(arg);
                break;
            case "testPopup": AchievementPopup.ShowTest(); break;
            case "placePopup": AchievementPopup.Place((x, y) => { S.Popup.X = x; S.Popup.Y = y; SettingsStore.Save(); Changed(); }); break;
            case "previewGame":
                if (AppState.Find(arg) is { } pg && !await AchievementWatcher.PreviewAsync(pg))
                    w?.ShowError(L.T("No achievements"), L.F("{0} has no achievements that can be read on this PC.", pg.Title));
                break;
            case "previewPlatinum":
                if (AppState.Find(arg) is { } pp)
                {
                    if (!await AchievementWatcher.PreviewPlatinumAsync(pp))
                        w?.ShowError(L.T("No platinum"), L.F("{0} has no achievement for unlocking all the others, so it has no platinum.", pp.Title));
                }
                else AchievementPopup.ShowTestPlatinum();
                break;
            case "previewProgress":
                if (AppState.Find(arg) is { } pr)
                {
                    if (!await AchievementWatcher.PreviewProgressAsync(pr))
                        w?.ShowError(L.T("No achievements"), L.F("{0} has no achievements that can be read on this PC.", pr.Title));
                }
                else AchievementPopup.ShowReplacing(new Toast(L.T("Sample achievement"), L.T("A step towards an achievement"), null, "Hybrid Launcher", 12.5, Progress: "3 / 10"));
                break;
            case "playWav":
                if (arg.Length == 0) AchievementPopup.PlaySample();
                else AchievementPopup.PlaySample(arg == "All" ? AchievementPopup.EveryTier : arg);
                break;
            case "pickWav":
                if (w is not null && await Pickers.PickFileAsync(w, ".wav") is { } wav)
                {
                    if (arg == "All") S.Popup.SoundFile = wav;
                    else S.Popup.TierSounds[arg] = wav;
                    SettingsStore.Save();
                }
                break;
            case "clearWav":
                if (arg == "All") S.Popup.SoundFile = null;
                else S.Popup.TierSounds.Remove(arg);
                SettingsStore.Save();
                break;
            case "savePreset":
                if (!string.IsNullOrWhiteSpace(arg))
                {
                    var cur = new Dictionary<string, string>(StringComparer.OrdinalIgnoreCase);
                    if (S.Popup.SoundFile is { Length: > 0 } sfp) cur["All"] = sfp;
                    foreach (var kv in S.Popup.TierSounds) if (kv.Value is { Length: > 0 }) cur[kv.Key] = kv.Value;
                    S.Popup.SoundPresets[arg.Trim()] = cur;
                    SettingsStore.Save();
                }
                break;
            case "loadSoundFolder":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } sdir)
                {
                    var p = AchievementSounds.FromFolder(sdir);
                    if (p.Count == 0) w.ShowError(L.T("No sounds"), L.F("{0} has no .wav files.", Path.GetFileName(sdir)));
                    else
                    {
                        S.Popup.SoundPresets[Path.GetFileName(sdir.TrimEnd('\\', '/')) is { Length: > 0 } sn ? sn : L.T("My sounds")] = p;
                        AchievementSounds.Apply(S.Popup, p);
                        SettingsStore.Save();
                        w.ShowSuccess(L.F("{0} sounds loaded from {1}.", p.Count, Path.GetFileName(sdir)));
                    }
                }
                break;
            case "deleteSoundPreset":
                S.Popup.SoundPresets.Remove(arg);
                SettingsStore.Save();
                break;
            case "addLocalFolder":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } ldir && !S.LocalAchievementFolders.Contains(ldir, StringComparer.OrdinalIgnoreCase))
                {
                    S.LocalAchievementFolders.Add(ldir);
                    AchievementWatcher.RestartLocal();
                    SettingsStore.Save();
                }
                break;
            case "removeLocalFolder":
                S.LocalAchievementFolders.Remove(arg);
                AchievementWatcher.RestartLocal();
                SettingsStore.Save();
                break;
            case "xboxSignIn":
                if (await AccountSignIn.XboxAsync() is { } tag) w?.ShowSuccess(L.F("Signed in to Xbox as {0}.", tag));
                break;
            case "xboxSignOut":
                XboxAccount.SignOut();
                break;
            case "epicCheck":
                await EpicWeb.ShowCheckAsync();
                break;
            case "pickScreenshotDir":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } scDir) { S.AchScreenshotDir = scDir; SettingsStore.Save(); }
                break;
            case "resetScreenshotDir":
                S.AchScreenshotDir = "";
                SettingsStore.Save();
                break;
            case "openScreenshots":
                Directory.CreateDirectory(UnlockExtras.ScreenshotRoot);
                Shell.Open(UnlockExtras.ScreenshotRoot);
                break;
            case "tryRumble": UnlockExtras.Rumble(); break;
            case "exportHistory":
                if (w is not null && await Pickers.PickSaveAsync(w, "Unlock history", ("CSV", ".csv"), ("JSON", ".json")) is { } expPath)
                {
                    AchievementHistory.Export(AchievementHistory.All(), expPath);
                    w.ShowSuccess(L.F("Unlock history saved to {0}.", Path.GetFileName(expPath)));
                }
                break;
            case "clearHistory": AchievementHistory.Clear(); break;
            case "clearInbox": Inbox.Clear(); break;
            case "stopOptiFollow":
                S.OptiFollow.Clear();
                SettingsStore.Save();
                w?.OptiFollowChanged();
                break;
            case "stopModsFollow":
                Core.Mods.ModUpdates.ClearAll(S);
                SettingsStore.Save();
                w?.ModFollowChanged();
                break;
            case "oneDriveSetup":
                if (OneDrive.AppPath() is { } odExe) Ui.Open(odExe);
                else Ui.Open("https://www.microsoft.com/microsoft-365/onedrive/download");
                break;
            case "megaSignIn":
                if (await CloudSignIn.MegaAsync() is { } who)
                {
                    CloudSaves.Use("mega", true);
                    SettingsStore.Save();
                    w?.ShowSuccess(L.F("Cloud saves go to {0} ({1}) now.", CloudSaves.StoreName, who));
                }
                break;
            case "megaSignOut": await MegaAuth.SignOutAsync(); break;
            case "pickCloudFolder":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } cdir)
                {
                    cdir = FolderStore.Resolve(cdir);
                    if (!FolderStore.Writable(cdir)) w.ShowError(L.T("Cloud saves"), L.F("Hybrid Launcher cannot write in \"{0}\": pick a folder inside it.", cdir));
                    else { CloudSaves.Use("folder", true); CloudSaves.Settings.Folder = cdir; SettingsStore.Save(); }
                }
                break;
            case "removeCloudFolder":
                CloudSaves.Use("folder", false);
                CloudSaves.Settings.Folder = null;
                SettingsStore.Save();
                break;
            case "syncAllCloud":
                try
                {
                    var (up, down, skipped) = await CloudSync.SyncAllAsync(new Progress<string>(n => { _syncState = L.F("Checking {0}…", n); Changed(); }));
                    _syncState = L.F("{0} sent, {1} brought here, {2} to decide.", up, down, skipped);
                }
                catch (Exception ex) { _syncState = ex.Message; }
                Changed();
                return new JsonObject { ["text"] = _syncState };
            case "refresh": break;
            case "openCloudFolder":
                if (OneDrive.Folder() is { } odf) GameLauncher.OpenFolder(Directory.CreateDirectory(Path.Combine(odf, FolderStore.RootName)).FullName);
                break;
            case "checkGameUpdates":
                while (GameUpdater.Checking) await Task.Delay(250);
                int started = await GameUpdater.CheckNowAsync(evenIfOff: true);
                int waiting = GameUpdater.Available.Count;
                return new JsonObject
                {
                    ["text"] = started > 0 ? L.F("{0} update(s) started in Downloads.", started)
                        : waiting > 0 ? L.F("{0} update(s) waiting in Downloads.", waiting)
                        : L.T("Every game is up to date."),
                };
            case "storeUpdates": GameLauncher.OpenUri("ms-windows-store://downloadsandupdates"); break;
            case "deleteVersion":
            case "renameVersion":
            case "deleteOldNightlies":
                await SavedVersionDoAsync(action, arg);
                break;
            case "clearOptiCache":
                try
                {
                    foreach (var d in Directory.GetDirectories(AppInfo.DownloadsDir)) Directory.Delete(d, recursive: true);
                    var work = Path.Combine(AppInfo.CacheDir, "work");
                    if (Directory.Exists(work)) Directory.Delete(work, recursive: true);
                }
                catch (Exception ex) { w?.ShowError(L.T("Could not clear the cache"), ex.Message, ex); }
                await LoadAsyncSizes();
                break;
            case "emptyPageCache":
                long freed = await CacheJanitor.ClearAsync();
                w?.ShowInfo(L.F("Game page cache emptied: {0} freed. Pages fetch what they show again.", DiskUsage.Format(freed)));
                await LoadAsyncSizes();
                break;
            case "changeBuildsDir":
                if (w is not null && await Pickers.PickFolderAsync(w) is { } bdir) { S.CustomBuildsDir = bdir; SettingsStore.Save(); }
                break;
            case "resetBuildsDir":
                S.CustomBuildsDir = null;
                SettingsStore.Save();
                break;
            case "openFolder":
                if (arg == "logs") GameLauncher.OpenFolder(AppInfo.LogsDir);
                else if (arg == "data") GameLauncher.OpenFolder(AppInfo.DataRoot);
                else if (arg == "builds") GameLauncher.OpenFolder(Directory.CreateDirectory(CustomBuilds.Dir(S)).FullName);
                else if (Directory.Exists(arg)) Shell.Open(arg);
                break;
            case "openFile":
                if (File.Exists(arg) || Directory.Exists(arg)) Shell.Open(arg);
                break;
            case "checkAppUpdates":
                if (AppUpdater.Available is { } ready && WebDialogs.Available) { await AppUpdater.OfferAsync(ready); break; }
                _appUpdateState = L.T("Checking GitHub…");
                Changed();
                var found = await AppUpdater.CheckAsync(quiet: false);
                _appUpdateState = found is null ? L.F("You have the newest version ({0}).", AppUpdates.FriendlyVersion) : null;
                Push();
                if (found is not null && WebDialogs.Available) await AppUpdater.OfferAsync(found);
                return new JsonObject { ["found"] = found is not null };
            case "reportBug":
                try
                {
                    var (file, url) = await Task.Run(() =>
                    {
                        var saved = BugReport.SaveLog();
                        return (saved, BugReport.FormUrl(AppUpdates.DisplayVersion, BugReport.SystemLine(), Path.GetFileName(saved)));
                    });
                    Ui.Open(url);
                    System.Diagnostics.Process.Start("explorer.exe", $"/select,\"{file}\"")?.Dispose();
                }
                catch { Ui.Open(BugReport.IssuesUrl + "/new/choose"); }
                break;
            case "openUri":
                if (!string.IsNullOrEmpty(arg)) GameLauncher.OpenUri(arg);
                break;
        }

        Push();
        return null;
    }

    static void RestoreDefaults(string tab)
    {
        var d = new AppSettings();
        switch (tab)
        {
            case "features":
                S.HardwareAcceleration = d.HardwareAcceleration;
                MediaPolicy.NotifyEffectsChanged();
                S.CloseToTray = d.CloseToTray;
                if (S.StartWithWindows != d.StartWithWindows) { try { Startup.Set(d.StartWithWindows); S.StartWithWindows = d.StartWithWindows; } catch (Exception ex) { Log.Warn($"RestoreDefaults Startup.Set: {ex.Message}"); } }
                S.ShowHltb = d.ShowHltb;
                S.ShowMetacritic = d.ShowMetacritic;
                (S.ScanSteam, S.ScanEpic, S.ScanGog, S.ScanXbox) = (d.ScanSteam, d.ScanEpic, d.ScanGog, d.ScanXbox);
                (S.ScanUbisoft, S.ScanEa, S.ScanRockstar) = (d.ScanUbisoft, d.ScanEa, d.ScanRockstar);
                S.TabOrder.Clear();
                S.HiddenTabs.Clear();
                foreach (var g in S.Games.Values) { g.HiddenTabs.Clear(); g.View = null; }
                S.GameView = d.GameView;
                S.DashboardOrder.Clear();
                S.DashboardHidden.Clear();
                _ = AppState.RescanAsync();
                break;
            case "controller":
                S.GamepadInput = d.GamepadInput;
                S.Controller = d.Controller;
                App.Window?.GamepadSettingChanged();
                App.Window?.HomeButtonSettingChanged();
                break;
            case "achievements":
                S.AchievementPopups = d.AchievementPopups;
                S.Popup = d.Popup;
                break;
            case "storage":
                S.CustomBuildsDir = d.CustomBuildsDir;
                break;
            default:
                S.Language = d.Language;
                S.Palette = d.Palette;
                S.Material = d.Material;
                S.Shading = d.Shading;
                S.BannerMirror = d.BannerMirror;
                S.TabIcons = d.TabIcons;
                S.CustomAccent = d.CustomAccent;
                S.CustomTint = d.CustomTint;
                S.CustomBackground = d.CustomBackground;
                S.CustomBackdrop = d.CustomBackdrop;
                S.CustomTextOn = d.CustomTextOn;
                S.CustomText = d.CustomText;
                S.InterfaceSize = d.InterfaceSize;
                S.HideScrollBars = d.HideScrollBars;
                UiScale.Set(S.InterfaceSize);
                App.Window?.ApplyTheme(S.Theme);
                WebHost.Post("theme", WebTheme.Tokens());
                break;
        }
        SettingsStore.Save();
        App.Window?.ShowSuccess(L.F("{0}: defaults restored.", tab));
    }

    static JsonObject BuildHistory()
    {
        var list = new JsonArray();
        foreach (var e in AchievementHistory.All().Take(400))
        {
            list.Add((JsonNode)new JsonObject
            {
                ["when"] = e.At.ToString("d MMM yyyy HH:mm"),
                ["name"] = e.Name,
                ["detail"] = e.Game + (e.Points is > 0 ? $"  ·  {e.Points} G" : "") + (e.Percent is { } p ? "  ·  " + L.F("{0:0.#}% of players", p) : ""),
                ["screenshot"] = e.Screenshot is { } s && File.Exists(s) ? s : null,
            });
        }
        return new JsonObject { ["items"] = list };
    }

    internal static string SavedVersionsSummary(List<SavedVersion> list) => list.Count == 0
        ? L.T("None yet. Versions are saved here when you install them, and custom builds when you import them.")
        : L.N(list.Count, "{0} version", "{0} versions") + "  ·  " + L.F("{0} in total", DiskUsage.Format(list.Sum(v => v.Bytes)));

    internal static JsonArray BuildSavedVersions(AppSettings s, List<SavedVersion> list)
    {
        var arr = new JsonArray();
        foreach (var v in list)
        {
            var usedBy = SavedVersions.UsedBy(v, s, id => AppState.Find(id)?.Name);
            var key = Path.GetFileName(v.Folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
            var label = s.VersionNames.TryGetValue(key, out var customName) && customName.Length > 0 ? customName : v.Name;
            var both = label != v.Name ? $"{label} ({v.Name})" : v.Name;
            arr.Add((JsonNode)new JsonObject
            {
                ["id"] = v.Folder,
                ["channel"] = L.T(v.ChannelLabel),
                ["fileName"] = key,
                ["name"] = label,
                ["size"] = DiskUsage.Format(v.Bytes),
                ["usedBy"] = string.Join(", ", usedBy),
                ["bytes"] = v.Bytes,
                ["kind"] = v.Channel.ToString(),
                ["original"] = v.Name,
                ["renamed"] = label != v.Name,
                ["line"] = (label != v.Name ? v.Name + "  ·  " : "") + $"{v.Date:yyyy-MM-dd}  ·  {DiskUsage.Format(v.Bytes)}" + (usedBy.Count > 0 ? "  ·  " + L.F("installed in {0}", string.Join(", ", usedBy)) : ""),
                ["deleteText"] = usedBy.Count > 0 ? L.F("Delete {0}? {1}: the games keep working and can still be uninstalled.", both, string.Join(", ", usedBy)) : L.F("Delete {0}?", both),
                ["deleteButton"] = L.F("Delete ({0})", DiskUsage.Format(v.Bytes)),
                ["path"] = v.Folder,
            });
        }
        return arr;
    }

    internal static async Task SavedVersionDoAsync(string action, string arg)
    {
        var list = _savedVersions.Count > 0 ? _savedVersions : await Task.Run(() => SavedVersions.ListAsync(AppState.Settings, CancellationToken.None));
        var s = AppState.Settings;
        switch (action)
        {
            case "deleteVersion":
            {
                var target = list.FirstOrDefault(v =>
                    $"{L.T(v.ChannelLabel)}|{v.Folder}|{Path.GetFileName(v.Folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar))}" == arg || v.Folder == arg);
                if (target is not null)
                {
                    var key = Path.GetFileName(target.Folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                    var label = s.VersionNames.TryGetValue(key, out var cn) && cn.Length > 0 ? cn : target.Name;
                    var both = label != target.Name ? $"{label} ({target.Name})" : target.Name;
                    try
                    {
                        await Task.Run(() => SavedVersions.Delete(target));
                        s.VersionNames.Remove(key);
                        SettingsStore.Save();
                        App.Window?.ShowSuccess(L.F("Deleted {0} ({1} freed).", both, DiskUsage.Format(target.Bytes)));
                    }
                    catch (Exception ex) { App.Window?.ShowError(L.T("Could not delete the version"), ex.Message, ex); }
                    _savedVersions = await Task.Run(() => SavedVersions.ListAsync(s, CancellationToken.None));
                    Changed();
                }
                break;
            }
            case "renameVersion":
            {
                var parts = arg.Split('\n', 2);
                var rv = list.FirstOrDefault(v => v.Folder == parts[0]);
                if (rv is not null)
                {
                    var nk = Path.GetFileName(rv.Folder.TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar));
                    var nn = parts.Length > 1 ? parts[1].Trim() : "";
                    if (nn.Length == 0 || nn == rv.Name) s.VersionNames.Remove(nk);
                    else s.VersionNames[nk] = nn;
                    SettingsStore.Save();
                    Changed();
                }
                break;
            }
            case "deleteOldNightlies":
            {
                var old = SavedVersions.OldNightlies(list, s);
                await Task.Run(() => { foreach (var v in old) try { SavedVersions.Delete(v); } catch { } });
                _savedVersions = await Task.Run(() => SavedVersions.ListAsync(s, CancellationToken.None));
                Changed();
                break;
            }
        }
    }
}
