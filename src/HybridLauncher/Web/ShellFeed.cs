using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Media;
using HybridLauncher.Helpers;
using Windows.Gaming.Input;

namespace HybridLauncher.Web;

/// <summary>
/// Full-viewport shell state and commands: title bar (window state, back/forward, update pill, notification inbox),
/// sidebar (profile chip, search, list filters, collapsible/resizable width, pinned/grouped/owned games with live states,
/// friends, add game, settings), plus pure-React context menus, filter popovers and toasts.
/// </summary>
internal static class ShellFeed
{
    static string? _inboxFilter;
    static List<InboxEntry>? _inboxUndo;
    static readonly Dictionary<string, int> IconVersions = new(StringComparer.OrdinalIgnoreCase);
    static DispatcherQueueTimer? _bpTimer;

    public static bool IsBigPicture { get; private set; }

    static void SyncBpTimer()
    {
        if (!IsBigPicture || MediaPolicy.WindowHidden)
        {
            _bpTimer?.Stop();
            return;
        }
        if (_bpTimer is null)
        {
            _bpTimer = DispatcherQueue.Main.CreateTimer();
            _bpTimer.Interval = TimeSpan.FromSeconds(20);
            _bpTimer.IsRepeating = true;
            _bpTimer.Tick += (_, _) => { if (IsBigPicture && !MediaPolicy.WindowHidden) Changed(); };
        }
        _bpTimer.Start();
        Changed();
    }

    public static void SetBigPicture(bool on)
    {
        if (IsBigPicture == on) return;
        IsBigPicture = on;
        Win32Host.SetFullscreen(on);
        if (on)
        {
            HardwareFeed.Shown();
            DownloadsFeed.Shown();
            ProfileFeed.Shown();
            SettingsFeed.Shown();
        }
        else if (!string.Equals(WebHost.Route, "downloads", StringComparison.OrdinalIgnoreCase))
        {
            DownloadsFeed.Hidden();
        }
        SyncBpTimer();
        Changed();
    }

