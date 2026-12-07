namespace HybridLauncher.Core;

/// <summary>App identity and the folders it owns. Everything the app writes outside game folders lives under <see cref="DataRoot"/>.</summary>
public static class AppInfo
{
    public const string Name = "Hybrid Launcher";
    /// <summary>The exe's name and the data folder's: no spaces.</summary>
    public const string FileName = "HybridLauncher";
    public const string UserAgent = "HybridLauncher/1.0";
    /// <summary>The GitHub repository: source, documentation and the releases the app updates itself from.</summary>
    public const string Repository = "LorenzoKy/Hybrid-Launcher";

    /// <summary>
    /// The app's name before 0.25. Read only to carry a user's data over: the old data folder, sign-ins encrypted under the
    /// old name, and cloud saves kept in the old folder name.
    /// </summary>
    public const string LegacyName = "Venom";

    /// <summary>
    /// The app's name from 0.25 to 1.0, before it became Hybrid Launcher: its data folder, the name its sign-ins were encrypted
    /// under, and the "hgl" prefix of its files. Read only to carry a user's data over, as with <see cref="LegacyName"/>.
    /// </summary>
    public const string PreviousName = "Hybrid Game Launcher";
    public const string PreviousFileName = "HybridGameLauncher";
    public const string PreviousShort = "hgl";

    static string? _dataRoot;

