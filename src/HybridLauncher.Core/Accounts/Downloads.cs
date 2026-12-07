using System.Runtime.InteropServices;
using System.Text.Json;
using HybridLauncher.Core.Detection;

namespace HybridLauncher.Core.Accounts;

public enum DownloadState { Waiting, Downloading, Paused, Done, Failed }

/// <summary>One install followed by the Downloads tab.</summary>
public sealed class DownloadJob
{
    public required GameStore Store { get; init; }
    public required string Id { get; init; }
    public required string Name { get; set; }
    public string? Cover { get; set; }
    public DateTime StartedAt { get; init; } = DateTime.Now;
    public DownloadState State { get; set; }
    public long Done { get; set; }
    public long Total { get; set; }
    /// <summary>Bytes per second, smoothed over the last few seconds.</summary>
    public double Speed { get; set; }
    /// <summary>Live network interface receive bytes per second while downloading.</summary>
    public double NetSpeed { get; set; }
    /// <summary>The fastest speed seen, for the graph's scale and the "peak" figure.</summary>
    public double Peak { get; set; }
    /// <summary>Speed samples, one a second, newest last; the Downloads tab draws them as a graph like Steam's.</summary>
    public List<double> History { get; } = [];
    public string? Folder { get; set; }
    /// <summary>Started from Hybrid Launcher (else seen running in the launcher).</summary>
    public bool FromApp { get; init; }

    /// <summary>Downloaded by Hybrid Launcher itself from a signed-in account (no launcher): Hybrid Launcher pauses, resumes and cancels it.</summary>
    public bool Direct { get; init; }
    /// <summary>Why a direct download stopped (or, while it waits to try again, what went wrong), shown under it.</summary>
    public string? Error { get; set; }
    /// <summary>An update of a game Hybrid Launcher downloaded: only the files that changed are fetched, into the game's own folder.</summary>
    public bool IsUpdate { get; set; }
    /// <summary>
    /// A verify of the game's files (2.1-rc.3): an update in the game's own folder against the store's file list, every file
    /// checked by its checksum first; only the files missing or different are downloaded again.
    /// </summary>
    public bool IsVerify { get; set; }
    /// <summary>A verify reading the files on disk: how many were checked, of how many.</summary>
    public int Checked { get; set; }
    public int CheckTotal { get; set; }
    public bool Checking => IsVerify && State == DownloadState.Downloading && CheckTotal > 0 && Checked < CheckTotal;
    /// <summary>After a verify: how many files were downloaded again (0: every file was as it should be).</summary>
    public int Repaired { get; set; } = -1;
    /// <summary>A direct download waiting its turn: Hybrid Launcher downloads one game at a time, like Steam, the others queue.</summary>
    public bool Queued { get; set; }
    /// <summary>A direct download reading the store's file list (its size is not known yet).</summary>
    public bool Preparing => Direct && State == DownloadState.Waiting && !Queued && Error is null;
    internal OwnedGame? Source;
    internal string? Root;
    /// <summary>An update of a game a launcher installed (2.1.4): whose record is brought to the new build when it is done.</summary>
    internal LauncherInstall? Launcher;
    /// <summary>The file list the install dialog already read: used for the first try instead of asking the store again.</summary>
    internal DownloadPlan? Plan;
    internal CancellationTokenSource? Cts;
    /// <summary>
    /// The task of the run going on (or still winding down after a pause): a new run of the same job waits for it, and Cancel
    /// waits for it before deleting anything, so two writers never share the game's folder and its download list.
    /// </summary>
    internal Task? Worker;
    internal long LastBytes = -1;
    internal DateTime LastAt;
    internal DateTime LastMoved;
    /// <summary>How often the launcher writes its numbers (smoothed seconds between two changes; 0 = not known yet).</summary>
    internal double WriteEvery;
    /// <summary>A Steam download (2.1.4): the app manifest's bytes when it started, and what Steam wrote to disk since.</summary>
    internal long IoBase = -1, IoBytes;
    internal DateTime LastWalk;

    /// <summary>Cancel was asked (the launcher deletes what it downloaded): when its files go away it reads "Cancelled".</summary>
    public bool CancelRequested { get; set; }
    /// <summary>An external-launcher install that was never confirmed (dialog closed/cancelled in Steam/Epic/GOG).</summary>
    public bool NotConfirmed { get; set; }
    /// <summary>Per-install shortcut choices from InstallDialog (direct downloads).</summary>
    public bool CreateDesktopShortcut { get; set; }
    public bool CreateStartMenuShortcut { get; set; }
    internal bool ConfirmedInLauncher;
    internal bool LauncherFocused;
    internal bool LauncherWasRunning;
    internal DateTime? ReturnedAt;

    public double Fraction => Total > 0 ? Math.Clamp((double)Done / Total, 0, 1) : 0;

    public TimeSpan? Remaining => Speed > 1024 && Total > Done ? TimeSpan.FromSeconds((Total - Done) / Speed) : null;

    /// <summary>A pretend download for the self-test's pictures (HL_SAMPLE_DOWNLOADS): moves by itself, touches no disk.</summary>
    public bool IsSample { get; init; }
}

/// <summary>
/// The installs the Downloads tab follows. Hybrid Launcher only asks the launcher to install (its own install page opens); the launcher
/// downloads. Progress is read from what each launcher writes on disk:
///  • Steam: appmanifest_&lt;id&gt;.acf (bytes to download / downloaded, the "fully installed" flag) — also for downloads
///    started in Steam itself;
///  • Epic: the pending manifest of the install (its folder and size), then the folder growing on disk;
///  • GOG: the game showing up as installed (Galaxy keeps no readable progress).
/// A job is done when the game is listed as installed. Checks every second on a timer (the launchers' files every 2 s), events on the UI thread.
/// </summary>
public static class Downloads
{
    static readonly List<DownloadJob> Jobs = [];
    // Downloads the user removed from the list: Steam's manifest of a half-done install would otherwise bring them back at the next check.
    static readonly HashSet<string> Dismissed = new(StringComparer.OrdinalIgnoreCase);
    static SynchronizationContext? _ui;
    static Timer? _timer;
    static int _busy;

    public static event Action? Changed;

    /// <summary>Answers whether a game id is installed now (the app's game list).</summary>
    public static Func<string, bool> IsInstalled { get; set; } = _ => false;

    /// <summary>Asked to rescan the installed games when a download finished.</summary>
    public static Action? Finished { get; set; }

    /// <summary>
    /// A game the app itself downloaded finished installing (not an update, not one a launcher started on its own): the id,
    /// on the UI thread, before <see cref="Finished"/>'s rescan lists it. Used for the desktop shortcut made after a download.
    /// </summary>
    public static event Action<string>? Installed;

    static void RaiseInstalled(DownloadJob job)
    {
        if (!job.FromApp || job.IsUpdate || job.IsSample) return;
        var installed = Installed;
        if (installed is not null) _ui?.Post(_ => installed(job.Id), null);
    }

    public static IReadOnlyList<DownloadJob> All { get { lock (Jobs) return Jobs.ToList(); } }

    public static int ActiveCount { get { lock (Jobs) return Jobs.Count(j => j.State is DownloadState.Waiting or DownloadState.Downloading or DownloadState.Paused); } }

    public static DownloadJob? Find(string id) { lock (Jobs) return Jobs.FirstOrDefault(j => j.Id.Equals(id, StringComparison.OrdinalIgnoreCase)); }