    public static void Register()
    {
        AppState.GamesChanged += Changed;
        AppState.PinsChanged += Changed;
        MediaPolicy.Changed += SyncBpTimer;
        OwnedLibrary.Loaded += Changed;
        Library.StatsReady += Changed;
        Library.OwnedStatsReady += Changed;
        GameSessions.Changed += _ => Changed();
        Downloads.Changed += Changed;
        GameUpdater.Changed += Changed;
        AppUpdater.Changed += Changed;
        Inbox.Changed += Changed;
        Profiles.Changed += Changed;
        FriendsFeed.CountChanged += Changed;
        ThemeRes.Applied += Changed;

        WebBridge.On("shell.navigate", a =>
        {
            if (App.Window is not { } w) return;
            var route = WebBridge.Str(a, "route");
            var id = WebBridge.Str(a, "id");
            switch (route)
            {
                case "library": w.OpenLibrary(); break;
                case "mods": w.OpenMods(); break;
                case "downloads": w.OpenDownloads(); break;
                case "hardware": w.OpenHardware(); break;
                case "profile": w.OpenProfileFromWeb(); break;
                case "settings": w.OpenSettings(string.IsNullOrEmpty(id) ? AppState.Settings.SettingsTab : id); break;
                case "game": if (!string.IsNullOrEmpty(id)) w.OpenGameFromWeb(id); break;
            }
        });

        // Words a page has in English and wants in the app's language (Big Picture's tx()): the same L.T as every page.
        WebBridge.On("l.translate", a => Task.FromResult<JsonNode?>(new JsonArray(((a["list"] as JsonArray) ?? []).Select(n => (JsonNode?)JsonValue.Create(L.T(n?.GetValue<string>() ?? ""))).ToArray())));
        WebBridge.On("shell.back", _ => App.Window?.GoBack());
        WebBridge.On("shell.forward", _ => App.Window?.GoForward());
        WebBridge.On("shell.minimize", _ => App.Window?.MinimizeWindow());
        WebBridge.On("shell.maximize", _ => App.Window?.ToggleMaximizeWindow());
        // Where the page's Maximize button is (physical pixels of the client area): Windows 11's snap layouts on it.
        WebBridge.On("shell.maxRect", a => Win32Host.SetMaxButtonRect(
            (int)Math.Round(WebBridge.Num(a, "x")), (int)Math.Round(WebBridge.Num(a, "y")),
            (int)Math.Round(WebBridge.Num(a, "w")), (int)Math.Round(WebBridge.Num(a, "h"))));
        WebBridge.On("shell.bigPicture", a =>
        {
            bool next = a["on"] is null ? !IsBigPicture : WebBridge.Bool(a, "on");
            SetBigPicture(next);
        });
        WebBridge.On("pad.tester", a => MainWindow.SetPadTester(WebBridge.Bool(a, "on")));
        WebBridge.On("shell.power", a =>
        {
            if (App.Window is not { } w) return;
            switch (WebBridge.Str(a, "action"))
            {
                case "desktop": SetBigPicture(false); break;
                case "minimize": w.MinimizeWindow(); break;
                case "quit": w.Quit(); break;
            }
        });
        WebBridge.On("shell.powerCaps", _ => Task.FromResult<JsonNode?>(PcPower.Caps()));
        WebBridge.On("shell.pcPower", a => Task.FromResult<JsonNode?>(PcPower.Run(WebBridge.Str(a, "action"))));
        WebBridge.On("shell.close", _ => App.Window?.CloseWindowFromWeb());
        WebBridge.On("shell.update", _ => App.Window?.OpenUpdateOffer());
        WebBridge.On("shell.friends", _ => App.Window?.OpenFriendsFromWeb());
        WebBridge.On("shell.profile", _ => App.Window?.OpenProfileFromWeb());

        // Files dropped on the window (their paths come with the message: WebHost puts them in args.files).
        WebBridge.On("shell.drop", a =>
        {
            if (a["files"] is JsonArray files) App.Window?.DropFromWeb(files.Select(f => f?.GetValue<string>() ?? ""));
        });
        WebBridge.On("shell.search", a => App.Window?.SetSearchFromWeb(WebBridge.Str(a, "text")));
        WebBridge.On("shell.pane", a =>
        {
            if (App.Window is not { } w) return;
            if (a["open"] is not null) w.SetPaneOpenFromWeb(WebBridge.Bool(a, "open"));
            if (a["width"] is not null) w.SetPaneWidthFromWeb(WebBridge.Num(a, "width"), WebBridge.Bool(a, "save"));
        });

        WebBridge.On("shell.fold", a =>
        {
            var key = WebBridge.Str(a, "key");
            if (string.IsNullOrEmpty(key)) return;
            Library.SetCollapsed(key, WebBridge.Bool(a, "folded"));
            App.Window?.ApplyFold(key);
            LibraryFeed.Changed();
            Changed();
        });

        WebBridge.On("shell.reorderGroups", a =>
        {
            if (a["keys"] is not JsonArray keys) return;
            Library.SaveGroupOrder(keys.Select(k => k is JsonValue v && v.TryGetValue<string>(out var s) ? s : "").Where(k => k.Length > 0));
            App.Window?.RefreshList();
            LibraryFeed.Changed();
            Changed();
        });

        WebBridge.On("shell.addGame", a =>
        {
            if (App.Window is not { } w) return;
            switch (WebBridge.Str(a, "kind"))
            {
                case "exe": w.AddGameExeFromWeb(); break;
                case "folder": w.AddLibraryFromWeb(); break;
                case "rescan": w.RescanFromWeb(); break;
            }
        });

        WebBridge.On("shell.inbox", a =>
        {
            var action = WebBridge.Str(a, "action");
            switch (action)
            {
                case "readAll":
                    Inbox.MarkAllRead();
                    break;
                case "clear":
                    _inboxUndo = Inbox.Clear();
                    Changed();
                    break;
                case "undo":
                    if (_inboxUndo is { Count: > 0 } undo)
                    {
                        _inboxUndo = null;
                        Inbox.Restore(undo);
                        Changed();
                    }
                    break;
                case "dropUndo":
                    _inboxUndo = null;
                    Changed();
                    break;
                case "filter":
                    var kind = WebBridge.Str(a, "kind");
                    _inboxFilter = string.IsNullOrEmpty(kind) ? null : kind;
                    Changed();
                    break;
                case "remove":
                {
                    var key = WebBridge.Str(a, "key");
                    if (Inbox.Entries.FirstOrDefault(e => EntryKey(e) == key) is { } entry)
                        Inbox.Remove(entry);
                    break;
                }
                case "open":
                {
                    var key = WebBridge.Str(a, "key");
                    if (Inbox.Entries.FirstOrDefault(e => EntryKey(e) == key) is { } entry)
                        App.Window?.OpenInboxEntryFromWeb(entry);
                    break;
                }
                case "settings":
                    App.Window?.OpenSettings("notifications");
                    break;
            }
        });

        WebBridge.On("shell.menu", a => Task.FromResult<JsonNode?>(BuildMenu(WebBridge.Str(a, "id"), WebBridge.Bool(a, "owned"))));

        WebBridge.On("shell.menuAction", a =>
        {
            App.Window?.RunGameMenuAction(
                WebBridge.Str(a, "id"),
                WebBridge.Bool(a, "owned"),
                WebBridge.Str(a, "action"),
                a["arg"] is JsonValue v && v.TryGetValue<string>(out var s) ? s : null);
        });

        WebBridge.On("shell.filters", a => Task.FromResult<JsonNode?>(BuildFilters(WebBridge.Bool(a, "list"))));

        WebBridge.On("shell.setFilter", a => ApplyFilter(a));
    }

