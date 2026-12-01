using System.Diagnostics;
using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Detection;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// Host-side filesystem enumeration and local game addition for Big Picture's "Add Game" picker overlay.
/// Commands: bp.picker.roots, bp.picker.list, bp.picker.addGame, bp.picker.browseNative.
/// </summary>
internal static class AddGameFeed
{
    public static void Register()
    {
        WebBridge.On("bp.picker.roots", _ => RootsAsync());
        WebBridge.On("bp.picker.list", a => ListAsync(WebBridge.Str(a, "path")));
        WebBridge.On("bp.picker.addGame", a => AddGameAsync(WebBridge.Str(a, "path")));
        WebBridge.On("bp.picker.browseNative", _ => BrowseNativeAsync());
    }

    static Task<JsonNode?> RootsAsync() => Task.Run<JsonNode?>(() =>
    {
        var shortcuts = new JsonArray();
        var profile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        var desktop = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory);
        if (string.IsNullOrWhiteSpace(desktop) && !string.IsNullOrWhiteSpace(profile))
            desktop = Path.Combine(profile, "Desktop");

        var candidates = new (string Name, string Path)[]
        {
            ("Games", string.IsNullOrWhiteSpace(profile) ? "" : Path.Combine(profile, "Games")),
            ("Downloads", string.IsNullOrWhiteSpace(profile) ? "" : Path.Combine(profile, "Downloads")),
            ("Desktop", desktop),
        };

        foreach (var (name, path) in candidates)
        {
            if (string.IsNullOrWhiteSpace(path)) continue;
            try
            {
                if (!Directory.Exists(path)) continue;
                shortcuts.Add((JsonNode)new JsonObject
                {
                    ["name"] = name,
                    ["path"] = Path.GetFullPath(path),
                    ["kind"] = "shortcut",
                });
            }
            catch (Exception ex)
            {
                Log.Warn($"AddGame picker: skipped shortcut {name}: {ex.Message}");
            }
        }

        var drives = new JsonArray();
        DriveInfo[] allDrives;
        try
        {
            allDrives = DriveInfo.GetDrives();
        }
        catch (Exception ex)
        {
            Log.Warn($"AddGame picker: could not enumerate drives: {ex.Message}");
            allDrives = [];
        }

        foreach (var d in allDrives)
        {
            try
            {
                if (d.DriveType is not (DriveType.Fixed or DriveType.Removable)) continue;
                if (!d.IsReady)
                {
                    Log.Warn($"AddGame picker: skipped offline drive {d.Name}");
                    continue;
                }
                var letter = d.Name.TrimEnd('\\');
                var vol = d.VolumeLabel?.Trim() ?? "";
                var fallbackLabel = d.DriveType == DriveType.Removable ? L.T("Removable Disk") : L.T("Local Disk");
                var displayName = vol.Length > 0 ? $"{vol} ({letter})" : $"{fallbackLabel} ({letter})";
                var detail = FormatDriveSpace(d.AvailableFreeSpace, d.TotalSize);
                drives.Add((JsonNode)new JsonObject
                {
                    ["name"] = displayName,
                    ["label"] = vol,
                    ["letter"] = letter,
                    ["path"] = d.RootDirectory.FullName,
                    ["detail"] = detail,
                    ["kind"] = "drive",
                });
            }
            catch (Exception ex)
            {
                Log.Warn($"AddGame picker: skipped drive {d.Name}: {ex.Message}");
            }
        }

        return new JsonObject
        {
            ["shortcuts"] = shortcuts,
            ["drives"] = drives,
        };
    });

    static Task<JsonNode?> ListAsync(string rawPath) => Task.Run<JsonNode?>(() =>
    {
        if (string.IsNullOrWhiteSpace(rawPath))
        {
            return new JsonObject
            {
                ["path"] = "",
                ["parent"] = null,
                ["entries"] = new JsonArray(),
                ["error"] = null,
            };
        }

        string full;
        try
        {
            full = Path.GetFullPath(rawPath);
        }
        catch (Exception ex)
        {
            Log.Warn($"AddGame picker: invalid path \"{rawPath}\": {ex.Message}");
            return new JsonObject
            {
                ["path"] = rawPath,
                ["parent"] = null,
                ["entries"] = new JsonArray(),
                ["error"] = "This path could not be opened.",
            };
        }

        var root = Path.GetPathRoot(full);
        string? parent = null;
        if (!string.IsNullOrEmpty(root) &&
            !string.Equals(full.TrimEnd('\\'), root.TrimEnd('\\'), StringComparison.OrdinalIgnoreCase))
        {
            parent = Directory.GetParent(full.TrimEnd('\\'))?.FullName;
        }

        try
        {
            if (!Directory.Exists(full))
            {
                Log.Warn($"AddGame picker: folder unavailable \"{full}\"");
                return new JsonObject
                {
                    ["path"] = full,
                    ["parent"] = parent,
                    ["entries"] = new JsonArray(),
                    ["error"] = "This folder is unavailable or offline.",
                };
            }

            var opts = new EnumerationOptions
            {
                IgnoreInaccessible = true,
                AttributesToSkip = FileAttributes.System,
                RecurseSubdirectories = false,
                ReturnSpecialDirectories = false,
            };

            var dirs = Directory.EnumerateDirectories(full, "*", opts)
                .Select(p => (Name: Path.GetFileName(p), Path: p))
                .Where(x => !string.IsNullOrEmpty(x.Name))
                .OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var exes = Directory.EnumerateFiles(full, "*.exe", opts)
                .Select(p => (Name: Path.GetFileName(p), Path: p))
                .Where(x => !string.IsNullOrEmpty(x.Name))
                .OrderBy(x => x.Name, StringComparer.OrdinalIgnoreCase)
                .ToList();

            var entries = new JsonArray();
            foreach (var d in dirs)
            {
                entries.Add((JsonNode)new JsonObject
                {
                    ["name"] = d.Name,
                    ["path"] = d.Path,
                    ["kind"] = "dir",
                });
            }
            foreach (var f in exes)
            {
                entries.Add((JsonNode)new JsonObject
                {
                    ["name"] = f.Name,
                    ["path"] = f.Path,
                    ["kind"] = "exe",
                });
            }

            return new JsonObject
            {
                ["path"] = full,
                ["parent"] = parent,
                ["entries"] = entries,
                ["error"] = null,
            };
        }
        catch (Exception ex)
        {
            Log.Warn($"AddGame picker: unreadable folder \"{full}\": {ex.Message}");
            return new JsonObject
            {
                ["path"] = full,
                ["parent"] = parent,
                ["entries"] = new JsonArray(),
                ["error"] = "This folder cannot be read.",
            };
        }
    });

    static async Task<JsonNode?> BrowseNativeAsync()
    {
        try
        {
            var exe = await Pickers.PickExeAsync(App.Window);
            if (string.IsNullOrWhiteSpace(exe))
            {
                return new JsonObject
                {
                    ["ok"] = true,
                    ["cancelled"] = true,
                };
            }
            var res = await AddGameAsync(exe) as JsonObject ?? new JsonObject { ["ok"] = false };
            res["cancelled"] = false;
            return res;
        }
        catch (Exception ex)
        {
            Log.Warn($"AddGame picker: Windows file dialog failed: {ex.Message}");
            return new JsonObject
            {
                ["ok"] = false,
                ["cancelled"] = false,
                ["error"] = ex.Message,
            };
        }
    }

    static async Task<JsonNode?> AddGameAsync(string rawPath)
    {
        try
        {
            if (string.IsNullOrWhiteSpace(rawPath))
            {
                Log.Warn("AddGame picker: empty executable path");
                return new JsonObject { ["ok"] = false, ["error"] = "No executable selected." };
            }

            var full = Path.GetFullPath(rawPath);
            if (!full.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) || !File.Exists(full))
            {
                Log.Warn($"AddGame picker: executable not found \"{full}\"");
                return new JsonObject { ["ok"] = false, ["error"] = "Selected executable does not exist." };
            }

            var displayName = await Task.Run(() => DisplayNameFromExe(full));
            var id = GameScanner.CustomId(full);

            var existing = AppState.Settings.CustomGames.FirstOrDefault(c =>
                !string.IsNullOrWhiteSpace(c.ExePath) &&
                string.Equals(GameScanner.CustomId(c.ExePath), id, StringComparison.OrdinalIgnoreCase));

            if (existing is null)
                AppState.Settings.CustomGames.Add(new CustomGame { ExePath = full, Name = displayName });
            else if (string.IsNullOrWhiteSpace(existing.Name))
                existing.Name = displayName;

            AppState.Settings.HiddenGames.Remove(id);
            AppState.Settings.LastGameId = id;
            SettingsStore.Save();

            Log.Info($"AddGame: added \"{displayName}\" ({full})");

            await AppState.RescanAsync();
            LibraryFeed.Push(force: true);
            ShellFeed.Push(force: true);

            return new JsonObject
            {
                ["ok"] = true,
                ["id"] = id,
                ["title"] = displayName,
                ["path"] = full,
            };
        }
        catch (Exception ex)
        {
            Log.Warn($"AddGame picker: failed to add \"{rawPath}\": {ex.Message}");
            return new JsonObject
            {
                ["ok"] = false,
                ["error"] = ex.Message,
            };
        }
    }

    /// <summary>Display name from the executable's FileDescription when available, else filename without extension.</summary>
    static string DisplayNameFromExe(string exePath)
    {
        try
        {
            var desc = FileVersionInfo.GetVersionInfo(exePath).FileDescription?.Trim();
            if (!string.IsNullOrWhiteSpace(desc)) return desc;
        }
        catch { }
        return Path.GetFileNameWithoutExtension(exePath);
    }

    static string FormatDriveSpace(long freeBytes, long totalBytes)
    {
        if (totalBytes <= 0) return "";
        return $"{FormatBytes(freeBytes)} free of {FormatBytes(totalBytes)}";
    }

    static string FormatBytes(long bytes)
    {
        const double gb = 1024d * 1024d * 1024d;
        const double tb = gb * 1024d;
        if (bytes >= tb) return $"{bytes / tb:0.#} TB";
        if (bytes >= gb) return $"{bytes / gb:0.#} GB";
        return $"{bytes / (1024d * 1024d):0} MB";
    }
}
