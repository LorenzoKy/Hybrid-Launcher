using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Core.Net;
using HybridLauncher.Core.Opti;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The game page's OptiScaler tab on the web (GamePage's OptiCard without XAML): what is in the folder, the four sources of a
/// build (Stable, Nightly, a fork, a custom build) and their versions, the setup answers, Install / Standard .bat install /
/// Update / Uninstall with the job's progress and log, the update of the installed source, its notifications, and the file
/// name swap. One game at a time (the page shown): "opti" is pushed while the tab is open, "opti.do" runs what was clicked.
/// The install itself is OptiInstaller's, as on the XAML page; the questions in the middle are web windows (WebDialogs).
/// </summary>
internal static partial class OptiFeed
{
    static string? _gameId;
    static bool _open;
    static CancellationTokenSource _cts = new();
    static OptiChannel _channel = OptiChannel.Stable;
    static int _version; // stable / nightly / fork: 0 = Latest, n = the release n-1; custom: the build's index
    static string? _selectCustom;
    static List<OptiRelease> _stable = [], _nightly = [], _fork = [];
    static List<CustomBuild> _custom = [];
    static string? _forkLoaded;
    static bool _forkFailed, _releasesFailed, _releasesLoaded, _importing;
    static OptiRelease? _update;
    static bool? _patcher;
    static (string GameId, bool Value)? _smartSpoofing;
    static string _files = "";
    static string _lastLog = "";
    static bool _lastFailed;