    public static void ForgetIcon(string id)
    {
        IconVersions[id] = IconVersions.GetValueOrDefault(id) + 1;
        Changed();
    }

    public static void Changed() => WebFeeds.Later("shell", () => Push());

    public static void Push(bool force = false)
    {
        using var __perf = UiPerf.Scope("ShellFeed.Push");
        WebFeeds.Send("shell", Build(), force);
    }

    /// <summary>A note at the foot of the window (ToastStack.tsx); <paramref name="actionCommand"/> is a bridge command its button runs.</summary>
    public static void PushToast(string severity, string title, string message, int durationMs, string? help = null, string? actionLabel = null, string? actionCommand = null)
    {
        WebHost.Post("shell.toast", new JsonObject
        {
            ["id"] = Environment.TickCount64,
            ["severity"] = severity,
            ["title"] = title,
            ["message"] = message,
            ["duration"] = durationMs,
            ["help"] = help,
            ["helpLabel"] = help is null ? null : L.T("Troubleshooting"),
            ["action"] = actionLabel is null ? null : new JsonObject { ["label"] = actionLabel, ["cmd"] = actionCommand },
        });
    }

    static string EntryKey(InboxEntry e) => $"{e.Time:O}|{e.Kind}|{e.GameId}|{e.Title}";