    /// <summary>A separate data folder (HL_DATA): a test instance, which must leave the user's own setup (start with Windows) alone.</summary>
    /// <summary>
    /// A copy started by the agents' test scripts (they set HL_MUTE_SOUNDS=1) or for a test (--selftest, HL_SELFTEST_ONLY,
    /// HL_PERF, HL_DEMO, HL_SHOTS). It never starts the user's real games (GameLauncher). A test build the user opens himself
    /// is not one.
    /// </summary>
    public static bool AgentTest { get; } = Environment.GetEnvironmentVariable("HL_MUTE_SOUNDS") == "1"
        || Environment.GetCommandLineArgs().Any(a => a.Equals("--selftest", StringComparison.OrdinalIgnoreCase))
        || new[] { "HL_SELFTEST_ONLY", "HL_PERF", "HL_DEMO", "HL_SHOTS" }.Any(v => !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable(v)));

    public static bool SeparateData { get { _ = DataRoot; return !string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HL_DATA")); } }

    /// <summary>
    /// A test instance that nobody gave a data folder (2.1.3): a dev build started from inside src\bin of a source checkout,
    /// or any build started for an automated/agent test (HL_MUTE_SOUNDS=1, --selftest, HL_SELFTEST_ONLY, HL_PERF, HL_DEMO,
    /// HL_SHOTS). It gets %TEMP%\HybridLauncher-test through HL_DATA instead of the user's real settings.
    /// Published release candidates under dist\ opened personally by the user (without test flags/env vars) use the real
    /// %LOCALAPPDATA%\HybridLauncher folder just like a downloaded release.
    /// HL_REAL_DATA=1 (3.0.0-rc.4) gets a fresh throw-away copy (%TEMP%\HybridLauncher-realcopy) so automated tests can
    /// inspect real library data without ever writing to the real folder.
    /// </summary>
    static void GuardTestInstance()
    {
        if (!string.IsNullOrWhiteSpace(Environment.GetEnvironmentVariable("HL_DATA"))) return;
        var realRoot = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), FileName);
        if (Environment.GetEnvironmentVariable("HL_REAL_DATA") == "1")
        {
            var copy = Path.Combine(Path.GetTempPath(), FileName + "-realcopy");
            try { CopyRealData(realRoot, copy); } catch { }
            Environment.SetEnvironmentVariable("HL_DATA", copy);
            return;
        }
        bool cliTest = AgentTest;
        bool test = cliTest;
        if (!test)
            try
            {
                var baseFull = Path.GetFullPath(AppContext.BaseDirectory);
                for (var dir = new DirectoryInfo(baseFull); dir is not null; dir = dir.Parent)
                {
                    if (Directory.Exists(Path.Combine(dir.FullName, ".git")) && Directory.Exists(Path.Combine(dir.FullName, "src", "HybridLauncher")))
                    {
                        // Published RC builds under <repo>\dist\ opened interactively by the user use the real data folder;
                        // dev builds under src\ (bin\) always stay isolated in %TEMP%\HybridLauncher-test.
                        var distRoot = Path.GetFullPath(Path.Combine(dir.FullName, "dist")) + Path.DirectorySeparatorChar;
                        test = !baseFull.StartsWith(distRoot, StringComparison.OrdinalIgnoreCase);
                        break;
                    }
                }
            }
            catch { }
        if (!test) return;
        var scratch = Path.Combine(Path.GetTempPath(), FileName + "-test");
        try
        {
            // The GitHub sign-in only, so update checks do not run into the anonymous hourly limit.
            var gh = Path.Combine(realRoot, "accounts", "github.bin");
            var dst = Path.Combine(scratch, "accounts", "github.bin");
            if (File.Exists(gh) && !File.Exists(dst)) { Directory.CreateDirectory(Path.GetDirectoryName(dst)!); File.Copy(gh, dst); }
            // Keep existing bell notifications visible during interactive repo runs without touching automated test runs.
            var realNotif = Path.Combine(realRoot, "notifications.json");
            var dstNotif = Path.Combine(scratch, "notifications.json");
            if (!cliTest && File.Exists(realNotif) && !File.Exists(dstNotif)) { Directory.CreateDirectory(scratch); File.Copy(realNotif, dstNotif); }
            // Test instances run in English, maximized.
            var settings = Path.Combine(scratch, "settings.json");
            if (!File.Exists(settings)) { Directory.CreateDirectory(scratch); File.WriteAllText(settings, "{ \"Language\": \"en\", \"WindowMaximized\": true }"); }
        }
        catch { }
        Environment.SetEnvironmentVariable("HL_DATA", scratch);
    }

    /// <summary>
    /// A fresh copy of the real data folder for HL_REAL_DATA=1 runs: the settings and records at its top level plus the
    /// accounts, covers and profiles folders (caches, logs, backups and downloads stay behind). The real folder is only read.
    /// </summary>
    static void CopyRealData(string realRoot, string copy)
    {
        if (Directory.Exists(copy)) Directory.Delete(copy, recursive: true);
        Directory.CreateDirectory(copy);
        if (!Directory.Exists(realRoot)) return;
        foreach (var file in Directory.EnumerateFiles(realRoot)) File.Copy(file, Path.Combine(copy, Path.GetFileName(file)));
        foreach (var sub in new[] { "accounts", "covers", "profiles" })
        {
            var from = Path.Combine(realRoot, sub);
            if (!Directory.Exists(from)) continue;
            foreach (var file in Directory.EnumerateFiles(from, "*", SearchOption.AllDirectories))
            {
                var dest = Path.Combine(copy, sub, Path.GetRelativePath(from, file));
                Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
                File.Copy(file, dest);
            }
        }
    }

    /// <summary>%LOCALAPPDATA%\HybridLauncher, or the HL_DATA environment variable (used by tests).</summary>
    public static string DataRoot
    {
        get
        {
            if (_dataRoot is null)
            {
                GuardTestInstance();
                var overridePath = Environment.GetEnvironmentVariable("HL_DATA");
                var local = Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
                _dataRoot = string.IsNullOrWhiteSpace(overridePath) ? Path.Combine(local, FileName) : overridePath;
                if (string.IsNullOrWhiteSpace(overridePath))
                    foreach (var old in new[] { PreviousFileName, LegacyName }) MoveLegacyData(Path.Combine(local, old), _dataRoot);
                Directory.CreateDirectory(_dataRoot);
                if (!string.IsNullOrWhiteSpace(overridePath)) SeedSteamGridDbKey(Path.Combine(local, FileName), _dataRoot);
            }
            return _dataRoot;
        }
    }

    /// <summary>
    /// A test instance (its own data folder) gets the user's SteamGridDB key, and only that, read from the real settings: without
    /// it every test build's artwork picker asked for a key and showed nothing (3.0.0-rc.4: "SteamGridDB does not work any
    /// more" was this). The real settings are only read.
    /// </summary>
    static void SeedSteamGridDbKey(string realRoot, string testRoot)
    {
        try
        {
            var real = Path.Combine(realRoot, "settings.json");
            var test = Path.Combine(testRoot, "settings.json");
            if (string.Equals(Path.GetFullPath(real), Path.GetFullPath(test), StringComparison.OrdinalIgnoreCase) || !File.Exists(real)) return;
            var key = System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(real))?["SteamGridDbKey"]?.GetValue<string>();
            if (string.IsNullOrWhiteSpace(key)) return;
            var node = File.Exists(test) ? System.Text.Json.Nodes.JsonNode.Parse(File.ReadAllText(test)) as System.Text.Json.Nodes.JsonObject : new System.Text.Json.Nodes.JsonObject();
            if (node is null || node["SteamGridDbKey"]?.GetValue<string>() is { Length: > 0 }) return;
            node["SteamGridDbKey"] = key;
            File.WriteAllText(test, node.ToJsonString(new System.Text.Json.JsonSerializerOptions { WriteIndented = true }));
        }
        catch { /* a test instance without the key asks for it, as before */ }
    }

    /// <summary>
    /// The first start after a rename: the old data folder (settings, sign-ins, backups, caches) becomes the new one, so
    /// nothing has to be set up again. A move on the same disk is instant; when the old folder is held open it is copied.
    /// </summary>
    static void MoveLegacyData(string legacy, string root)
    {
        if (Directory.Exists(root) || !File.Exists(Path.Combine(legacy, "settings.json"))) return;
        try { Directory.Move(legacy, root); }
        catch (IOException)
        {
            try
            {
                foreach (var file in Directory.EnumerateFiles(legacy, "*", SearchOption.AllDirectories))
                {
                    var dest = Path.Combine(root, Path.GetRelativePath(legacy, file));
                    Directory.CreateDirectory(Path.GetDirectoryName(dest)!);
                    File.Copy(file, dest, overwrite: false);
                }
            }
            catch { /* best effort: the app starts fresh rather than not at all */ }
        }
        catch (UnauthorizedAccessException) { }
    }

    public static string SettingsFile => Path.Combine(DataRoot, "settings.json");
    public static string CacheDir => Ensure(Path.Combine(DataRoot, "cache"));
    public static string ImageCacheDir => Ensure(Path.Combine(CacheDir, "images"));
    public static string DownloadsDir => Ensure(Path.Combine(CacheDir, "downloads"));
    public static string BackupsDir => Ensure(Path.Combine(DataRoot, "backups"));
    /// <summary>Covers picked by the user for a game (Game settings → Library → Cover).</summary>
    public static string CoversDir => Ensure(Path.Combine(DataRoot, "covers"));
    public static string ProfilesDir => Ensure(Path.Combine(DataRoot, "profiles"));
    public static string LogsDir => Ensure(Path.Combine(DataRoot, "logs"));

    /// <summary>The universal ASI plugin folder: every enabled .asi in here is copied into each OptiScaler install.</summary>
    public static string AsiPluginsDir => Ensure(Path.Combine(DataRoot, "AsiPlugins"));

    /// <summary>The shared custom dll folder: one folder per entry (ffx, dlss, dlssg inside), copied into the OptiScaler installs that turn it on.</summary>
    public static string CustomDllsDir => Ensure(Path.Combine(DataRoot, "CustomDlls"));

    public static string Ensure(string dir)
    {
        Directory.CreateDirectory(dir);
        return dir;
    }
}