    public static void Register()
    {
        WebBridge.On("opti.open", a => { Open(WebBridge.Str(a, "id")); return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("opti.close", _ => { _open = false; return Task.FromResult<JsonNode?>(null); });
        WebBridge.On("opti.do", a => DoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg"), WebBridge.Str(a, "id")));
        WebBridge.On("opti.extras", a => ExtrasAsync(WebBridge.Str(a, "id")));
        WebBridge.On("opti.customDlls", _ => Task.FromResult(CustomDllsJson()));
        WebBridge.On("opti.ini", a => IniAsync(WebBridge.Str(a, "view"), WebBridge.Str(a, "q"), WebBridge.Str(a, "id")));
        WebBridge.On("opti.iniFind", a => Task.FromResult(IniFind(WebBridge.Str(a, "q"), WebBridge.Str(a, "id"))));
        WebBridge.On("opti.saved", a => SavedAsync(WebBridge.Bool(a, "refresh")));
        WebBridge.On("opti.savedDo", async a => { await SettingsFeed.SavedVersionDoAsync(WebBridge.Str(a, "action"), WebBridge.Str(a, "arg")); Changed(); return await SavedAsync(true); });
        WebBridge.On("opti.wiki", _ => WikiAsync());
        WebBridge.On("opti.notes", a => NotesAsync(WebBridge.Str(a, "channel"), WebBridge.Str(a, "repo")));
        WebBridge.On("opti.notesPreview", _ => NotesPreviewAsync());
        GameJobs.Changed += id => { if (Is(id)) JobChanged(); };
        GameJobs.Progress += job => { if (Is(job.GameId) && job.Kind == "opti") Changed(); };
        OptiReleases.Updated += (channel, repo, list) => WebFeeds.Later("opti.releases", () =>
        {
            switch (channel)
            {
                case OptiChannel.Stable: _stable = list; break;
                case OptiChannel.Nightly: _nightly = list; break;
                case OptiChannel.Fork when repo is not null && repo.Equals(AppState.Settings.SelectedFork, StringComparison.OrdinalIgnoreCase):
                    _fork = list; _forkLoaded = repo; _forkFailed = false; break;
            }
            _ = RefreshUpdateAsync();
            Changed();
        });
    }

    static bool Is(string? id) => _gameId is not null && id is not null && id.Equals(_gameId, StringComparison.OrdinalIgnoreCase);
    static Game? G => _gameId is null ? null : AppState.Find(_gameId);
    static GameSettings S => AppState.Settings.For(_gameId!);
    static string? Target => G is { } g ? GameScanner.TargetDir(g, S) : null;

    public static void Changed() => WebFeeds.Later("opti", Push);

    internal static async Task UninstallForGameAsync(string id)
    {
        if (!Is(id)) Open(id);
        await UninstallAsync();
        Changed();
    }

    internal static async Task<bool> AutoInstallAsync(string id, OptiRelease release, string dllName, bool spoofing)
    {
        if (!Is(id)) Open(id);
        var settings = S;
        settings.Setup.DllName = dllName;
        settings.Setup.Spoofing = spoofing;
        settings.Setup.OptiPatcher = true;
        SettingsStore.Save();
        await InstallAsync(release, manual: false);
        Changed();
        return settings.Install is { } m && File.Exists(Path.Combine(m.TargetDir, m.DllName));
    }

    internal static async Task<bool> AutoRenameAsync(string id, string dllName)
    {
        if (!Is(id)) Open(id);
        await SwapDllAsync(dllName);
        Changed();
        return S.Install?.DllName.Equals(dllName, StringComparison.OrdinalIgnoreCase) == true;
    }

    internal static async Task ReinstallForGameAsync(string id)
    {
        if (!Is(id)) Open(id);
        await StartInstallAsync(manual: false);
        Changed();
    }

    internal static void ShowChannelForGame(string id, OptiChannel channel, string? forkRepo)
    {
        if (!Is(id)) Open(id);
        _channel = channel;
        _version = 0;
        if (channel == OptiChannel.Fork && forkRepo is not null)
        {
            AppState.Settings.SelectedFork = forkRepo;
            SettingsStore.Save();
            _fork = [];
            _forkLoaded = null;
            _ = LoadForkAsync(false, _cts.Token);
        }
        GameFeed.ShowTab("opti/install");
        Changed();
    }

    static void Push()
    {
        if (!_open || _gameId is null || G is null) return;
        try { WebFeeds.Send("opti", Build()); }
        catch (Exception ex) { Log.Error("OptiScaler tab feed", ex); }
    }

    /// <summary>The tab opened (or another game's): its sources load, and the page gets what there is at once.</summary>
    static void Open(string id)
    {
        if (string.IsNullOrEmpty(id) || AppState.Find(id) is null) return;
        _open = true;
        if (!Is(id))
        {
            var oldCts = _cts;
            _cts = new();
            try { oldCts.Cancel(); oldCts.Dispose(); } catch { }
            _gameId = id;
            _patcher = null;
            _files = "";
            _update = null;
            _lastLog = "";
            _lastFailed = false;
            _selectCustom = null;
            var m = S.Install;
            _channel = m?.Channel ?? OptiChannel.Stable;
            if (m is { Channel: OptiChannel.Fork, Source: { } repo }) AppState.Settings.SelectedFork = repo;
            if (_channel == OptiChannel.Fork && AppState.Settings.SelectedFork is null) AppState.Settings.SelectedFork = OptiForks.All(AppState.Settings).FirstOrDefault()?.Repo;
            _version = 0;
            var ct = _cts.Token;
            _ = LoadReleasesAsync(false, ct);
            _ = LoadCustomAsync(null, ct);
            _ = PatcherAsync(ct);
            _ = FootprintAsync(ct);
            _ = RefreshUpdateAsync();
        }
        WebFeeds.Send("opti", Build(), force: true);
    }

    // ---------- sources ----------

    static async Task LoadReleasesAsync(bool force, CancellationToken ct)
    {
        _releasesFailed = false;
        await Task.WhenAll(Fetch(OptiChannel.Stable), Fetch(OptiChannel.Nightly), LoadForkAsync(force, ct));
        if (ct.IsCancellationRequested) return;
        _releasesLoaded = true;
        _ = RefreshUpdateAsync();
        Changed();

        async Task Fetch(OptiChannel channel)
        {
            try
            {
                var list = await OptiReleases.GetAsync(channel, force, ct);
                if (ct.IsCancellationRequested) return;
                if (channel == OptiChannel.Stable) _stable = list; else _nightly = list;
                // Shown as soon as this channel's list is in, as the XAML tab does: the forks' list can take seconds longer.
                Changed();
            }
            catch (OperationCanceledException) { }
            catch (Exception ex) { _releasesFailed = true; Log.Warn($"Releases {channel}: {ex.Message}"); }
        }
    }

    static async Task LoadForkAsync(bool force, CancellationToken ct)
    {
        var repo = AppState.Settings.SelectedFork;
        if (repo is null) { _fork = []; _forkLoaded = null; _forkFailed = false; return; }
        if (!force && _forkLoaded == repo && !_forkFailed) return;
        try
        {
            var list = await OptiReleases.GetForkAsync(repo, force, ct);
            if (ct.IsCancellationRequested || AppState.Settings.SelectedFork != repo) return;
            _fork = list; _forkLoaded = repo; _forkFailed = false;
        }
        catch (OperationCanceledException) { }
        catch (Exception ex)
        {
            if (AppState.Settings.SelectedFork != repo) return;
            _fork = []; _forkLoaded = repo; _forkFailed = true;
            Log.Warn($"Releases of fork {repo}: {ex.Message}");
        }
        Changed();
    }

    static async Task LoadCustomAsync(string? select, CancellationToken ct)
    {
        try
        {
            var list = await Task.Run(() => CustomBuilds.ScanAsync(AppState.Settings, ct), ct);
            if (ct.IsCancellationRequested) return;
            _custom = list;
            _selectCustom = select;
            if (_channel == OptiChannel.Custom) _version = CustomIndex();
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"Custom builds: {ex.Message}"); }
        Changed();
    }

    static int CustomIndex()
    {
        var installed = S.Install is { Channel: OptiChannel.Custom } m ? m.AssetName : null;
        int i = _custom.FindIndex(b => b.Name.Equals(_selectCustom ?? installed, StringComparison.OrdinalIgnoreCase));
        return i >= 0 ? i : 0;
    }

    static List<OptiRelease> RemoteReleases => _channel switch
    {
        OptiChannel.Nightly => _nightly,
        OptiChannel.Fork => _forkLoaded is { } loaded && loaded.Equals(AppState.Settings.SelectedFork, StringComparison.OrdinalIgnoreCase) ? _fork : [],
        _ => _stable,
    };

    static bool IsOfflineFallback => _channel != OptiChannel.Custom
        && RemoteReleases.Count == 0
        && (_channel == OptiChannel.Fork ? _forkFailed : _releasesFailed);

    static List<OptiRelease> Releases => IsOfflineFallback
        ? SavedVersions.ListCachedReleases(_channel, AppState.Settings.SelectedFork)
        : RemoteReleases;

    static CustomBuild? SelectedCustom => _channel == OptiChannel.Custom && _version >= 0 && _version < _custom.Count ? _custom[_version] : null;

    static OptiRelease? SelectedRelease => _channel == OptiChannel.Custom
        ? SelectedCustom?.ToRelease()
        : Releases.Count == 0 ? null : _version <= 0 ? Releases[0] : Releases[Math.Min(_version - 1, Releases.Count - 1)];

    static string ShownSource => OptiUpdates.Key(_channel, AppState.Settings.SelectedFork);

    static async Task RefreshUpdateAsync()
    {
        if (_gameId is null) return;
        var m = S.Install;
        OptiRelease? newer = null;
        if (m is not null && OptiUpdates.Key(m) is { Length: > 0 } key)
        {
            try { newer = OptiUpdates.NewerThan(m, await OptiUpdates.ReleasesAsync(key, false, _cts.Token)); }
            catch (OperationCanceledException) { return; }
            catch (Exception ex) { Log.Warn($"Update check for {key}: {ex.Message}"); }
        }
        if (_gameId is null || S.Install != m) return;
        _update = newer;
        Changed();
    }

    static async Task PatcherAsync(CancellationToken ct)
    {
        if (Target is not { } target) return;
        try
        {
            var supported = await OptiPatcherSupport.IsSupportedAsync(target, ct);
            if (ct.IsCancellationRequested) return;
            _patcher = supported;
            var o = S.Setup;
            if (supported is { } s && !o.SpoofingSet && o.OptiPatcher && _gameId is { } id) _smartSpoofing = (id, !s);
            Changed();
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"OptiPatcher list: {ex.Message}"); }
    }

    static async Task FootprintAsync(CancellationToken ct)
    {
        if (Target is not { } target) return;
        var manifest = S.Install;
        try
        {
            var fp = await Task.Run(() => OptiFootprint.Measure(target, manifest, manifest is null ? OptiDetector.Detect(target) : null), ct);
            if (ct.IsCancellationRequested) return;
            _files = fp.FileCount == 0 ? "" : DiskUsage.Format(fp.TotalBytes) + " " + L.N(fp.FileCount, "in {0} file", "in {0} files")
                + (fp.LogBytes > 0 ? "  ·  " + L.F("logs {0}", DiskUsage.Format(fp.LogBytes)) : "");
            Changed();
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { Log.Warn($"OptiScaler footprint: {ex.Message}"); }
    }

    static bool EffectiveSpoofing => !S.Setup.SpoofingSet && _smartSpoofing is { } smart && smart.GameId == _gameId ? smart.Value : S.Setup.Spoofing;

    static void JobChanged()
    {
        if (GameJobs.For(_gameId) is null)
        {
            // The job ended: the page shows what is installed now, its channel picked again.
            if (S.Install is { } m && m.Channel != _channel)
            {
                if (m.Channel == OptiChannel.Fork && m.Source is { } repo) AppState.Settings.SelectedFork = repo;
                _channel = m.Channel;
                _version = m.Channel == OptiChannel.Custom ? CustomIndex() : 0;
            }
            _ = FootprintAsync(_cts.Token);
            _ = RefreshUpdateAsync();
        }
        Changed();
    }

    // ---------- what the page shows ----------

    static JsonObject Build()
    {
        var g = G!;
        var s = S;
        var target = Target;
        var m = s.Install;
        var detected = target is null ? null : OptiDetector.Detect(target);
        bool installed = m is not null && detected is not null;
        bool replaced = installed && OptiDetector.ReplacedSince(m!);
        var job = GameJobs.For(g.Id);
        bool busy = job is not null || _importing;

        string state, pill, headline, detail;
        string? build = null;
        if (installed)
        {
            state = "installed";
            pill = L.T("Installed");
            bool officialNightly = !replaced && m!.Channel == OptiChannel.Nightly && !string.IsNullOrWhiteSpace(m.Tag);
            headline = "OptiScaler " + (!replaced && OptiText.TagNumber(m!) is { } number ? number
                : officialNightly ? OptiText.NumberOnly(detected!.Version) : OptiText.ShortVersion(detected!.Version));
            build = replaced ? L.T("Replaced outside Hybrid Launcher") : OptiText.BuildName(m!);
            detail = replaced ? L.F("The DLL in the folder is not the {0} Hybrid Launcher installed: the version above is the one there now. Uninstall still puts the game's own files back.", m!.DisplayVersion) : "";
        }
        else if (m is not null)
        {
            state = "missing";
            pill = L.T("Missing");
            headline = L.T("OptiScaler's DLL is missing");
            detail = L.F("Hybrid Launcher installed {0}, but its DLL is gone from the folder. Uninstall to clean up, or install again.", m.DisplayVersion);
        }
        else if (detected is not null)
        {
            state = "found";
            pill = L.T("Found");
            headline = L.F("OptiScaler {0} found (not installed by Hybrid Launcher)", OptiText.ShortVersion(detected.Version));
            detail = L.F("{0}. Installing here replaces it; the old files are backed up.", detected.FileName);
        }
        else
        {
            state = "none";
            pill = L.T("Not installed");
            headline = L.T("OptiScaler is not installed");
            detail = target is null ? L.T("Pick the game exe first (the gear beside Play → Change game exe).") : L.F("Pick a version and press Install. It goes in {0}", target);
        }
        var tag = installed && !replaced ? OptiText.ReleaseTag(m!, detected!.Version) : null;
        var built = detected is not null ? OptiText.BuiltOn(detected.Version) : null;
        bool showBuilt = installed && built is not null && (!CustomBuilds.IsDev(detected!.Version) || m!.Channel == OptiChannel.Nightly && !replaced);

        // Versions of the chosen source.
        var versions = new JsonArray();
        string placeholder;
        if (_channel == OptiChannel.Custom)
        {
            foreach (var b in _custom) versions.Add((JsonNode)b.Display);
            placeholder = _importing ? L.T("Importing…") : L.T("No builds yet: use Import");
        }
        else
        {
            var list = Releases;
            bool failed = _channel == OptiChannel.Fork ? _forkFailed : _releasesFailed;
            placeholder = failed && list.Count == 0 && Http.GitHubLimitedUntil is { } until
                ? L.F("GitHub limit reached: versions after {0:HH:mm}", until.ToLocalTime())
                : failed ? L.T("Offline: can't list versions")
                : _releasesLoaded && (_channel != OptiChannel.Fork || _forkLoaded is not null) ? L.T("No releases found") : L.T("Loading versions…");
            if (list.Count > 0)
            {
                versions.Add((JsonNode)L.F("Latest  ({0})", list[0].Tag));
                foreach (var r in list) versions.Add((JsonNode)r.Display);
            }
        }

        var forks = new JsonArray();
        var userForks = AppState.Settings.OptiForks.Select(f => f.Repo).ToHashSet(StringComparer.OrdinalIgnoreCase);
        foreach (var f in OptiForks.All(AppState.Settings))
            forks.Add((JsonNode)new JsonObject
            {
                ["repo"] = f.Repo,
                ["name"] = f.Name.Length > 0 ? f.Name : f.Repo,
                ["user"] = userForks.Contains(f.Repo) && !OptiForks.Known.Any(k => k.Repo.Equals(f.Repo, StringComparison.OrdinalIgnoreCase)),
            });

        var cb = SelectedCustom;
        bool offlineSaved = IsOfflineFallback;
        string hint = offlineSaved
            ? L.T("Offline: only locally saved versions can be installed right now.")
            : _channel switch
            {
                OptiChannel.Fork => "",
                OptiChannel.Stable => "",
                OptiChannel.Nightly => "",
                _ when cb is not null => $"OptiScaler {cb.PrettyVersion}" + (cb.IsComplete ? "" : ". " + L.F("No {0} in this build: taken from the latest nightly at install.", string.Join(L.T(" or "), cb.Missing))),
                _ => L.T("Builds you imported, e.g. test builds shared on the OptiScaler Discord. Import a folder or a .zip / .7z / .rar."),
            };

        var key = ShownSource;
        var o = s.Setup;
        bool nvidia = o.Nvidia ?? File.Exists(Path.Combine(Environment.SystemDirectory, "nvapi64.dll"));
        var (label, installHint) = InstallLabel();

        var swap = new JsonArray();
        if (m is not null)
            foreach (var name in OptiDllSwap.Names)
            {
                var why = OptiDllSwap.WhyNot(m, name);
                bool current = name.Equals(m.DllName, StringComparison.OrdinalIgnoreCase);
                var h = OptiDllSwap.Hint(name);
                swap.Add((JsonNode)new JsonObject { ["name"] = name, ["text"] = why is not null && !current ? why : h, ["current"] = current, ["enabled"] = why is null });
            }

        string log = job is { Kind: "opti" } ? Tail(job.Text.ToString()) : _lastLog;
        if (job is { Kind: "opti" }) { _lastLog = log; _lastFailed = job.Failed; }

        return new JsonObject
        {
            ["id"] = g.Id,
            ["state"] = state,
            ["pill"] = pill,
            ["headline"] = headline,
            ["headlineTip"] = detected is not null ? $"{detected.FileName}  ·  {CustomBuilds.Readable(detected.Version)}" : null,
            ["build"] = build,
            ["detail"] = detail,
            ["tag"] = tag,
            ["dll"] = installed ? m!.DllName : null,
            ["built"] = showBuilt ? L.F("Built {0}", built!.Value.ToString("d MMM yyyy")) : null,
            ["date"] = installed ? m!.InstalledAt.ToString("d MMM yyyy, HH:mm") : null,
            ["nr"] = installed && m!.Files.ContainsKey(DlssNr.FileName),
            ["files"] = _files,
            ["update"] = _update is { } up && m is not null
                ? L.F("{0} is out ({1:yyyy-MM-dd}). Click to install it in place of {2}: your settings are applied again.", up.Tag, up.Published.ToLocalTime(), m.DisplayVersion) : null,
            ["swap"] = swap,
            ["channel"] = _channel.ToString(),
            ["installedChannel"] = installed ? m!.Channel.ToString() : null,
            ["versions"] = versions,
            ["version"] = _channel == OptiChannel.Custom ? (_custom.Count == 0 ? -1 : _version) : (Releases.Count == 0 ? -1 : _version),
            ["placeholder"] = placeholder,
            ["forks"] = forks,
            ["fork"] = AppState.Settings.SelectedFork,
            ["hint"] = hint,
            ["offlineSaved"] = offlineSaved,
            ["customTip"] = cb is not null ? $"{cb.Name}\n{cb.Version}\n{cb.PayloadRoot}" : null,
            ["notify"] = key.Length == 0 ? null : new JsonObject
            {
                ["on"] = OptiUpdates.IsFollowed(AppState.Settings, key),
                ["text"] = L.F("A Windows notification when a new {0} version comes out. Only this one: the other channels and forks are turned on apart.", OptiUpdates.Name(key, AppState.Settings)),
            },
            ["setup"] = new JsonObject
            {
                ["dll"] = OptiSetupOptions.DllNames.FirstOrDefault(n => n.Equals(o.DllName, StringComparison.OrdinalIgnoreCase)) ?? "dxgi.dll",
                ["dlls"] = new JsonArray(OptiSetupOptions.DllNames.Select(n => (JsonNode)n).ToArray()),
                ["gpu"] = o.Nvidia switch { null => 0, false => 1, true => 2 },
                ["gpuHint"] = L.F("The setup asks which GPU you use. Detected: {0}.", File.Exists(Path.Combine(Environment.SystemDirectory, "nvapi64.dll")) ? "Nvidia" : "AMD / Intel"),
                ["nvidia"] = nvidia,
                ["spoofing"] = EffectiveSpoofing,
                ["patcher"] = o.OptiPatcher,
                ["patcherSupported"] = _patcher,
                ["patcherHint"] = _patcher switch
                {
                    true => L.T("✔ This game is supported: OptiPatcher unlocks DLSS / DLSS-FG inputs without spoofing. Asked only on AMD / Intel."),
                    false => L.T("This game is not in OptiPatcher's list, so the setup will skip it. Asked only on AMD / Intel."),
                    _ => L.T("Unlocks DLSS / DLSS-FG inputs without spoofing in supported games (could not check the list now)."),
                },
                ["oldFiles"] = o.DeleteOldFiles,
                ["summary"] = new JsonArray(Summary(o, nvidia).Select(p => (JsonNode)p).ToArray()),
                ["starTip"] = !nvidia && o.OptiPatcher && _patcher == true && !EffectiveSpoofing ? L.T("Spoofing is off because OptiPatcher supports this game: it opens the upscaler options without spoofing.") : null,
            },
            ["step"] = m is null ? L.T("Install") : L.T("Update, reinstall or remove"),
            ["installLabel"] = label,
            ["installHint"] = installHint,
            ["canInstall"] = !busy && SelectedRelease is not null,
            ["canUninstall"] = m is not null,
            ["ini"] = IniFileFor(g, s) is not null,
            ["busy"] = busy,
            ["job"] = job is null ? null : new JsonObject
            {
                ["mine"] = job.Kind == "opti",
                ["what"] = job.What,
                ["stage"] = job.Stage,
                ["fraction"] = job.Fraction,
            },
            ["log"] = log,
            ["logFailed"] = _lastFailed,
            ["releasesUrl"] = _channel == OptiChannel.Fork && AppState.Settings.SelectedFork is { } fk ? OptiReleases.ForkPage(fk)
                : OptiReleases.ReleasesPage(_channel == OptiChannel.Nightly ? OptiChannel.Nightly : OptiChannel.Stable),
            ["customDir"] = CustomBuilds.Dir(AppState.Settings),
        };
    }

    static string Tail(string text) => text.Length > 24000 ? text[^24000..] : text;

    /// <summary>The setup summary's parts; a part starting with "★" is OptiPatcher supporting the game (drawn in gold).</summary>
    static IEnumerable<string> Summary(OptiSetupOptions o, bool nvidia)
    {
        yield return o.DllName;
        yield return nvidia ? "Nvidia" : "AMD / Intel";
        if (nvidia) yield break;
        yield return EffectiveSpoofing ? L.T("spoofing on") : L.T("spoofing off");
        if (o.OptiPatcher && _patcher == true) yield return "★ " + L.T("OptiPatcher supports this game");
        else yield return o.OptiPatcher ? L.T("OptiPatcher if supported") : L.T("no OptiPatcher");
    }

    /// <summary>What the install button does with the chosen version (GamePage.InstallLabel).</summary>
    static (string Label, string Hint) InstallLabel()
    {
        var m = S.Install;
        var r = SelectedRelease;
        if (r is null) return (m is null ? L.T("Install OptiScaler") : L.T("Install"), "");
        string version = r.Channel switch
        {
            OptiChannel.Custom => L.F("the custom build \"{0}\"", r.AssetName),
            OptiChannel.Nightly => L.F("nightly {0}", r.Tag),
            OptiChannel.Fork => $"{r.Repo} {r.Tag}",
            _ => $"OptiScaler {r.Tag}",
        };
        if (m is null)
            return (L.T("Install OptiScaler"), L.F("Installs {0}. Install runs OptiScaler's own setup script silently with your setup options; Standard .bat install opens it so you answer it yourself. Every file it replaces is backed up, and uninstall puts the folder back as it was.", version));
        bool same = m.Channel == r.Channel && (r.Channel == OptiChannel.Custom
            ? m.AssetName.Equals(r.AssetName, StringComparison.OrdinalIgnoreCase)
            : m.Tag.Equals(r.Tag, StringComparison.OrdinalIgnoreCase) && (r.Channel != OptiChannel.Fork || string.Equals(m.Source, r.Repo, StringComparison.OrdinalIgnoreCase)));
        if (same) return (L.T("Reinstall"), L.F("{0} is installed. Reinstalling keeps your settings.", m.DisplayVersion));
        if (m.Channel == r.Channel && (r.Channel != OptiChannel.Fork || string.Equals(m.Source, r.Repo, StringComparison.OrdinalIgnoreCase)))
            return (L.T("Update"), L.F("Replaces {0} with {1}. Your settings are applied again.", m.DisplayVersion, version));
        var name = r.Channel switch { OptiChannel.Nightly => "Nightly", OptiChannel.Custom => L.T("custom build"), OptiChannel.Fork => L.T("a fork"), _ => "Stable" };
        return (L.F("Switch to {0}", name), L.F("Replaces {0} with {1}. Your settings are applied again.", m.DisplayVersion, version));
    }

    // ---------- what was clicked ----------

    static async Task<JsonNode?> DoAsync(string action, string arg, string gameIdArg = "")
    {
        var effId = !string.IsNullOrEmpty(gameIdArg) ? gameIdArg : _gameId;
        if (effId is null || AppState.Find(effId) is null) return null;
        var ct = _cts.Token;
        try
        {
            if (await ExtrasDoAsync(action, arg, effId) || await CustomDllsDoAsync(action, arg) || await IniDoAsync(action, arg, effId)) return null;
            if (_gameId is null || G is null) return null;
            switch (action)
            {
                case "channel":
                    if (!Enum.TryParse<OptiChannel>(arg, out var channel) || GameJobs.Busy(_gameId)) break;
                    _channel = channel;
                    _version = channel == OptiChannel.Custom ? CustomIndex() : 0;
                    if (channel == OptiChannel.Fork)
                    {
                        AppState.Settings.SelectedFork ??= OptiForks.All(AppState.Settings).FirstOrDefault()?.Repo;
                        if (_forkLoaded != AppState.Settings.SelectedFork || _forkFailed) _ = LoadForkAsync(false, ct);
                    }
                    break;
                case "version":
                    if (int.TryParse(arg, out var v)) _version = v;
                    if (_channel == OptiChannel.Custom) _selectCustom = SelectedCustom?.Name;
                    break;
                case "fork":
                    AppState.Settings.SelectedFork = arg;
                    SettingsStore.Save();
                    _fork = [];
                    _forkLoaded = null;
                    _version = 0;
                    Changed();
                    await LoadForkAsync(false, ct);
                    break;
                case "addFork": await AddForkAsync(ct); break;
                case "removeFork":
                    AppState.Settings.OptiForks.RemoveAll(f => f.Repo.Equals(arg, StringComparison.OrdinalIgnoreCase));
                    AppState.Settings.SelectedFork = OptiForks.All(AppState.Settings).FirstOrDefault()?.Repo;
                    SettingsStore.Save();
                    _forkLoaded = null;
                    _version = 0;
                    await LoadForkAsync(false, ct);
                    break;
                case "releases":
                    GameLauncher.OpenUri(_channel == OptiChannel.Fork && AppState.Settings.SelectedFork is { } fork
                        ? OptiReleases.ForkPage(fork) : OptiReleases.ReleasesPage(_channel == OptiChannel.Nightly ? OptiChannel.Nightly : OptiChannel.Stable));
                    break;
                case "importFolder":
                case "importArchive":
                    {
                        if (App.Window is null || GameJobs.Busy(_gameId)) break;
                        var source = action == "importFolder" ? await Pickers.PickFolderAsync(App.Window) : await Pickers.PickFileAsync(App.Window, ".zip", ".7z", ".rar");
                        if (source is null) break;
                        _importing = true;
                        Changed();
                        try
                        {
                            if (await OptiSourceImport.ImportAsync(source) is { } b)
                            {
                                _channel = OptiChannel.Custom;
                                await LoadCustomAsync(b.Name, ct);
                                _version = CustomIndex();
                            }
                        }
                        finally { _importing = false; }
                    }
                    break;
                case "customFolder": GameLauncher.OpenFolder(Directory.CreateDirectory(CustomBuilds.Dir(AppState.Settings)).FullName); break;
                case "customRefresh": await LoadCustomAsync(SelectedCustom?.Name, ct); break;
                case "removeBuild":
                    if (SelectedCustom is { } rb && await WebDialogs.ConfirmAsync(L.F("Delete \"{0}\"?", rb.Name),
                            L.F("Deletes this build from the custom builds folder:\n{0}\n\nGames where it is installed keep working and can still be uninstalled.", rb.Folder), L.T("Delete"), danger: true))
                    {
                        try { await Task.Run(() => CustomBuilds.Remove(rb)); }
                        catch (Exception ex) { App.Window?.ShowError(L.T("Could not delete the build"), ex.Message, ex); }
                        await LoadCustomAsync(null, ct);
                    }
                    break;
                case "notify":
                    if (ShownSource is { Length: > 0 } key)
                    {
                        await OptiUpdates.SetFollowedAsync(AppState.Settings, key, arg == "on", ct);
                        SettingsStore.Save();
                        App.Window?.OptiFollowChanged();
                    }
                    break;
                case "setup": Setup(arg); break;
                case "swap": await SwapDllAsync(arg); break;
                case "install": await StartInstallAsync(manual: false); break;
                case "installSaved":
                {
                    var saved = await Task.Run(() => SavedVersions.ListAsync(AppState.Settings, ct), ct);
                    var hit = saved.FirstOrDefault(v => v.Folder.Equals(arg, StringComparison.OrdinalIgnoreCase));
                    if (hit is not null && SavedVersions.ToLocalRelease(hit) is { } localRel)
                        await InstallAsync(localRel, manual: false);
                    break;
                }
                case "bat": await StartInstallAsync(manual: true); break;
                case "update": await UpdateAsync(ct); break;
                case "uninstall": await UninstallAsync(); break;
                case "cancel": GameJobs.For(_gameId)?.Cts.Cancel(); break;
                case "openIni": if (IniFile is { } iniPath) GameLauncher.OpenWith(iniPath); break;
                case "openFolder": if (Target is { } tf) GameLauncher.OpenFolder(tf); break;
                case "retry": await LoadReleasesAsync(true, ct); break;
                case "discord":
                    const string room = "channels/995299945492008990/1371201835477499975";
                    GameLauncher.OpenUri(GameLauncher.HasProtocol("discord") ? $"discord://-/{room}" : $"https://discord.com/{room}");
                    break;
                case "github": GameLauncher.OpenUri("https://github.com/optiscaler/OptiScaler"); break;
            }
        }
        catch (OperationCanceledException) { }
        catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
        Changed();
        return null;
    }

    /// <summary>One setup answer changed ("dll=winmm.dll", "gpu=1", "spoofing=1"...), as GamePage.SetupChanged.</summary>
    static void Setup(string arg)
    {
        var parts = arg.Split('=', 2);
        if (parts.Length != 2) return;
        var o = S.Setup;
        string v = parts[1];
        switch (parts[0])
        {
            case "dll":
                var before = o.DllName;
                o.DllName = OptiSetupOptions.DllNames.FirstOrDefault(n => n.Equals(v, StringComparison.OrdinalIgnoreCase)) ?? "dxgi.dll";
                if (!o.DllName.Equals(before, StringComparison.OrdinalIgnoreCase) && S.Install is { } installed
                    && !o.DllName.Equals(installed.DllName, StringComparison.OrdinalIgnoreCase) && OptiDetector.Detect(installed.TargetDir) is not null)
                {
                    if (OptiDllSwap.Names.Contains(o.DllName, StringComparer.OrdinalIgnoreCase)) _ = SwapDllAsync(o.DllName);
                    else App.Window?.ShowInfo(L.F("{0} needs an ASI loader in the game: it is used at the next install.", o.DllName));
                }
                break;
            case "gpu": o.Nvidia = v switch { "1" => false, "2" => true, _ => null }; break;
            case "spoofing":
                bool on = v == "1";
                if (EffectiveSpoofing != on) o.SpoofingSet = true;
                o.Spoofing = on;
                break;
            case "patcher": o.OptiPatcher = v == "1"; break;
            case "oldFiles": o.DeleteOldFiles = v == "1"; break;
        }
        SettingsStore.Save();
    }

    internal static async Task<string?> AddForkDialogAsync(CancellationToken ct, bool applyToOpti = true)
    {
        var modal = WebDialogs.Open(new JsonObject
        {
            ["title"] = L.T("Add an OptiScaler fork"),
            ["body"] = new JsonArray((JsonNode)L.T("Paste the GitHub address of a fork that publishes releases with OptiScaler.dll and setup_windows.bat.")),
            ["input"] = new JsonObject { ["value"] = "", ["placeholder"] = "https://github.com/owner/OptiScaler", ["max"] = 200 },
            ["buttons"] = new JsonArray((JsonNode)WebDialogs.Button("cancel", L.T("Cancel")), (JsonNode)WebDialogs.Button("ok", L.T("Add"), "accent")),
            ["default"] = "ok",
        });
        var r = await modal.NextAsync();
        if (WebBridge.Str(r, "button") != "ok") return null;
        var repo = OptiForks.ParseRepo(WebBridge.Str(r, "text"));
        if (repo is null)
        {
            App.Window?.ShowError(L.T("Could not add the fork"), L.T("That is not a GitHub address. Use https://github.com/owner/name or owner/name."));
            return null;
        }
        try
        {
            var releases = await OptiReleases.GetForkAsync(repo, force: true, ct: ct);
            if (releases.Count == 0)
            {
                App.Window?.ShowError(L.T("Could not add the fork"), L.F("{0} has no releases with a downloadable archive (.zip or .7z).", repo));
                return null;
            }
            if (!OptiForks.All(AppState.Settings).Any(f => f.Repo.Equals(repo, StringComparison.OrdinalIgnoreCase)))
                AppState.Settings.OptiForks.Add(new OptiFork { Name = repo, Repo = repo });
            AppState.Settings.SelectedFork = repo;
            SettingsStore.Save();
            if (applyToOpti)
            {
                _channel = OptiChannel.Fork;
                _fork = releases;
                _forkLoaded = repo;
                _forkFailed = false;
                _version = 0;
            }
            return repo;
        }
        catch (OperationCanceledException) { return null; }
        catch (Exception ex)
        {
            Log.Warn($"Adding fork {repo}: {ex.Message}");
            App.Window?.ShowError(L.T("Could not add the fork"), L.F("Could not read the releases of {0}: {1}", repo, ex.Message), ex);
            return null;
        }
    }

    static Task AddForkAsync(CancellationToken ct) => AddForkDialogAsync(ct, applyToOpti: true);

    static async Task SwapDllAsync(string name)
    {
        if (G is not { } game || S.Install is not { } m) return;
        var settings = S;
        if (GameJobs.Busy(game.Id)) { App.Window?.ShowInfo(L.T("Wait for the running install or update to finish.")); return; }
        if (OptiInstaller.RunningGameProcess(m.TargetDir) is { } running)
        {
            App.Window?.ShowError(L.T("Close the game first"), L.F("{0} is running from this folder.", running));
            settings.Setup.DllName = m.DllName;
            return;
        }
        var old = m.DllName;
        try
        {
            await Task.Run(() => OptiDllSwap.Swap(m, name));
            settings.Setup.DllName = name;
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("OptiScaler is now {0} in {1} (was {2}). Nothing was reinstalled.", name, game.Title, old));
        }
        catch (Exception ex)
        {
            App.Window?.ShowError(L.F("Could not rename OptiScaler to {0}", name), ex.Message, ex);
            settings.Setup.DllName = m.DllName;
            SettingsStore.Save();
        }
        GameFeed.Changed();
    }

    static async Task UpdateAsync(CancellationToken ct)
    {
        if (GameJobs.Busy(_gameId) || S.Install is not { } m || _update is null) return;
        if (m.Channel == OptiChannel.Fork && m.Source is { } repo)
        {
            AppState.Settings.SelectedFork = repo;
            await LoadForkAsync(false, ct);
        }
        _channel = m.Channel;
        _version = 0;
        if (SelectedRelease is not { } r || !r.Tag.Equals(_update.Tag, StringComparison.OrdinalIgnoreCase)) return;
        await StartInstallAsync(manual: false);
    }

    static async Task StartInstallAsync(bool manual)
    {
        if (_channel == OptiChannel.Custom && SelectedCustom is null)
        {
            App.Window?.ShowInfo(L.T("Import a build first: Custom build → Import → from a folder or an archive."));
            return;
        }
        await InstallAsync(SelectedRelease, manual);
    }

    /// <summary>GamePage.InstallAsync with the web's questions: the checks, the backup choice, the job and its outcome.</summary>
    static async Task InstallAsync(OptiRelease? release, bool manual)
    {
        if (G is not { } game || GameJobs.Busy(game.Id)) return;
        var settings = S;
        if (settings.DlssNrAmdReShade is not null)
        {
            App.Window?.ShowError(L.T("DLSSNR-AMD is in through ReShade"), L.T("Take it out first (Mods → DLSS 5 → DLSSNR-AMD), then install OptiScaler. With OptiScaler, DLSSNR-AMD can go in as its plugin."));
            return;
        }
        if (release is null)
        {
            App.Window?.ShowError(L.T("No version available"), L.T("Hybrid Launcher could not list OptiScaler releases. Check the connection and try again."));
            _ = LoadReleasesAsync(true, _cts.Token);
            return;
        }
        var target = Target;
        if (target is null)
        {
            App.Window?.ShowError(L.T("No game exe"), L.T("Pick the game exe first (the gear beside Play → Change game exe)."));
            return;
        }
        if (!OptiInstaller.CanWrite(target))
        {
            if (Elevation.IsAdmin) App.Window?.ShowError(L.T("Folder is read-only"), L.F("Even as administrator Hybrid Launcher cannot write to {0}.", target));
            else if (await WebDialogs.ConfirmAsync(L.T("Administrator rights needed"),
                         L.F("Windows does not let Hybrid Launcher write to\n{0}\n\nRestart Hybrid Launcher as administrator and try again?", target), L.T("Restart as administrator")))
                Elevation.RestartElevated();
            return;
        }

        var (go, nrDll) = await PrepareDlssNrAsync(release, settings);
        if (!go) return;
        if (await ModBackups.DecideAsync("OptiScaler", game.Title) is not { } backup) return;

        var options = settings.Setup.Clone();
        options.Manual = manual;
        if (!settings.Setup.SpoofingSet && settings.Setup.Spoofing != EffectiveSpoofing)
        {
            settings.Setup.Spoofing = options.Spoofing = EffectiveSpoofing;
            SettingsStore.Save();
        }
        if (!manual && settings.UltraPlus is { } ultra && Core.Mods.UltraPlus.Owns(ultra, Path.Combine(target, settings.Setup.DllName)))
        {
            App.Window?.ShowError(L.T("Ultra+ uses that file name"), L.F("Ultra+ loads through {0} in this game. Pick another OptiScaler file name in Setup options (dxgi.dll works for most games), then install.", settings.Setup.DllName));
            return;
        }
        var conflict = manual ? null : OptiDetector.DescribeConflict(target, settings.Setup.DllName);
        if (conflict is not null && !await WebDialogs.ConfirmAsync(
                L.T("Another file has that name"),
                conflict + "\n\n" + (backup
                    ? L.T("OptiScaler would replace it, so that mod would stop working while OptiScaler is installed. Hybrid Launcher keeps a backup and puts it back when you uninstall.")
                    : L.T("OptiScaler would replace it without a backup (as chosen in Settings → Features): uninstalling OptiScaler will not bring it back.")) +
                "\n\n" + L.T("Tip: pick a different OptiScaler file name in Setup options (e.g. winmm.dll) to keep both."),
                backup ? L.T("Replace (keep a backup)") : L.T("Replace")))
            return;

        var job = GameJobs.TryStart(game.Id, game.Title, "opti", "OptiScaler");
        if (job is null) return;
        _lastFailed = false;
        var progress = new Progress<InstallProgress>(p =>
            GameJobs.Report(job, p.Fraction > 0 ? p.Fraction : -1, p.Stage, p.Line ?? $"[{p.Fraction:P0}] {p.Stage}"));
        try
        {
            var manifest = await Task.Run(() => OptiInstaller.InstallAsync(new InstallRequest
            {
                GameId = game.Id,
                TargetDir = target,
                Release = release,
                Options = options,
                IniOverrides = new Dictionary<string, string>(settings.IniOverrides),
                AsiPlugins = AppState.EnabledAsiPlugins(settings),
                CustomDlls = AppState.EnabledCustomDlls(settings),
                Previous = settings.Install,
                Backup = backup,
                DlssNrDll = nrDll,
                Addons = DlssNr.AddonsFor(release, AppState.Settings, nrDll is not null),
            }, progress, job.Token));
            settings.Install = manifest;
            SettingsStore.Save();
            App.Window?.ShowSuccess(L.F("OptiScaler {0} installed in {1} as {2}.", manifest.DisplayVersion, game.Title, manifest.DllName));
            if (settings.Dlss5Method == Dlss5.Amd) await ReapplyDlssNrAmdAsync(game, manifest);
        }
        catch (OperationCanceledException)
        {
            if (settings.Install is not null && !File.Exists(Path.Combine(settings.Install.TargetDir, settings.Install.DllName))) settings.Install = null;
            SettingsStore.Save();
            App.Window?.ShowInfo(L.T("Install cancelled. The game folder was left as it was."));
        }
        catch (InstallException ex)
        {
            if (ex.Transcript is not null) GameJobs.Report(job, -1, null, "\n----- " + L.T("setup_windows.bat output") + " -----\n" + ex.Transcript);
            job.Failed = true;
            if (settings.Install is not null && !File.Exists(Path.Combine(settings.Install.TargetDir, settings.Install.DllName))) settings.Install = null;
            SettingsStore.Save();
            App.Window?.ShowError(L.T("Install failed"), ex.Message, ex);
        }
        catch (Exception ex)
        {
            Log.Error("Install failed", ex);
            job.Failed = true;
            GameJobs.Report(job, -1, null, ex.ToString());
            if (settings.Install is not null && !File.Exists(Path.Combine(settings.Install.TargetDir, settings.Install.DllName))) settings.Install = null;
            SettingsStore.Save();
            App.Window?.ShowError(L.T("Install failed"), ex.Message, ex);
        }
        finally
        {
            _lastLog = Tail(job.Text.ToString());
            _lastFailed = job.Failed;
            GameJobs.End(job);
            GameFeed.Changed();
        }
    }

    static async Task ReapplyDlssNrAmdAsync(Game game, InstallManifest manifest)
    {
        if (DlssNrAmd.Stage() is not { } stage) return;
        if (DlssNrAmd.CannotGoInto(manifest) is { } why)
        {
            App.Window?.ShowInfo(L.F("{0}: DLSSNR-AMD was not put back. {1}", game.Title, why));
            return;
        }
        try
        {
            string network = stage.Networks.Contains("CC_SMALL_FP8") ? "CC_SMALL_FP8" : "CC_SILVER_AARDWOLD";
            await Task.Run(() => DlssNrAmd.Apply(manifest, network, renoDx: true));
            SettingsStore.Save();
        }
        catch (Exception ex) { SettingsStore.Save(); App.Window?.ShowError(L.T("Could not put DLSSNR-AMD back"), ex.Message, ex); }
    }

    /// <summary>GamePage.PrepareDlssNrAsync: before a DLSS NR build goes in, the model file it needs (asked for when missing or too old).</summary>
    static async Task<(bool Go, string? NrDll)> PrepareDlssNrAsync(OptiRelease release, GameSettings settings)
    {
        bool nrBuild = $"{release.Repo} {release.AssetName}".Contains("dlssnr", StringComparison.OrdinalIgnoreCase) || DlssNr.PortAddon(release) is not null;
        if (!nrBuild) return (true, DlssNr.ActiveFor(settings, AppState.Settings));
        if (settings.DlssNrChoice == false) return (true, null);
        bool port = DlssNr.PortWanted(AppState.Settings) && DlssNr.PortAddon(release) is not null;
        var gpu = Core.Hardware.HardwareInfo.Gpus().FirstOrDefault(g => g.Vendor != Core.Hardware.GpuVendor.Other)?.Name ?? L.T("this PC's card");
        for (int round = 0; round < 3; round++)
        {
            var stored = File.Exists(DlssNr.StoredPath) ? DlssNr.StoredPath : null;
            string? ask = null;
            if (stored is null)
                ask = L.F("This build runs DLSS 5 neural rendering with NVIDIA's {0}, which no build may include: without it DLSS 5 does not start.", DlssNr.FileName)
                    + (port ? "\n\n" + L.F("On {0} the vendor-neutral port runs it, and it needs version {1} or newer.", gpu, DlssNr.PortMinimum) : "");
            else if (port && !DlssNr.PortCanRun(stored))
                ask = L.F("Your {0} is version {1}. The vendor-neutral port that runs DLSS 5 on {2} works only with {3} or newer, so DLSS 5 will not start with this one.",
                    DlssNr.FileName, DlssNr.Version(stored), gpu, DlssNr.PortMinimum);
            if (ask is null)
            {
                if (!AppState.Settings.UseDlssNr && settings.DlssNrChoice != true) { settings.DlssNrChoice = true; SettingsStore.Save(); }
                return (true, stored);
            }
            var modal = WebDialogs.Open(new JsonObject
            {
                ["title"] = L.T("DLSS 5 model file"),
                ["body"] = new JsonArray((JsonNode)ask),
                ["buttons"] = new JsonArray(
                    (JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
                    (JsonNode)WebDialogs.Button("without", stored is null ? L.T("Install without it") : L.T("Install anyway")),
                    (JsonNode)WebDialogs.Button("pick", L.F("Pick {0}…", DlssNr.FileName), "accent")),
                ["default"] = "pick",
            });
            var answer = WebBridge.Str(await modal.NextAsync(), "button");
            if (answer == "without")
            {
                if (stored is not null && !AppState.Settings.UseDlssNr && settings.DlssNrChoice != true) { settings.DlssNrChoice = true; SettingsStore.Save(); }
                return (true, stored);
            }
            if (answer != "pick") return (false, null);
            if (App.Window is null || await Pickers.PickFileAsync(App.Window, ".dll") is not { } file) continue;
            try
            {
                await DlssNr.StoreAsync(file, _cts.Token);
                App.Window?.ShowSuccess(L.F("{0} {1} stored: forks and custom builds that need it get it when installed.", DlssNr.FileName, DlssNr.Version(DlssNr.StoredPath)));
            }
            catch (Exception ex) when (ex is not OperationCanceledException)
            {
                App.Window?.ShowError(L.T("Could not store the DLSS NR model file"), ex.Message);
            }
        }
        return (true, File.Exists(DlssNr.StoredPath) ? DlssNr.StoredPath : null);
    }

    static async Task UninstallAsync()
    {
        var m = S.Install;
        if (m is null || G is not { } game || GameJobs.Busy(game.Id)) return;
        if (!ModState.UninstallingAll && !await WebDialogs.ConfirmAsync(L.T("Uninstall OptiScaler?"),
                L.F("Removes the {0} files Hybrid Launcher installed in\n{1}\nand restores the {2} original file(s) it backed up. Your setup answers and ini choices stay saved.", m.Files.Count, m.TargetDir, m.Backups.Count),
                L.T("Uninstall"), danger: true))
            return;
        var job = GameJobs.TryStart(game.Id, game.Title, "opti", "OptiScaler");
        if (job is null) return;
        var settings = S;
        try
        {
            var warnings = await Task.Run(() => OptiInstaller.Uninstall(m));
            settings.Install = null;
            SettingsStore.Save();
            if (warnings.Count > 0) App.Window?.ShowInfo(L.T("OptiScaler removed.") + " " + string.Join(" ", warnings));
            else App.Window?.ShowSuccess(L.T("OptiScaler removed and the original files restored."));
        }
        catch (Exception ex) { App.Window?.ShowError(L.T("Uninstall failed"), ex.Message, ex); }
        finally
        {
            GameJobs.End(job);
            GameFeed.Changed();
        }
    }
}

/// <summary>How the OptiScaler tab names a build (GamePage's helpers, kept here for the web page).</summary>
internal static class OptiText
{
    /// <summary>"10.0.0 dev" from OptiScaler's version ("10.0.0-dev (4420de92) (20261102_145100)"): the number only.</summary>
    public static string ShortVersion(string v)
    {
        if (CustomBuilds.IsDev(v)) return CustomBuilds.Readable(v);
        var number = CustomBuilds.PrettyVersion(v).Split(" · ")[0].Trim();
        int dash = number.IndexOf('-');
        return dash > 0 ? number[..dash] + " " + number[(dash + 1)..] : number;
    }

    public static string NumberOnly(string v)
    {
        var first = v.Replace("(", " ").Split(' ', StringSplitOptions.RemoveEmptyEntries).FirstOrDefault()?.TrimStart('v', 'V') ?? v;
        int dash = first.IndexOf('-');
        return dash > 0 ? first[..dash] + " " + first[(dash + 1)..] : first;
    }

    public static string BuildName(InstallManifest m) => m.Channel switch
    {
        OptiChannel.Custom => m.AssetName,
        OptiChannel.Fork => OptiUpdates.Name(OptiUpdates.Key(OptiChannel.Fork, m.Source), AppState.Settings),
        OptiChannel.Nightly => L.T("Official nightly build"),
        _ => L.T("Official stable release"),
    };

    public static string? TagNumber(InstallManifest m) =>
        m.Channel == OptiChannel.Fork && System.Text.RegularExpressions.Regex.IsMatch(m.Tag ?? "", @"^v?\d+(\.\d+)+$") ? m.Tag!.TrimStart('v', 'V') : null;

    public static string? ReleaseTag(InstallManifest m, string dllVersion)
    {
        if (TagNumber(m) is not null && !OptiDetector.ReplacedSince(m)) return null;
        if (m.Channel == OptiChannel.Custom || CustomBuilds.IsDev(dllVersion) && m.Channel != OptiChannel.Nightly || string.IsNullOrWhiteSpace(m.Tag) || m.Tag.Contains(' ') || m.Tag.Length > 32) return null;
        static string Plain(string v) => v.Trim().TrimStart('v', 'V').Replace('-', ' ').ToLowerInvariant();
        return Plain(m.Tag) == Plain(ShortVersion(dllVersion)) ? null : m.Tag;
    }

    public static DateTime? BuiltOn(string v)
    {
        foreach (var part in v.Replace("(", " ").Replace(")", " ").Split(' ', StringSplitOptions.RemoveEmptyEntries))
            if (DateTime.TryParseExact(part, "yyyyMMdd_HHmmss", null, System.Globalization.DateTimeStyles.None, out var d)) return d;
        return null;
    }
}