    static JsonObject Build()
    {
        var w = App.Window;
        var s = AppState.Settings;
        var route = WebHost.Showing ? WebHost.Route : "";
        var lf = Library.ListFilter;
        var filterText = w?.WebSearchFilter ?? "";

        // ---- Window & TitleBar ----
        var release = AppUpdater.Available;
        var entries = Inbox.Entries;
        int unread = entries.Count(e => !e.Read);
        var kinds = entries.Select(x => x.Kind).Distinct().OrderBy(k => k == Inbox.App ? 4 : k == Inbox.Achievement ? 3 : k == Inbox.Ultra ? 2 : k == Inbox.Mods ? 1 : 0).ToList();
        if (_inboxFilter is not null && !kinds.Contains(_inboxFilter)) _inboxFilter = null;

        var inboxKinds = new JsonArray();
        foreach (var k in kinds)
        {
            inboxKinds.Add((JsonNode)new JsonObject
            {
                ["kind"] = k,
                ["label"] = MainWindow.InboxKindName(k),
                ["count"] = entries.Count(x => x.Kind == k),
            });
        }

        var inboxItems = new JsonArray();
        foreach (var entry in entries)
        {
            var (glyph, color) = MainWindow.InboxKindVisual(entry.Kind);
            var game = entry.GameId is null ? null : AppState.Find(entry.GameId);
            bool clickable = entry.Kind == Inbox.App ? release is not null : game is not null;
            inboxItems.Add((JsonNode)new JsonObject
            {
                ["key"] = EntryKey(entry),
                ["kind"] = entry.Kind,
                ["kindName"] = MainWindow.InboxKindName(entry.Kind),
                ["glyph"] = glyph,
                ["color"] = color,
                ["title"] = entry.Title,
                ["text"] = entry.Text ?? "",
                ["day"] = MainWindow.InboxDayGroup(entry.Time),
                ["when"] = MainWindow.InboxWhen(entry.Time),
                ["at"] = new DateTimeOffset(entry.Time.ToUniversalTime()).ToUnixTimeMilliseconds(),
                ["read"] = entry.Read,
                ["clickable"] = clickable,
                ["tip"] = clickable ? (entry.Kind == Inbox.App ? L.T("Open the update") : L.F("Open {0}", game!.Title)) : "",
            });
        }

        // ---- Sidebar: Profile & Badges ----
        var p = Profiles.Active;
        var accent = Palettes.Current?.Accent ?? Helpers.Colors.White;
        string? avatarUrl = p?.Picture is { } pic && File.Exists(pic)
            ? WebFiles.Url("avatar", p.Id, ((uint)HashCode.Combine(pic, File.GetLastWriteTimeUtc(pic).Ticks)).ToString("x"))
            : null;

        var profile = new JsonObject
        {
            ["hasProfile"] = p is not null,
            ["id"] = p?.Id ?? "",
            ["name"] = p?.Name ?? L.T("Create your profile"),
            ["initials"] = p is null ? "+" : Profiles.Initials(p.Name),
            ["avatar"] = avatarUrl,
            ["tip"] = p is null ? L.T("Create your profile") : L.F("{0}: open your dashboard", p.Name),
            ["accent"] = WebTheme.Css(accent),
        };

        // ---- Sidebar: Games List ----
        bool Matches(Game g) => filterText.Length == 0
            || g.Title.Contains(filterText, StringComparison.CurrentCultureIgnoreCase)
            || g.Name.Contains(filterText, StringComparison.CurrentCultureIgnoreCase);

        var shown = Library.Apply(AppState.VisibleGames.Where(g => !g.NotInstalled).Where(Matches), lf);
        var shownIds = shown.Select(g => g.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);

        List<OwnedGame> owned = [];
        if (lf.ShowNotInstalled && !lf.OptiOnly && lf.Tech.Count == 0 && OwnedLibrary.IsLoaded)
        {
            var hidden = s.HiddenGames;
            var installed = AppState.VisibleGames.Where(g => !g.NotInstalled).Select(g => g.Id).ToHashSet(StringComparer.OrdinalIgnoreCase);
            var launchers = lf.Launchers;
            owned = OwnedLibrary.NotInstalled()
                .Where(o => !installed.Contains(o.Id) && !hidden.Contains(o.Id))
                .Where(o => filterText.Length == 0 || o.Name.Contains(filterText, StringComparison.CurrentCultureIgnoreCase))
                .Where(o => launchers.Count == 0 || launchers.Contains("store:" + o.Store))
                .ToList();
        }

        var pinned = new JsonArray();
        foreach (var g in AppState.PinnedGames().Where(g => shownIds.Contains(g.Id)))
            pinned.Add((JsonNode)SidebarGame(g));

        var restGames = shown.Where(g => !AppState.IsPinned(g.Id)).ToList();
        var groups = new JsonArray();
        var flatGames = new JsonArray();
        var flatOwned = new JsonArray();
        int flatMoreOwned = 0;

        bool grouped = lf.GroupByLauncher;
        if (grouped)
        {
            var ownedBy = owned.GroupBy(o => "store:" + o.Store).ToDictionary(g => g.Key, g => g.ToList());
            var onlyOwned = ownedBy.Where(o => !restGames.Any(g => StoreLogos.GroupOf(g).Key == o.Key)).Select(o => OwnedLibrary.AsGame(o.Value[0]));
            foreach (var (key, group) in Library.Groups(restGames.Concat(onlyOwned)))
            {
                var info = StoreLogos.GroupOf(group[0]);
                var mine = ownedBy.GetValueOrDefault(key) ?? [];
                var installed = group.Where(g => !g.NotInstalled).ToList();
                bool folded = filterText.Length == 0 && Library.IsCollapsed(key);

                var gArr = new JsonArray();
                foreach (var g in installed) gArr.Add((JsonNode)SidebarGame(g));

                var oArr = new JsonArray();
                foreach (var o in mine.Take(MainWindow.OwnedListMax)) oArr.Add((JsonNode)SidebarOwned(o));

                groups.Add((JsonNode)new JsonObject
                {
                    ["key"] = key,
                    ["label"] = info.Label,
                    ["store"] = group[0].Store.ToString(),
                    ["folder"] = info.Folder is not null,
                    ["count"] = installed.Count + mine.Count,
                    ["folded"] = folded,
                    ["movable"] = true,
                    ["games"] = gArr,
                    ["owned"] = oArr,
                    ["moreOwned"] = Math.Max(0, mine.Count - MainWindow.OwnedListMax),
                });
            }
        }
        else
        {
            foreach (var g in restGames) flatGames.Add((JsonNode)SidebarGame(g));
            if (owned.Count > 0)
            {
                const string notInstalledKey = "not-installed";
                bool folded = filterText.Length == 0 && Library.IsCollapsed(notInstalledKey);
                var oArr = new JsonArray();
                foreach (var o in owned.Take(MainWindow.OwnedListMax)) oArr.Add((JsonNode)SidebarOwned(o));
                groups.Add((JsonNode)new JsonObject
                {
                    ["key"] = notInstalledKey,
                    ["label"] = L.T("Not installed"),
                    ["store"] = "",
                    ["folder"] = false,
                    ["count"] = owned.Count,
                    ["folded"] = folded,
                    ["movable"] = false,
                    ["games"] = new JsonArray(),
                    ["owned"] = oArr,
                    ["moreOwned"] = Math.Max(0, owned.Count - MainWindow.OwnedListMax),
                });
            }
        }

        string? emptyMessage = null;
        if (restGames.Count == 0 && pinned.Count == 0 && owned.Count == 0)
        {
            emptyMessage = !AppState.Games.Any() && filterText.Length == 0
                ? L.T("Scanning Steam, Epic, GOG and Xbox…")
                : filterText.Length > 0 ? L.T("No game matches the search")
                : lf.IsFiltering && AppState.VisibleGames.Any() ? L.T("No game passes the filters")
                : L.T("No games found");
        }

        return new JsonObject
        {
            ["window"] = new JsonObject
            {
                ["maximized"] = w?.IsWindowMaximized ?? false,
                ["fullscreen"] = Win32Host.Fullscreen,
                ["bigPicture"] = IsBigPicture,
                ["canGoBack"] = w?.CanGoBackWeb ?? false,
                ["canGoForward"] = w?.CanGoForwardWeb ?? false,
                ["webUi"] = s.WebUi,
                ["mayLoop"] = MediaPolicy.MayLoop,
            },
            ["system"] = ReadSystemStatus(),
            ["title"] = new JsonObject
            {
                ["route"] = route,
                ["gameId"] = route == "game" ? GameFeed.Current ?? "" : "",
                ["gameTitle"] = route == "game" && GameFeed.Current is { } gid ? AppState.FindAny(gid)?.Title ?? "" : "",
                ["updateVersion"] = release?.Version.ToString(3),
                ["bellVisible"] = s.ShowBell,
                ["unread"] = unread,
                ["inbox"] = inboxItems,
                ["inboxKinds"] = inboxKinds,
                ["inboxFilter"] = _inboxFilter,
                ["inboxUndoCount"] = _inboxUndo?.Count ?? 0,
            },
            ["sidebar"] = new JsonObject
            {
                ["open"] = w?.WebPaneOpen ?? true,
                ["width"] = s.SidebarWidth,
                ["search"] = filterText,
                ["filterActiveCount"] = Library.ActiveFilters(lf),
                ["downloadsActive"] = Downloads.ActiveCount,
                ["downloadsUpdate"] = GameUpdater.Available.Count > 0,
                ["friendsVisible"] = SteamAccount.SignedIn,
                ["friendsOnline"] = FriendsFeed.OnlineCount,
                ["profile"] = profile,
                ["grouped"] = grouped,
                ["pinned"] = pinned,
                ["groups"] = groups,
                ["flatGames"] = flatGames,
                ["flatOwned"] = flatOwned,
                ["moreOwned"] = flatMoreOwned,
                ["empty"] = emptyMessage,
            },
        };
    }