    /// <summary>Opens the launcher's install page for the game and follows the install.</summary>
    /// <summary>
    /// 3.0.0-rc.10, ground rule: a copy started by the test scripts never downloads, installs or updates a real game; only a
    /// download into the temp folder (a test's own scratch) may run.
    /// </summary>
    static void GuardTest(OwnedGame game, string? root)
    {
        if (!AppInfo.AgentTest) return;
        bool scratch = false;
        try { scratch = root is not null && Path.GetFullPath(root).StartsWith(Path.GetFullPath(Path.GetTempPath()), StringComparison.OrdinalIgnoreCase); } catch { }
        if (scratch) return;
        Log.Info($"Test copy: not downloading {game.Name}");
        throw new InvalidOperationException(L.F("{0} was not downloaded: this is a test copy of Hybrid Launcher.", game.Name));
    }

    public static DownloadJob Start(OwnedGame game)
    {
        GuardTest(game, null);
        _ui ??= SynchronizationContext.Current;
        GameLauncher.OpenUri(game.InstallUri);
        bool launcherRunning = game.Store switch
        {
            GameStore.Steam => SteamRunning(),
            GameStore.Epic => ProcessRunning("EpicGamesLauncher"),
            GameStore.Gog => ProcessRunning("GalaxyClient"),
            _ => false,
        };
        DownloadJob job;
        lock (Jobs)
        {
            Dismissed.Remove(game.Id);
            Jobs.RemoveAll(j => j.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase) && j.State is DownloadState.Done or DownloadState.Failed);
            job = Jobs.FirstOrDefault(j => j.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase)) ?? new DownloadJob
            {
                Store = game.Store, Id = game.Id, Name = game.Name, Cover = game.Cover, FromApp = true, State = DownloadState.Waiting,
            };
            job.NotConfirmed = false;
            job.CancelRequested = false;
            job.ConfirmedInLauncher = false;
            job.LauncherFocused = false;
            job.LauncherWasRunning = launcherRunning;
            job.ReturnedAt = null;
            if (!Jobs.Contains(job)) Jobs.Insert(0, job);
        }
        Log.Info($"Download: {game.Name} ({game.InstallUri})");
        Raise();
        EnsureTimer();
        return job;
    }

    // ---------- direct downloads (signed-in accounts, no launcher) ----------

    /// <summary>
    /// The folder a store's games go in when Hybrid Launcher downloads them: the one chosen in Downloads → Accounts, else the folder that
    /// store's own launcher installs in, so a game sits where the launcher would put it, under the launcher's own folder name
    /// (Steam: its library's steamapps\common, with the app manifest that lets Steam see it; Epic: the launcher's default install
    /// location; GOG: GOG Galaxy's library folder).
    /// </summary>
    public static string InstallRootFor(GameStore store) =>
        SettingsStore.Current.InstallRoots.TryGetValue(store.ToString(), out var chosen) && chosen.Length > 0 ? Normalize(chosen) : LauncherRoot(store);

    /// <summary>A folder written by hand in the settings ("D:/Games/"): Windows' own form, or the paths made from it trip Windows APIs.</summary>
    static string Normalize(string dir)
    {
        try { return Path.GetFullPath(dir).TrimEnd('\\', '/') is { Length: > 3 } full ? full : Path.GetFullPath(dir); }
        catch { return dir; }
    }

    /// <summary>The launcher's own install folder for its games, read from its settings; its out-of-the-box default otherwise.</summary>
    public static string LauncherRoot(GameStore store)
    {
        try
        {
            switch (store)
            {
                case GameStore.Steam:
                    var lib = Detection.SteamScanner.Libraries().FirstOrDefault();
                    return Path.Combine(lib ?? Path.Combine(ProgramFilesX86, "Steam"), "steamapps", "common");
                case GameStore.Epic:
                    var ini = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "EpicGamesLauncher", "Saved", "Config", "Windows", "GameUserSettings.ini");
                    if (File.Exists(ini))
                        foreach (var line in File.ReadLines(ini))
                            if (line.StartsWith("DefaultAppInstallLocation=", StringComparison.OrdinalIgnoreCase) && line[(line.IndexOf('=') + 1)..].Trim() is { Length: > 0 } epic)
                                return epic;
                    return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ProgramFiles), "Epic Games");
                case GameStore.Gog:
                    var config = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "GOG.com", "Galaxy", "config.json");
                    if (File.Exists(config))
                    {
                        using var doc = System.Text.Json.JsonDocument.Parse(File.ReadAllText(config));
                        if (doc.RootElement.TryGetProperty("libraryPath", out var p) && p.GetString() is { Length: > 0 } gog) return gog;
                    }
                    return Path.Combine(ProgramFilesX86, "GOG Galaxy", "Games");
            }
        }
        catch (Exception ex) { Log.Warn($"{store} install folder: {ex.Message}"); }
        return Path.Combine(Path.GetPathRoot(Environment.SystemDirectory) ?? "C:\\", "Games");
    }

    static string ProgramFilesX86 => Environment.GetFolderPath(Environment.SpecialFolder.ProgramFilesX86);

    /// <summary>
    /// Makes sure Hybrid Launcher can write in <paramref name="root"/>. The launchers' folders often sit in Program Files, which needs
    /// an administrator: Windows asks once (its own prompt) to make the folder and let this Windows user write in it, as the
    /// launchers' own installers do. False when that was refused.
    /// </summary>
    public static bool EnsureWritable(string root)
    {
        try
        {
            Directory.CreateDirectory(root);
            var probe = Path.Combine(root, $".hl-{Guid.NewGuid():N}.tmp");
            File.WriteAllText(probe, "");
            File.Delete(probe);
            return true;
        }
        catch (Exception ex) when (ex is UnauthorizedAccessException or IOException)
        {
            try
            {
                var user = System.Security.Principal.WindowsIdentity.GetCurrent().Name;
                using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo
                {
                    FileName = "cmd.exe",
                    Arguments = $"/c mkdir \"{root}\" 2>nul & icacls \"{root}\" /grant \"{user}\":(OI)(CI)M /T /Q",
                    Verb = "runas",
                    UseShellExecute = true,
                    WindowStyle = System.Diagnostics.ProcessWindowStyle.Hidden,
                });
                p?.WaitForExit(60_000);
                return p?.ExitCode == 0;
            }
            catch (Exception e)
            {
                Log.Warn($"Install folder {root}: {e.Message}");
                return false;
            }
        }
    }

    /// <summary>What a direct download of the game would fetch (its files and size), read from the store; the install dialog shows it.</summary>
    public static Task<DownloadPlan> PlanAsync(OwnedGame game, string root, CancellationToken ct, LauncherInstall? launcher = null) => game.Store switch
    {
        GameStore.Steam => SteamAccount.PlanAsync(game, root, ct, launcher is { Depots.Count: > 0 } l ? l.Depots : null),
        GameStore.Epic => EpicAccount.PlanAsync(game, root, ct),
        GameStore.Gog => GogAccount.PlanAsync(game, root, ct),
        _ => throw new NotSupportedException(L.T("This store's games install from its own app.")),
    };

    /// <summary>
    /// Downloads the game from the store into <paramref name="root"/> (one folder per game) and follows it here. With
    /// <paramref name="plan"/> (read by the install dialog) the download starts at once. Another direct download running,
    /// this one queues and starts when that one ends.
    /// </summary>
    public static DownloadJob StartDirect(OwnedGame game, string root, DownloadPlan? plan = null, string? updateFolder = null, bool verify = false, bool desktopShortcut = false, bool startMenuShortcut = false)
    {
        GuardTest(game, root);
        if (plan is not null) plan.InstallDir = Path.Combine(root, Path.GetFileName(plan.InstallDir));
        _ui ??= SynchronizationContext.Current;
        DownloadJob job;
        lock (Jobs)
        {
            Dismissed.Remove(game.Id);
            Jobs.RemoveAll(j => j.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase) && j.State is DownloadState.Done or DownloadState.Failed);
            job = Jobs.FirstOrDefault(j => j.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase) && j.Direct) ?? new DownloadJob
            {
                Store = game.Store, Id = game.Id, Name = game.Name, Cover = game.Cover, FromApp = true, Direct = true, State = DownloadState.Waiting,
            };
            // Already downloading (a second click, an update found meanwhile): that download goes on as it is (2.3).
            if (job.State == DownloadState.Downloading) return job;
            job.Source = game;
            job.Root = root;
            job.IsUpdate = updateFolder is not null;
            job.IsVerify = verify && updateFolder is not null;
            job.CreateDesktopShortcut = desktopShortcut;
            job.CreateStartMenuShortcut = startMenuShortcut;
            job.Launcher = null;
            job.Checked = job.CheckTotal = 0;
            job.Repaired = -1;
            if (updateFolder is not null) job.Folder = updateFolder;
            job.Plan = plan;
            if (plan is not null)
            {
                job.Folder = plan.InstallDir;
                job.Total = plan.TotalBytes;
            }
            if (!Jobs.Contains(job)) Jobs.Add(job);
        }
        Log.Info($"Direct download: {game.Name} into {root}");
        Enqueue(job);
        EnsureTimer();
        return job;
    }

    /// <summary>
    /// Updates a game Hybrid Launcher downloaded to the store's newest build, as Steam does: it queues like a download, keeps every file
    /// that is already as the new build has it and fetches only the rest, in the game's own folder.
    /// </summary>
    public static DownloadJob StartUpdate(OwnedGame game, DirectInstall install)
    {
        Log.Info($"Update: {game.Name} ({install.Version ?? "?"} → newest)");
        return StartDirect(game, Path.GetDirectoryName(install.InstallDir) ?? install.InstallDir, updateFolder: install.InstallDir);
    }

    /// <summary>
    /// Updates a game Steam, the Epic Games Launcher or GOG Galaxy installed (2.1.4), in its own folder, only the files that
    /// changed (for Steam, exactly the depots Steam put in). It stays the launcher's game: when it is done the launcher's record
    /// says the new build (<see cref="LauncherUpdates.Applied"/>) and Hybrid Launcher adds nothing of its own.
    /// </summary>
    public static DownloadJob StartLauncherUpdate(OwnedGame game, LauncherInstall install, string latest)
    {
        Log.Info($"Update of {game.Name} installed by {install.Store}: {install.Version ?? "?"} → {latest}");
        var job = StartDirect(game, Path.GetDirectoryName(install.Folder) ?? install.Folder, updateFolder: install.Folder);
        job.Launcher = install;
        return job;
    }

    /// <summary>
    /// Verifies a game's files without its launcher (2.1-rc.3), from the signed-in account's file list of the store's current
    /// build: every file in <paramref name="folder"/> is checked by its checksum, and the missing or damaged ones are downloaded
    /// again in place. Files the store does not list (mods, settings, saves) are never touched. It queues and shows in Downloads
    /// like an update. A game the launcher installed stays the launcher's: it is not added to Hybrid Launcher's own installs.
    /// </summary>
    public static DownloadJob StartVerify(OwnedGame game, string folder)
    {
        Log.Info($"Verify: {game.Name} in {folder}");
        return StartDirect(game, Path.GetDirectoryName(folder) ?? folder, updateFolder: folder, verify: true);
    }

    /// <summary>
    /// An update of the game is downloading, waiting or paused: the game should not start until it is done. A paused one counts
    /// too: its files may be half written (2.1-rc.3 audit: Play started a game whose update was paused).
    /// </summary>
    public static bool Updating(string id)
    {
        lock (Jobs) return Jobs.Any(j => j.IsUpdate && j.Id.Equals(id, StringComparison.OrdinalIgnoreCase) && j.State is DownloadState.Waiting or DownloadState.Downloading or DownloadState.Paused);
    }

    /// <summary>The job's update, if one is unfinished (the game page and the Play chip show it instead of Play).</summary>
    public static DownloadJob? UpdateOf(string id)
    {
        lock (Jobs) return Jobs.FirstOrDefault(j => j.IsUpdate && j.Id.Equals(id, StringComparison.OrdinalIgnoreCase) && j.State is DownloadState.Waiting or DownloadState.Downloading or DownloadState.Paused);
    }

    /// <summary>Waits for the job's run to wind down (its writers stopped, its list saved), at most <paramref name="limit"/>.</summary>
    static async Task WaitWorkerAsync(DownloadJob job, TimeSpan limit)
    {
        if (job.Worker is not { IsCompleted: false } worker) return;
        if (await Task.WhenAny(worker, Task.Delay(limit)) != worker) Log.Warn($"{job.Name}: the download did not stop within {limit.TotalSeconds:0} s");
    }

    // The direct download running now (one at a time, as Steam does); the others wait with Queued set.
    static DownloadJob? _running;

    /// <summary>Runs the job now when no other direct download runs, else queues it.</summary>
    static void Enqueue(DownloadJob job)
    {
        bool queue;
        lock (Jobs)
        {
            queue = _running is { } other && other != job;
            if (queue)
            {
                job.Queued = true;
                job.State = DownloadState.Waiting;
                job.Speed = 0;
                job.Error = null;
            }
            else _running = job;
        }
        if (queue) Raise();
        else Run(job);
    }

    /// <summary>The first queued download starts, once none runs.</summary>
    static void StartNext()
    {
        DownloadJob? next;
        lock (Jobs)
        {
            if (_running is not null) return;
            next = Jobs.FirstOrDefault(j => j.Direct && j.Queued && j.State == DownloadState.Waiting);
            if (next is null) return;
            _running = next;
        }
        Run(next);
    }

    /// <summary>Pauses a direct download (or takes it out of the queue): what is finished stays on disk, Resume goes on from there.</summary>
    public static void Pause(DownloadJob job)
    {
        if (!job.Direct) return;
        lock (Jobs)
        {
            if (job.State is DownloadState.Done or DownloadState.Failed) return;
            job.Queued = false;
            job.Cts?.Cancel();
            job.State = DownloadState.Paused;
            job.Speed = 0;
        }
        Raise();
    }

    /// <summary>Resumes a paused download: at once when nothing else downloads, else at the end of the queue.</summary>
    public static void Resume(DownloadJob job)
    {
        if (!job.Direct || job.Source is null || job.State is DownloadState.Downloading || job.State == DownloadState.Waiting && !job.Queued && job.Error is null) return;
        if (job.Queued) { StartNow(job); return; }
        Enqueue(job);
    }

    /// <summary>A queued download goes first: the one running now goes back to the head of the queue and continues after it.</summary>
    public static void StartNow(DownloadJob job)
    {
        if (!job.Direct || job.Source is null) return;
        lock (Jobs)
        {
            if (_running is { } other && other != job)
            {
                other.Cts?.Cancel();
                other.Queued = true;
                other.State = DownloadState.Waiting;
                other.Speed = 0;
                // Next in line after this one.
                Jobs.Remove(other);
                Jobs.Insert(Math.Min(Jobs.IndexOf(job) + 1, Jobs.Count), other);
            }
            _running = job;
        }
        Run(job);
    }

    /// <summary>Errors that a new try can get past (the network, a store server); the others stop the download at once.</summary>
    static bool Transient(Exception ex) => ex is HttpRequestException or TimeoutException or IOException or TaskCanceledException
        || ex.GetType().Name.Contains("AsyncJob", StringComparison.Ordinal) || ex.InnerException is { } inner && Transient(inner);

    static void Run(DownloadJob job)
    {
        CancellationTokenSource cts;
        CancellationTokenSource? oldCts;
        lock (Jobs)
        {
            oldCts = job.Cts;
            oldCts?.Cancel();
            cts = job.Cts = new CancellationTokenSource();
            job.State = DownloadState.Waiting;
            job.Queued = false;
            job.Error = null;
            job.LastBytes = -1;
        }
        Raise();
        var game = job.Source!;
        // The run before this one (a Pause, then Resume at once; StartNow) may still be writing its last chunks: wait for it.
        var previous = job.Worker;
        job.Worker = Task.Run(async () =>
        {
            if (previous is { IsCompleted: false })
            {
                try { await previous; } catch { }
            }
            try { oldCts?.Dispose(); } catch { }
            try
            {
                cts.Token.ThrowIfCancellationRequested();
                for (int attempt = 1; ; attempt++)
                {
                    try
                    {
                        // A plan read again at a new try: its servers and keys may have gone stale.
                        var plan = job.Plan ?? await PlanAsync(game, job.Root!, cts.Token, job.IsVerify ? null : job.Launcher);
                        job.Plan = null;
                        if (job.IsUpdate && job.Folder is { } own)
                        {
                            // The game's own folder, wherever it was installed; files already up to date stay.
                            plan.InstallDir = own;
                            plan.Update = true;
                        }
                        // An update of a launcher's game: the launcher's record is brought up, nothing of Hybrid Launcher's added.
                        if (job.Launcher is not null && !job.IsVerify) plan.LauncherOwned = true;
                        if (job.IsVerify)
                        {
                            plan.Checked = (n, total) => { job.Checked = n; job.CheckTotal = total; if (n == total || n % 64 == 0) Raise(); };
                            // A verify of a game its launcher installed must leave the launcher's own records alone (Steam's
                            // appmanifest rewritten and Steam restarted, 2.1-rc.3 audit).
                            if (!IsMine(game.Id)) plan.Finish = null;
                        }
                        lock (Jobs)
                        {
                            cts.Token.ThrowIfCancellationRequested();
                            job.Folder = plan.InstallDir;
                            job.Total = plan.TotalBytes;
                            job.Done = 0;
                            job.Error = null;
                            job.State = DownloadState.Downloading;
                        }
                        Raise();
                        // Chunks finish in any order on several threads: the count only goes up.
                        await DirectDownloader.RunAsync(plan, bytes => { lock (job) if (bytes > job.Done) job.Done = bytes; }, cts.Token);
                        if (job.IsVerify)
                        {
                            job.Repaired = plan.Fetched;
                            Log.Info($"Verify of {game.Name}: {plan.Fetched} file(s) downloaded again");
                            // A game its launcher installed stays the launcher's; one Hybrid Launcher installed keeps its record current.
                            if (IsMine(game.Id)) Register(game, plan);
                        }
                        else if (job.Launcher is { } launcher) LauncherUpdates.Applied(launcher, plan.Version);
                        else Register(game, plan);
                        break;
                    }
                    catch (Exception ex) when (!cts.IsCancellationRequested && attempt < 4 && Transient(ex))
                    {
                        // The connection dropped (Wi-Fi, a store server): wait a little and go on where it stopped, like Steam.
                        int wait = attempt * 10;
                        Log.Warn($"Direct download of {game.Name}, try {attempt}: {ex.Message}; again in {wait} s");
                        lock (Jobs)
                        {
                            cts.Token.ThrowIfCancellationRequested();
                            job.State = DownloadState.Waiting;
                            job.Speed = 0;
                            job.Error = L.F("The connection dropped. Trying again in {0} s…", wait);
                        }
                        Raise();
                        await Task.Delay(TimeSpan.FromSeconds(wait), cts.Token);
                    }
                }
                lock (Jobs)
                {
                    cts.Token.ThrowIfCancellationRequested();
                    job.State = DownloadState.Done;
                    job.Done = job.Total;
                    job.Speed = 0;
                    job.Error = null;
                }
                Log.Info($"Direct download done: {game.Name} ({job.Folder})");
                Raise();
                RaiseInstalled(job);
                var finished = Finished;
                if (finished is not null) _ui?.Post(_ => finished(), null);
            }
            catch (OperationCanceledException) when (cts.IsCancellationRequested)
            {
                // Paused, cancelled or moved back in the queue: the state was set by Pause / Cancel / StartNow.
            }
            catch (Exception ex)
            {
                Log.Error($"Direct download of {game.Name} failed", ex);
                lock (Jobs)
                {
                    if (!cts.IsCancellationRequested)
                    {
                        job.Error = ex.Message;
                        job.State = DownloadState.Paused;
                        job.Speed = 0;
                    }
                }
                Raise();
            }
            finally
            {
                bool freed;
                lock (Jobs)
                {
                    // Only this run's end frees the slot: a Resume right after a Pause already runs again with a new token.
                    freed = _running == job && job.Cts == cts;
                    if (freed) _running = null;
                }
                if (freed) StartNext();
            }
        });
    }

    /// <summary>Whether Hybrid Launcher installed the game itself (it is in its own installs).</summary>
    static bool IsMine(string id)
    {
        lock (SettingsStore.Current) return SettingsStore.Current.DirectInstalls.Any(d => d.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
    }

    /// <summary>The finished game joins the list as a Hybrid Launcher install (what to start, from the store's own launch data).</summary>
    static void Register(OwnedGame game, DownloadPlan plan)
    {
        var s = SettingsStore.Current;
        lock (s)
        {
            s.DirectInstalls.RemoveAll(d => d.Id.Equals(game.Id, StringComparison.OrdinalIgnoreCase));
            s.DirectInstalls.Add(new DirectInstall
            {
                Id = game.Id, Store = game.Store, Name = game.Name, InstallDir = plan.InstallDir,
                Exe = plan.Exe, Args = plan.Args, WorkingDir = plan.WorkingDir, Version = plan.Version,
                Depots = plan.Depots is { Count: > 0 } dep ? new Dictionary<uint, ulong>(dep) : [],
                Size = plan.TotalBytes,
            });
        }
        SettingsStore.Save();
    }

    /// <summary>Cancels a direct download: it stops and its folder goes (only the folder Hybrid Launcher made for it).</summary>
    static async Task<string?> CancelDirectAsync(DownloadJob job)
    {
        job.CancelRequested = true;
        job.Cts?.Cancel();
        Raise();
        var folder = job.Folder;
        if (job.IsUpdate)
        {
            // An update runs in the installed game's folder: nothing is deleted. The files already updated stay (they are checked
            // again by checksum next time), only the download's own list goes; the game stays on its old build until it updates.
            // The run is waited for first: it saves the list as it stops and would write it back after the delete.
            await WaitWorkerAsync(job, TimeSpan.FromSeconds(30));
            if (folder is not null) DirectDownloader.DeleteState(folder);
            Forget(job);
            return null;
        }
        if (folder is not null && Directory.Exists(folder) && DirectDownloader.HasState(folder))
        {
            // The writers stop at their next chunk: the run is waited for (it closes its files) before deleting.
            await WaitWorkerAsync(job, TimeSpan.FromSeconds(30));
            try { await Task.Run(() => Directory.Delete(folder, recursive: true)); }
            catch (Exception ex) { Log.Warn($"Cancel {job.Name}: {ex.Message}"); return L.F("The download stopped, but its folder could not be deleted: {0}", ex.Message); }
        }
        Forget(job);
        return null;
    }

    /// <summary>Stops following a job (the install itself goes on or stops in the launcher); it does not come back by itself.</summary>
    public static void Remove(DownloadJob job)
    {
        lock (Jobs)
        {
            if (job.Direct) job.Cts?.Cancel();
            Jobs.Remove(job);
            if (job.State is not DownloadState.Done and not DownloadState.Failed) Dismissed.Add(job.Id);
        }
        Raise();
    }

    /// <summary>
    /// Cancels a download, like Steam's "Uninstall" on a game that never finished installing. Steam: Hybrid Launcher closes Steam (it keeps
    /// the download in memory and would write it back), deletes the download (its manifest, the downloading and temp folders and
    /// the partial game folder), then starts Steam again in the background. A job still waiting for the launcher just leaves the
    /// list. Epic and GOG keep their downloads in their own databases: their window opens to cancel it there.
    /// Returns null when done, else what to tell the user.
    /// </summary>
    public static async Task<string?> CancelAsync(DownloadJob job)
    {
        if (job.Direct) return await CancelDirectAsync(job);
        if (job.State == DownloadState.Waiting && (job.Store != GameStore.Steam || FindSteamManifest(job.Id) is null))
        {
            Forget(job);
            return null;
        }
        job.CancelRequested = true;
        Raise();
        Log.Info($"Download cancel asked: {job.Name}");
        switch (job.Store)
        {
            case GameStore.Steam:
                var error = await Task.Run(() => CancelSteam(job));
                if (error is not null)
                {
                    job.CancelRequested = false;
                    Raise();
                    return error;
                }
                Forget(job);
                var finished = Finished;
                if (finished is not null) _ui?.Post(_ => finished(), null);
                return null;
            case GameStore.Epic:
                GameLauncher.OpenUri("com.epicgames.launcher://library");
                return L.T("Epic Games opened: cancel the install from its library. Hybrid Launcher stops following it once it is gone.");
            default:
                GameLauncher.OpenUri("goggalaxy://");
                return L.T("GOG Galaxy opened: cancel the install from its downloads. Hybrid Launcher stops following it once it is gone.");
        }
    }

    /// <summary>Drops a job for good: Steam's manifest of a half-done install must not bring it back.</summary>
    static void Forget(DownloadJob job)
    {
        lock (Jobs)
        {
            Jobs.Remove(job);
            Dismissed.Add(job.Id);
        }
        Raise();
    }

    /// <summary>The library's steamapps folder and the manifest of a Steam app, if there is one.</summary>
    static (string Apps, string Acf)? FindSteamManifest(string id)
    {
        if (!id.StartsWith("steam:", StringComparison.OrdinalIgnoreCase)) return null;
        var appId = id["steam:".Length..];
        foreach (var lib in SteamScanner.Libraries())
        {
            var apps = Path.Combine(lib, "steamapps");
            var acf = Path.Combine(apps, $"appmanifest_{appId}.acf");
            if (File.Exists(acf)) return (apps, acf);
        }
        return null;
    }

    static string? CancelSteam(DownloadJob job)
    {
        var appId = job.Id["steam:".Length..];
        if (FindSteamManifest(job.Id) is not { } found) return null; // already gone
        VdfNode? state;
        try { state = VdfNode.Parse(File.ReadAllText(found.Acf)).Child("AppState"); }
        catch (Exception ex) { return ex.Message; }
        int.TryParse(state?["StateFlags"], out var flags);
        // An update of a game that is installed: cancelling would mean deleting the game. Steam only pauses those.
        if ((flags & 4) != 0) return L.F("{0} is installed and this is an update: pause it in Steam instead.", job.Name);
        var installDir = state?["installdir"];

        var steamExe = SteamScanner.SteamExe();
        bool running = SteamRunning();
        if (running)
        {
            if (steamExe is null) return L.T("Steam is running but steam.exe was not found: close Steam and try again.");
            try { using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(steamExe, "-shutdown") { UseShellExecute = false }); }
            catch (Exception ex) { return ex.Message; }
            var until = DateTime.UtcNow.AddSeconds(60);
            while (SteamRunning() && DateTime.UtcNow < until) Thread.Sleep(500);
            if (SteamRunning()) return L.T("Steam did not close in time. Close it from its menu (Steam → Exit) and press Cancel again.");
            Thread.Sleep(800); // let it release the last files
        }

        string? failed = null;
        void Delete(string path, bool folder)
        {
            try
            {
                if (folder && Directory.Exists(path)) Directory.Delete(path, recursive: true);
                else if (!folder && File.Exists(path)) File.Delete(path);
            }
            catch (Exception ex) { failed ??= ex.Message; Log.Warn($"Cancel {job.Name}: {path}: {ex.Message}"); }
        }
        Delete(found.Acf, folder: false);
        Delete(Path.Combine(found.Apps, "downloading", appId), folder: true);
        Delete(Path.Combine(found.Apps, "temp", appId), folder: true);
        try
        {
            foreach (var patch in Directory.GetFiles(Path.Combine(found.Apps, "downloading"), $"state_{appId}_*.patch")) Delete(patch, folder: false);
        }
        catch { }
        // The partial game folder, only when it is really this game's (a plain name under steamapps\common).
        if (!string.IsNullOrWhiteSpace(installDir) && installDir.IndexOfAny(['\\', '/', ':']) < 0 && installDir is not "." and not "..")
        {
            var common = Path.GetFullPath(Path.Combine(found.Apps, "common"));
            var dir = Path.GetFullPath(Path.Combine(common, installDir));
            if (dir.StartsWith(common + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase)) Delete(dir, folder: true);
        }

        if (running && steamExe is not null)
        {
            try { using var p = System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(steamExe, "-silent") { UseShellExecute = true }); }
            catch (Exception ex) { Log.Warn($"Steam restart: {ex.Message}"); }
        }
        Log.Info($"Download cancelled: {job.Name}" + (failed is null ? "" : $" (some files left: {failed})"));
        return File.Exists(found.Acf) ? failed ?? L.T("Steam's record of the download could not be deleted.") : null;
    }

    static bool SteamRunning() => ProcessRunning("steam");

    static bool ProcessRunning(string name)
    {
        var list = System.Diagnostics.Process.GetProcessesByName(name);
        foreach (var p in list) p.Dispose();
        return list.Length > 0;
    }

    [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);

    static bool IsAppForeground()
    {
        try
        {
            var hwnd = GetForegroundWindow();
            if (hwnd == IntPtr.Zero) return false;
            GetWindowThreadProcessId(hwnd, out var pid);
            return pid == (uint)Environment.ProcessId;
        }
        catch { return false; }
    }

    public static void ClearFinished()
    {
        lock (Jobs) Jobs.RemoveAll(j => j.State is DownloadState.Done or DownloadState.Failed);
        Raise();
    }

    /// <summary>The job of a game still being installed (waiting, downloading or paused), if any.</summary>
    public static DownloadJob? Active(string id)
    {
        var j = Find(id);
        return j is { State: DownloadState.Waiting or DownloadState.Downloading or DownloadState.Paused } ? j : null;
    }

    /// <summary>Starts watching (Steam downloads begun in Steam itself show up too).</summary>
    public static void Watch()
    {
        _ui ??= SynchronizationContext.Current;
        EnsureTimer();
    }

    static void Raise()
    {
        if (_ui is null) Changed?.Invoke();
        else _ui.Post(_ => { try { Changed?.Invoke(); } catch (Exception ex) { Log.Error("Downloads event", ex); } }, null);
    }

    static void EnsureTimer()
    {
        // Every second, as Steam's downloads page: the bars and figures move smoothly. The launchers' files are read every other tick.
        lock (Jobs) _timer ??= new Timer(_ => Tick(), null, TimeSpan.FromMilliseconds(300), TimeSpan.FromSeconds(1));
    }

    static int _ticks;

    static void Tick()
    {
        if (Interlocked.Exchange(ref _busy, 1) == 1) return;
        try
        {
            bool launchers = _ticks++ % 2 == 0;
            bool changed = launchers && SteamTick();
            List<DownloadJob> jobs;
            lock (Jobs) jobs = Jobs.Where(j => j.State is DownloadState.Waiting or DownloadState.Downloading or DownloadState.Paused).ToList();
            foreach (var j in jobs)
            {
                if (j.IsSample) { SampleTick(j); continue; }
                if (j.Direct)
                {
                    // Followed by its own download task; the speed is measured here, once a second, from the bytes written.
                    if (j.State == DownloadState.Downloading) MeasureDirect(j);
                    continue;
                }
                if (!launchers)
                {
                    // Track foreground focus every second so returning from a cancelled Steam/Epic install dialog is caught promptly.
                    if (j.State == DownloadState.Waiting && !j.ConfirmedInLauncher && j.Store is GameStore.Steam or GameStore.Epic)
                    {
                        if (!IsAppForeground()) { j.LauncherFocused = true; j.ReturnedAt = null; }
                        else if (j.LauncherFocused && j.ReturnedAt is null) j.ReturnedAt = DateTime.UtcNow;
                    }
                    continue;
                }
                if (j.Store == GameStore.Epic) changed |= EpicTick(j);
                else if (j.Store == GameStore.Gog && j.Folder is not null) changed |= FolderTick(j);
                // Listed as installed (and not still downloading): done.
                if (j.Store != GameStore.Steam && IsInstalled(j.Id))
                {
                    j.State = DownloadState.Done;
                    j.Speed = 0;
                    if (j.Total > 0) j.Done = j.Total;
                    changed = true;
                    Log.Info($"Download done: {j.Name}");
                    RaiseInstalled(j);
                    var done = Finished;
                    if (done is not null) _ui?.Post(_ => done(), null);
                }
                // External launcher confirm/cancel detection:
                //  • Steam / Epic (pending manifest readable on disk):
                //    1. User switched to the launcher and came back to Hybrid Launcher, and 10 s later still no manifest appeared.
                //    2. Overall timeout (90 s if launcher was already running, 3 min if it had to cold-start).
                //  • GOG Galaxy (no readable pending manifest): conservative 15 min timeout.
                else if (j.State == DownloadState.Waiting && !j.ConfirmedInLauncher)
                {
                    bool detectable = j.Store is GameStore.Steam or GameStore.Epic;
                    if (detectable)
                    {
                        if (!IsAppForeground()) { j.LauncherFocused = true; j.ReturnedAt = null; }
                        else if (j.LauncherFocused && j.ReturnedAt is null) j.ReturnedAt = DateTime.UtcNow;
                    }
                    var maxWait = detectable
                        ? (j.LauncherWasRunning ? TimeSpan.FromSeconds(90) : TimeSpan.FromMinutes(3))
                        : TimeSpan.FromMinutes(15);
                    bool returnedWithoutConfirm = detectable && j.ReturnedAt is { } ret && DateTime.UtcNow - ret >= TimeSpan.FromSeconds(10);
                    bool timedOut = DateTime.Now - j.StartedAt > maxWait;
                    if (returnedWithoutConfirm || timedOut)
                    {
                        j.NotConfirmed = true;
                        j.State = DownloadState.Failed;
                        j.Speed = 0;
                        j.NetSpeed = 0;
                        changed = true;
                        Log.Info($"Download not confirmed in {j.Store} ({(returnedWithoutConfirm ? "returned to app" : "timed out")}): {j.Name}");
                    }
                }
            }
            List<DownloadJob> live;
            lock (Jobs) live = Jobs.Where(j => j.State is DownloadState.Downloading or DownloadState.Paused or DownloadState.Waiting).ToList();
            foreach (var j in live) Sample(j);
            if (changed || live.Count > 0) Raise();
        }
        catch (Exception ex) { Log.Warn($"Downloads: {ex.Message}"); }
        finally { Interlocked.Exchange(ref _busy, 0); }
    }

    /// <summary>
    /// Speed from the bytes the launcher reports. Launchers write their numbers every few seconds or less often (Steam's app
    /// manifest: tens of seconds), not at every check: the speed is measured between two changes (not between two checks, which
    /// would read 0 in between) and only falls once nothing moved for well over the launcher's own gap between writes.
    /// <paramref name="wasDownloading"/>: the job was downloading at the last check; bytes that moved after a pause are a new
    /// starting point, not a slow rate. Issue 10 (2.1.3): Steam wrote its numbers less often than every 30 s, and every write
    /// was taken for a restart after a pause, so speed, peak and time left stayed empty for a whole Steam download.
    /// </summary>
    internal static void Measure(DownloadJob j, long bytes, bool wasDownloading = true, DateTime? at = null)
    {
        var now = at ?? DateTime.UtcNow;
        // First reading, a restarted download, or one that comes back from a pause: a new starting point, not a slow rate.
        if (j.LastBytes < 0 || bytes < j.LastBytes || bytes > j.LastBytes && !wasDownloading)
        {
            j.LastBytes = bytes;
            j.LastAt = j.LastMoved = now;
            return;
        }
        if (bytes > j.LastBytes && now > j.LastAt)
        {
            double gap = (now - j.LastAt).TotalSeconds;
            double rate = (bytes - j.LastBytes) / gap;
            // Smoothed, so the number does not jump at every write.
            j.Speed = j.Speed <= 0 ? rate : j.Speed * 0.55 + rate * 0.45;
            j.WriteEvery = j.WriteEvery <= 0 ? gap : j.WriteEvery * 0.7 + gap * 0.3;
            j.LastBytes = bytes;
            j.LastAt = j.LastMoved = now;
        }
        else if ((now - j.LastMoved).TotalSeconds > Math.Max(20, j.WriteEvery * 2.5)) j.Speed *= 0.5;
        if (j.Speed < 1024) j.Speed = j.Speed < 1 ? 0 : j.Speed;
        j.Peak = Math.Max(j.Peak, j.Speed);
    }

    /// <summary>A direct download's speed: the bytes written since the last tick, smoothed over a few seconds.</summary>
    static void MeasureDirect(DownloadJob j)
    {
        var now = DateTime.UtcNow;
        long bytes = j.Done;
        if (j.LastBytes < 0 || bytes < j.LastBytes)
        {
            j.LastBytes = bytes;
            j.LastAt = now;
            return;
        }
        double seconds = (now - j.LastAt).TotalSeconds;
        if (seconds < 0.5) return;
        double rate = (bytes - j.LastBytes) / seconds;
        j.Speed = j.Speed <= 0 ? rate : j.Speed * 0.6 + rate * 0.4;
        if (j.Speed < 1024) j.Speed = 0;
        j.LastBytes = bytes;
        j.LastAt = now;
        j.Peak = Math.Max(j.Peak, j.Speed);
    }

    /// <summary>The samples the speed graph draws: one a second, the last five minutes.</summary>
    public const int HistorySpan = 300;

    /// <summary>
    /// Self-test only (HL_SAMPLE_DOWNLOADS=1): one download in progress, one queued, one paused and one finished, so the
    /// Downloads tab can be looked at and its graph watched moving without downloading anything.
    /// </summary>
    public static void AddSamples()
    {
        static string Art(string app) => $"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{app}/library_600x900.jpg";
        var now = new DownloadJob { Store = GameStore.Steam, Id = "steam:1174180", Name = "Red Dead Redemption 2", Cover = Art("1174180"), State = DownloadState.Downloading, Total = 121L << 30, Done = 40L << 30, Direct = true, IsSample = true, Folder = @"D:\Games\Red Dead Redemption 2" };
        for (int i = 0; i < 120; i++) now.History.Add((38 + 12 * Math.Sin(i / 7.0) + 6 * Math.Sin(i / 2.3)) * (1 << 20));
        now.Speed = now.History[^1];
        now.Peak = now.History.Max();
        lock (Jobs)
        {
            Jobs.Add(now);
            Jobs.Add(new DownloadJob { Store = GameStore.Steam, Id = "steam:1245620", Name = "ELDEN RING", Cover = Art("1245620"), State = DownloadState.Waiting, Queued = true, Total = 49L << 30, Direct = true, IsSample = true });
            Jobs.Add(new DownloadJob { Store = GameStore.Steam, Id = "steam:2215430", Name = "Ghost of Tsushima", Cover = Art("2215430"), State = DownloadState.Paused, Total = 75L << 30, Done = 26L << 30, Direct = true, IsSample = true });
            Jobs.Add(new DownloadJob { Store = GameStore.Steam, Id = "steam:1145350", Name = "Hades II", Cover = Art("1145350"), State = DownloadState.Done, Total = 10L << 30, Done = 10L << 30, Direct = true, IsSample = true });
        }
        Watch();
        Raise();
    }

    /// <summary>Self-test only: a pretend update of an installed game, moving like a real one (2.1.4 pictures of the update states).</summary>
    public static DownloadJob AddSampleUpdate(GameStore store, string id, string name, string? cover, bool update = true)
    {
        var job = new DownloadJob { Store = store, Id = id, Name = name, Cover = cover, State = DownloadState.Downloading, Total = update ? 3L << 30 : 58L << 30, Done = update ? 1L << 30 : 21L << 30, Direct = true, IsSample = true, IsUpdate = update };
        for (int i = 0; i < 60; i++) job.History.Add((30 + 10 * Math.Sin(i / 5.0)) * (1 << 20));
        job.Speed = job.History[^1];
        job.Peak = job.History.Max();
        lock (Jobs)
        {
            Jobs.RemoveAll(j => j.Id.Equals(id, StringComparison.OrdinalIgnoreCase));
            Jobs.Add(job);
        }
        Watch();
        Raise();
        return job;
    }

    /// <summary>Self-test only: a pretend job ends.</summary>
    public static void FinishSample(DownloadJob job)
    {
        job.State = DownloadState.Done;
        job.Done = job.Total;
        job.Speed = 0;
        Raise();
    }

    static void SampleTick(DownloadJob j)
    {
        if (j.State != DownloadState.Downloading) return;
        double t = Environment.TickCount64 / 1000.0;
        j.Speed = (40 + 12 * Math.Sin(t / 7.0) + 6 * Math.Sin(t / 2.3)) * (1 << 20);
        j.Peak = Math.Max(j.Peak, j.Speed);
        j.Done = Math.Min(j.Total, j.Done + (long)j.Speed);
    }

    static void Sample(DownloadJob j)
    {
        lock (j.History)
        {
            j.History.Add(j.State == DownloadState.Downloading ? j.Speed : 0);
            if (j.History.Count > HistorySpan) j.History.RemoveAt(0);
        }
    }

    // ---------- Steam ----------

    static readonly System.Text.RegularExpressions.Regex RxLogStart = new(
        @"^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] AppID (\d+) update started : download (\d+)/(\d+)",
        System.Text.RegularExpressions.RegexOptions.Compiled);
    static readonly System.Text.RegularExpressions.Regex RxLogRate = new(
        @"^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2})\] Current download rate: ([\d.]+) Mbps",
        System.Text.RegularExpressions.RegexOptions.Compiled);

    /// <summary>
    /// Reads Steam's own logs\content_log.txt (last 512 KB, non-locking) to recover the exact live download rate,
    /// peak, and integrated downloaded bytes — because Steam does not flush appmanifest_*.acf during an active download.
    /// </summary>
    static (long Done, long Total, double RateBps, double PeakBps)? ReadSteamContentLog(string steamRoot, string appId, bool isDownloading)
    {
        var logPath = Path.Combine(steamRoot, "logs", "content_log.txt");
        if (!File.Exists(logPath)) return null;
        try
        {
            string text;
            using (var fs = new FileStream(logPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete))
            {
                const int TailBytes = 512 * 1024;
                if (fs.Length > TailBytes) fs.Seek(-TailBytes, SeekOrigin.End);
                using var sr = new StreamReader(fs, System.Text.Encoding.UTF8, detectEncodingFromByteOrderMarks: false);
                text = sr.ReadToEnd();
            }
            var lines = text.Split('\n');
            int startIdx = -1;
            DateTime startTime = default;
            long startBytes = 0, totalBytes = 0;
            for (int i = lines.Length - 1; i >= 0; i--)
            {
                var m = RxLogStart.Match(lines[i].TrimEnd('\r'));
                if (!m.Success) continue;
                if (m.Groups[2].Value != appId) continue;
                if (DateTime.TryParseExact(m.Groups[1].Value, "yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out startTime)
                    && long.TryParse(m.Groups[3].Value, out startBytes)
                    && long.TryParse(m.Groups[4].Value, out totalBytes))
                {
                    startIdx = i;
                    break;
                }
            }
            if (startIdx < 0) return null;

            double done = startBytes;
            DateTime prevT = startTime;
            double lastRateBps = 0, peakBps = 0;
            for (int i = startIdx + 1; i < lines.Length; i++)
            {
                var line = lines[i].TrimEnd('\r');
                var ms = RxLogStart.Match(line);
                if (ms.Success && ms.Groups[2].Value != appId) break;
                var mr = RxLogRate.Match(line);
                if (!mr.Success) continue;
                if (!DateTime.TryParseExact(mr.Groups[1].Value, "yyyy-MM-dd HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.None, out var t)) continue;
                if (!double.TryParse(mr.Groups[2].Value, System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out var mbps)) continue;
                double bps = mbps * 1_000_000.0 / 8.0;
                double dt = (t - prevT).TotalSeconds;
                if (dt > 0 && dt < 300) done += bps * dt;
                prevT = t;
                lastRateBps = bps;
                if (bps > peakBps) peakBps = bps;
            }
            if (isDownloading && lastRateBps > 0)
            {
                double nowDt = (DateTime.Now - prevT).TotalSeconds;
                if (nowDt > 0 && nowDt < 120) done += lastRateBps * nowDt;
            }
            return ((long)done, totalBytes, isDownloading ? lastRateBps : 0, peakBps);
        }
        catch { return null; }
    }

    /// <summary>Every appmanifest that is not fully installed is a download (started in Hybrid Launcher or in Steam).</summary>
    static bool SteamTick()
    {
        bool changed = false;
        var libs = SteamScanner.Libraries();
        string? steamRoot = libs.FirstOrDefault();
        var seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (var lib in libs)
        {
            var apps = Path.Combine(lib, "steamapps");
            string[] files;
            try { files = Directory.GetFiles(apps, "appmanifest_*.acf"); } catch { continue; }
            foreach (var acf in files)
            {
                VdfNode? state;
                try { state = VdfNode.Parse(File.ReadAllText(acf)).Child("AppState"); } catch { continue; }
                if (state?["appid"] is not { } appId) continue;
                int.TryParse(state["StateFlags"], out var flags);
                long.TryParse(state["BytesToDownload"], out var total);
                long.TryParse(state["BytesDownloaded"], out var done);
                long.TryParse(state["BytesToStage"], out var toStage);
                long.TryParse(state["BytesStaged"], out var staged);
                if (toStage > 0 && toStage == total && staged > done) done = Math.Min(total, staged);
                var id = $"steam:{appId}";
                bool complete = (flags & 4) != 0 && (flags & 1024) == 0 && (total == 0 || done >= total);
                var job = Find(id);
                if (job is { Direct: true }) continue;
                if (complete)
                {
                    if (job is { State: not DownloadState.Done })
                    {
                        job.State = DownloadState.Done;
                        job.Speed = 0;
                        job.NetSpeed = 0;
                        job.Done = job.Total = Math.Max(job.Total, total);
                        changed = true;
                        Log.Info($"Download done: {job.Name}");
                        RaiseInstalled(job);
                        var finished = Finished;
                        if (finished is not null) _ui?.Post(_ => finished(), null);
                    }
                    continue;
                }
                // An update of an installed game is not a "download" unless Hybrid Launcher asked for it; one removed from the list stays away.
                if (job is null && ((flags & 4) != 0 || Dismissed.Contains(id))) continue;
                if (job is null)
                {
                    job = new DownloadJob { Store = GameStore.Steam, Id = id, Name = state["name"] ?? id, State = DownloadState.Waiting,
                        Cover = $"https://shared.fastly.steamstatic.com/store_item_assets/steam/apps/{appId}/library_600x900.jpg" };
                    lock (Jobs) Jobs.Add(job);
                }
                seen.Add(id);
                job.ConfirmedInLauncher = true;
                job.NotConfirmed = false;
                if (state["installdir"] is { } dir) job.Folder = Path.Combine(apps, "common", dir);
                var before = (job.State, job.Done, job.Total);
                bool isDownloading = (flags & 1024) != 0;
                job.State = isDownloading ? DownloadState.Downloading : total > 0 ? DownloadState.Paused : DownloadState.Waiting;
                job.Total = total;

                // Authoritative live progress & rate from Steam's own logs\content_log.txt (appmanifest_*.acf is not flushed mid-download).
                if (steamRoot is not null && ReadSteamContentLog(steamRoot, appId, isDownloading) is { } log)
                {
                    if (log.Total > job.Total) job.Total = log.Total;
                    long estDone = Math.Max(done, log.Done);
                    job.Done = job.Total > 0 ? Math.Min(job.Total - 1, estDone) : estDone;
                    job.Speed = isDownloading ? log.RateBps : 0;
                    job.NetSpeed = isDownloading ? log.RateBps : 0;
                    if (log.PeakBps > job.Peak) job.Peak = log.PeakBps;
                }
                else
                {
                    Measure(job, done, wasDownloading: job.State == DownloadState.Downloading);
                    job.Done = Math.Max(done, job.Done);
                    if (!isDownloading) { job.Speed = 0; job.NetSpeed = 0; }
                }
                changed |= before != (job.State, job.Done, job.Total) || job.Speed > 0;
            }
        }
        // A Steam download whose manifest went away was cancelled in Steam.
        List<DownloadJob> gone;
        lock (Jobs) gone = Jobs.Where(j => j.Store == GameStore.Steam && !j.Direct && j.State is DownloadState.Downloading or DownloadState.Paused or DownloadState.Waiting
            && !seen.Contains(j.Id) && (j.ConfirmedInLauncher || j.State != DownloadState.Waiting || j.CancelRequested)).ToList();
        foreach (var j in gone)
        {
            j.CancelRequested = true;
            j.State = DownloadState.Failed;
            j.Speed = 0;
            j.NetSpeed = 0;
            changed = true;
        }
        return changed;
    }

    // ---------- Epic ----------

    /// <summary>Epic writes the install's manifest under Manifests\Pending while it downloads: its folder and size give the progress.</summary>
    static bool EpicTick(DownloadJob j)
    {
        var appName = j.Id["epic:".Length..];
        var dir = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.CommonApplicationData), "Epic", "EpicGamesLauncher", "Data", "Manifests", "Pending");
        bool pendingFound = false;
        try
        {
            if (Directory.Exists(dir))
                foreach (var item in Directory.GetFiles(dir, "*.item"))
                {
                    using var doc = JsonDocument.Parse(File.ReadAllText(item));
                    var r = doc.RootElement;
                    if (!(r.TryGetProperty("AppName", out var a) && a.GetString() == appName)) continue;
                    pendingFound = true;
                    j.ConfirmedInLauncher = true;
                    j.NotConfirmed = false;
                    if (r.TryGetProperty("InstallLocation", out var loc)) j.Folder = loc.GetString();
                    if (r.TryGetProperty("InstallSize", out var size) && size.TryGetInt64(out var bytes)) j.Total = bytes;
                }
        }
        catch (Exception ex) { Log.Warn($"Epic pending manifest: {ex.Message}"); }
        if (j.ConfirmedInLauncher && !pendingFound && !IsInstalled(j.Id))
        {
            j.CancelRequested = true;
            j.State = DownloadState.Failed;
            j.Speed = 0;
            j.NetSpeed = 0;
            return true;
        }
        return j.Folder is not null && FolderTick(j);
    }

    /// <summary>The install folder's size on disk as the progress (launchers that keep no readable numbers).</summary>
    static bool FolderTick(DownloadJob j)
    {
        if (j.Folder is null || !Directory.Exists(j.Folder)) return false;
        // Walking a big folder costs: every 6 s is enough for a progress bar.
        if (DateTime.UtcNow - j.LastWalk < TimeSpan.FromSeconds(6)) return false;
        j.LastWalk = DateTime.UtcNow;
        long bytes = DiskUsage.FolderSize(j.Folder, CancellationToken.None);
        Measure(j, bytes, wasDownloading: j.State == DownloadState.Downloading);
        bool moved = bytes != j.Done;
        j.Done = bytes;
        j.State = moved || j.Speed > 1024 ? DownloadState.Downloading : j.State == DownloadState.Waiting ? DownloadState.Waiting : DownloadState.Paused;
        if (j.State != DownloadState.Downloading) j.Speed = 0;
        return true;
    }
}