    static string IconVersion(string id)
    {
        var art = ArtOverrides.Get(id, ArtKind.Icon);
        int n = IconVersions.GetValueOrDefault(id);
        return art is null && n == 0 ? "" : ((uint)HashCode.Combine(art, n)).ToString("x");
    }

    static JsonObject ReadSystemStatus()
    {
        bool hasBattery = false, charging = false;
        int percent = 100;
        try
        {
            if (GetSystemPowerStatus(out var ps) && ps.BatteryFlag != 128 && ps.BatteryFlag != 255 && ps.BatteryLifePercent <= 100)
            {
                hasBattery = true;
                percent = ps.BatteryLifePercent;
                charging = ps.ACLineStatus == 1;
            }
        }
        catch { }

        var names = new JsonArray();
        int padCount = 0;
        string kind = "xbox";
        try
        {
            var seenNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
            if (DualSensePad.ConnectedName() is { } dsName)
            {
                seenNames.Add(dsName);
                names.Add((JsonNode)dsName);
                kind = "playstation";
                padCount++;
            }
            var pads = Gamepad.Gamepads;
            padCount = Math.Max(padCount, pads.Count);
            foreach (var p in pads)
            {
                var raw = RawGameController.FromGameController(p);
                var name = FriendlyPadName(raw?.HardwareVendorId ?? 0, raw?.HardwareProductId ?? 0, raw?.DisplayName);
                if (seenNames.Add(name)) names.Add((JsonNode)name);
                if (IsPlayStationPad(raw?.HardwareVendorId ?? 0, raw?.DisplayName ?? name))
                    kind = "playstation";
            }
            if (pads.Count == 0)
            {
                foreach (var raw in RawGameController.RawGameControllers)
                {
                    var name = FriendlyPadName(raw.HardwareVendorId, raw.HardwareProductId, raw.DisplayName);
                    if (seenNames.Add(name)) names.Add((JsonNode)name);
                    if (IsPlayStationPad(raw.HardwareVendorId, raw.DisplayName ?? name))
                        kind = "playstation";
                }
                padCount = Math.Max(padCount, names.Count);
            }
            var xSlots = XInputPad.ConnectedIndices();
            if (xSlots.Count > padCount)
            {
                for (int i = padCount; i < xSlots.Count; i++)
                    names.Add((JsonNode)$"Xbox / XInput {xSlots[i] + 1}");
                padCount = xSlots.Count;
            }
        }
        catch { }

        return new JsonObject
        {
            ["power"] = new JsonObject
            {
                ["hasBattery"] = hasBattery,
                ["percent"] = percent,
                ["charging"] = charging,
            },
            ["gamepad"] = new JsonObject
            {
                ["connected"] = padCount > 0,
                ["count"] = padCount,
                ["kind"] = kind,
                ["names"] = names,
            },
            // Tests run by the scripts (HL_MUTE_SOUNDS=1) play no sound in the page either (Big Picture's menu sounds).
            ["mutedForTests"] = Environment.GetEnvironmentVariable("HL_MUTE_SOUNDS") == "1",
        };
    }

    static bool IsPlayStationPad(ushort vid, string? name) =>
        vid == 0x054C || (name is not null && (
            name.Contains("DualSense", StringComparison.OrdinalIgnoreCase)
            || name.Contains("DualShock", StringComparison.OrdinalIgnoreCase)
            || name.Contains("PlayStation", StringComparison.OrdinalIgnoreCase)));

    static string FriendlyPadName(ushort vid, ushort pid, string? rawName)
    {
        if (vid == 0x054C) return pid switch
        {
            0x0DF2 => "DualSense Edge",
            0x0CE6 => "DualSense",
            0x09CC or 0x05C4 => "DualShock 4",
            0x0268 => "DualShock 3",
            _ => !string.IsNullOrWhiteSpace(rawName) ? rawName : "PlayStation Controller",
        };
        if (vid == 0x045E) return pid switch
        {
            0x0B00 or 0x0B05 or 0x0B22 => "Xbox Elite Series 2",
            0x0B12 or 0x0B13 or 0x0B20 => "Xbox Series X|S",
            0x02E3 => "Xbox Elite",
            0x02EA or 0x02FD or 0x02DD or 0x02E0 or 0x02D1 => "Xbox One",
            0x028E or 0x028F or 0x02A1 or 0x0719 => "Xbox 360 Controller",
            _ => "Xbox Controller",
        };
        if (vid == 0x057E) return pid == 0x2009 ? "Switch Pro Controller" : "Nintendo Controller";
        if (vid == 0x28DE) return "Steam Controller";
        if (vid == 0x2DC8) return !string.IsNullOrWhiteSpace(rawName) ? rawName : "8BitDo Controller";
        if (!string.IsNullOrWhiteSpace(rawName))
        {
            var s = rawName.Trim();
            if (s.Contains("XBOX 360", StringComparison.OrdinalIgnoreCase)) return "Xbox 360 Controller";
            if (s.Contains("XBOX ONE", StringComparison.OrdinalIgnoreCase)) return "Xbox One Controller";
            if (s.Contains("DUALSENSE EDGE", StringComparison.OrdinalIgnoreCase)) return "DualSense Edge";
            if (s.Contains("DUALSENSE", StringComparison.OrdinalIgnoreCase)) return "DualSense";
            if (s.Contains("DUALSHOCK 4", StringComparison.OrdinalIgnoreCase)) return "DualShock 4";
            return s;
        }
        return "Xbox / XInput";
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SYSTEM_POWER_STATUS
    {
        public byte ACLineStatus;
        public byte BatteryFlag;
        public byte BatteryLifePercent;
        public byte SystemStatusFlag;
        public int BatteryLifeTime;
        public int BatteryFullLifeTime;
    }

    [DllImport("kernel32.dll")]
    static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS lpSystemPowerStatus);

    static JsonObject SidebarGame(Game g)
    {
        var state = GameSessions.State(g.Id);
        return new JsonObject
        {
            ["id"] = g.Id,
            ["title"] = g.Title,
            ["store"] = g.Store.ToString(),
            ["storeLabel"] = g.StoreLabel,
            ["installDir"] = g.InstallDir,
            ["icon"] = WebFiles.Url("icon", g.Id, IconVersion(g.Id)),
            ["state"] = state == GameRunState.Running ? "running" : state == GameRunState.Starting ? "starting" : state == GameRunState.Stopping ? "stopping" : "stopped",
            ["installing"] = g.Installing,
        };
    }

    static JsonObject SidebarOwned(OwnedGame o) => new()
    {
        ["id"] = o.Id,
        ["name"] = o.Name,
        ["store"] = o.Store.ToString(),
        ["storeLabel"] = StoreLogos.Label(o.Store),
        ["icon"] = WebFiles.Url("icon", o.Id, IconVersion(o.Id)),
    };

    static JsonObject BuildMenu(string id, bool isOwned)
    {
        var cols = new JsonArray();
        foreach (var c in GameCollections.All.ToList())
        {
            cols.Add((JsonNode)new JsonObject
            {
                ["id"] = c.Id,
                ["name"] = c.Name,
                ["color"] = WebTheme.Css(LibraryRules.CollectionColor(c.Id)),
                ["checked"] = GameCollections.Contains(c.Id, id),
            });
        }

        if (isOwned)
        {
            return new JsonObject
            {
                ["id"] = id,
                ["owned"] = true,
                ["fav"] = GameCollections.IsFavorite(id),
                ["collections"] = cols,
            };
        }

        var g = AppState.FindAny(id);
        return new JsonObject
        {
            ["id"] = id,
            ["owned"] = false,
            ["running"] = GameSessions.IsActive(id),
            ["installing"] = g?.Installing ?? false,
            ["notInstalled"] = g?.NotInstalled ?? true,
            ["isCustom"] = g is { Store: GameStore.Custom } && id.StartsWith("custom:", StringComparison.Ordinal),
            ["fav"] = GameCollections.IsFavorite(id),
            ["collections"] = cols,
        };
    }

    static JsonObject BuildFilters(bool list)
    {
        var f = list ? Library.ListFilter : AppState.Settings.Library;
        var s = AppState.Settings;

        var collections = new JsonArray();
        foreach (var c in GameCollections.All.ToList())
        {
            collections.Add((JsonNode)new JsonObject
            {
                ["id"] = c.Id,
                ["name"] = c.Name,
                ["count"] = c.Games.Count,
                ["color"] = WebTheme.Css(LibraryRules.CollectionColor(c.Id)),
            });
        }

        var groups = Library.Groups(AppState.VisibleGames.Where(g => !g.NotInstalled));
        var ownedStores = f.ShowNotInstalled && OwnedLibrary.IsLoaded
            ? OwnedLibrary.NotInstalled().GroupBy(o => o.Store).Where(g => groups.All(x => x.Key != "store:" + g.Key)).ToList()
            : [];

        var launchers = new JsonArray();
        foreach (var (key, games) in groups)
        {
            var g = StoreLogos.GroupOf(games[0]);
            int owned = f.ShowNotInstalled && OwnedLibrary.IsLoaded && g.Folder is null
                ? OwnedLibrary.NotInstalled().Count(o => "store:" + o.Store == key)
                : 0;
            launchers.Add((JsonNode)new JsonObject
            {
                ["key"] = key,
                ["label"] = g.Label,
                ["store"] = games[0].Store.ToString(),
                ["folder"] = g.Folder is not null,
                ["count"] = owned > 0 ? $"{games.Count} + {owned}" : games.Count.ToString(),
                ["checked"] = f.Launchers.Count > 0 && f.Launchers.Contains(key),
            });
        }
        foreach (var o in ownedStores)
        {
            var key = "store:" + o.Key;
            launchers.Add((JsonNode)new JsonObject
            {
                ["key"] = key,
                ["label"] = StoreLogos.Label(o.Key),
                ["store"] = o.Key.ToString(),
                ["folder"] = false,
                ["count"] = $"0 + {o.Count()}",
                ["checked"] = f.Launchers.Count > 0 && f.Launchers.Contains(key),
            });
        }

        var sorts = new JsonArray();
        foreach (var (key, name, _) in LibraryRules.SortIcons)
        {
            sorts.Add((JsonNode)new JsonObject
            {
                ["key"] = key,
                ["label"] = L.T(name),
            });
        }

        var tech = new JsonArray();
        foreach (var k in f.Tech) tech.Add((JsonNode)k);

        var coverTags = new JsonArray();
        foreach (var (key, label) in AppSettings.CoverTagKinds)
        {
            bool on = key == "tech" ? s.ShowCoverTags : key == "deck" ? s.ShowDeckCoverBadge : !s.HiddenCoverTags.Contains(key);
            coverTags.Add((JsonNode)new JsonObject { ["key"] = key, ["label"] = L.T(label), ["on"] = on });
        }

        return new JsonObject
        {
            ["list"] = list,
            ["collection"] = f.Collection,
            ["favCount"] = GameCollections.Count(GameCollections.Favorites),
            ["collections"] = collections,
            ["launchers"] = launchers,
            ["sorts"] = sorts,
            ["sort"] = f.Sort,
            ["descending"] = f.Descending,
            ["showNotInstalled"] = f.ShowNotInstalled,
            ["optiOnly"] = f.OptiOnly,
            ["tech"] = tech,
            ["groupByLauncher"] = f.GroupByLauncher,
            ["showCoverOverlays"] = s.ShowCoverOverlays,
            ["coverTags"] = coverTags,
        };
    }

    static void ApplyFilter(JsonObject a)
    {
        bool list = WebBridge.Bool(a, "list");
        var op = WebBridge.Str(a, "op");
        var val = a["value"] is JsonValue jv && jv.TryGetValue<string>(out var sv) ? sv : "";
        bool flag = WebBridge.Bool(a, "on");
        var f = list ? Library.ListFilter : AppState.Settings.Library;

        switch (op)
        {
            case "collection":
                f.Collection = string.IsNullOrEmpty(val) ? null : val;
                break;
            case "newCollection":
                _ = NewCollectionForFilterAsync(f, list);
                return;
            case "renameCollection":
                if (!string.IsNullOrEmpty(val) && App.Window is { } rw) _ = rw.RenameCollectionAsync(val);
                return;
            case "deleteCollection":
                if (!string.IsNullOrEmpty(val) && App.Window is { } dw) _ = dw.DeleteCollectionAsync(val);
                return;
            case "clearLaunchers":
                f.Launchers.Clear();
                break;
            case "launcher":
                if (f.Launchers.Count == 0) f.Launchers.Add(val);
                else if (!f.Launchers.Remove(val)) f.Launchers.Add(val);
                var allKeys = Library.Groups(AppState.VisibleGames.Where(g => !g.NotInstalled))
                    .Select(g => g.Key)
                    .ToHashSet(StringComparer.OrdinalIgnoreCase);
                if (f.ShowNotInstalled && OwnedLibrary.IsLoaded)
                    foreach (var o in OwnedLibrary.NotInstalled())
                        allKeys.Add("store:" + o.Store);
                if (allKeys.Count > 0 && allKeys.All(f.Launchers.Contains)) f.Launchers.Clear();
                break;
            case "sort":
                f.Sort = val;
                break;
            case "descending":
                f.Descending = !f.Descending;
                break;
            case "showNotInstalled":
                f.ShowNotInstalled = flag;
                break;
            case "optiOnly":
                f.OptiOnly = flag;
                break;
            case "tech":
                if (!f.Tech.Remove(val)) f.Tech.Add(val);
                break;
            case "groupByLauncher":
                f.GroupByLauncher = flag;
                break;
            case "showCoverOverlays":
                AppState.Settings.ShowCoverOverlays = flag;
                break;
            case "coverTag":
                AppState.Settings.SetCoverTag(val, flag);
                break;
            case "reset":
                if (list) AppState.Settings.ListFilter = new LibraryFilter { GroupByLauncher = f.GroupByLauncher, DefaultsVersion = f.DefaultsVersion };
                else AppState.Settings.Library = new LibraryFilter { TileSize = f.TileSize, GroupByLauncher = f.GroupByLauncher, DefaultsVersion = f.DefaultsVersion };
                break;
        }

        SettingsStore.Save();
        if (list) App.Window?.RefreshList();
        else App.Window?.RefreshLibrary();
        Changed();
    }

    static async Task NewCollectionForFilterAsync(LibraryFilter f, bool list)
    {
        if (App.Window is not { } w || await w.NewCollectionAsync() is not { } id) return;
        f.Collection = id;
        SettingsStore.Save();
        if (list) w.RefreshList();
        else w.RefreshLibrary();
        Changed();
    }
}
