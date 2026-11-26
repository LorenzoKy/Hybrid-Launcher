using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Helpers;

namespace HybridLauncher.Web;

/// <summary>
/// The user's own Big Picture menu sounds (3.0.0-rc.9). No console sounds ship with Hybrid Launcher (they belong to their
/// owners); the built-in ones are drawn by the page (bigpicture/bpAudio.ts). The user can load a folder of their own files
/// instead: each is copied to &lt;data&gt;\sounds\bigpicture\&lt;kind&gt;&lt;ext&gt; and served to the page as https://hl.files/bpsound/&lt;kind&gt;.
/// A file is matched by its name: the sound's own name ("nav.wav", "select.mp3") or the names console sound packs commonly
/// use ("Navigation", "Navigation_Enter", "Navigation_Back", "Control Center_On", ...). A sound without a file keeps the
/// built-in one.
/// </summary>
internal static class BpSounds
{
    public static readonly string[] Kinds = ["nav", "select", "back", "tab", "toggle", "qamOpen", "qamClose", "launch", "enter", "exit", "error", "notify"];
    static readonly string[] Exts = [".wav", ".mp3", ".ogg", ".m4a", ".flac"];

    /// <summary>Other names a file may carry for each sound (lower case, spaces/dashes/underscores removed).</summary>
    static readonly Dictionary<string, string> Aliases = new(StringComparer.OrdinalIgnoreCase)
    {
        ["navigation"] = "nav", ["move"] = "nav", ["hover"] = "nav", ["focus"] = "nav",
        ["navigationenter"] = "select", ["enter"] = "select", ["confirm"] = "select", ["ok"] = "select", ["accept"] = "select",
        ["navigationback"] = "back", ["cancel"] = "back",
        ["prompt"] = "tab", ["page"] = "tab", ["switch"] = "tab",
        ["promptenter"] = "launch", ["play"] = "launch", ["start"] = "launch",
        ["promptback"] = "error", ["denied"] = "error", ["fail"] = "error",
        ["controlcenteron"] = "qamOpen", ["quickmenuopen"] = "qamOpen", ["menuopen"] = "qamOpen",
        ["controlcenteroff"] = "qamClose", ["quickmenuclose"] = "qamClose", ["menuclose"] = "qamClose",
        ["trophynotification"] = "notify", ["notification"] = "notify", ["trophy"] = "notify",
        ["startup"] = "enter", ["open"] = "enter", ["shutdown"] = "exit", ["close"] = "exit",
    };

    static string Dir => Path.Combine(AppInfo.DataRoot, "sounds", "bigpicture");

    static string Norm(string name) => new string(name.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();

    /// <summary>The sound a file name stands for, or null.</summary>
    public static string? KindOf(string fileName)
    {
        var n = Norm(Path.GetFileNameWithoutExtension(fileName));
        foreach (var k in Kinds) if (Norm(k) == n) return k;
        return Aliases.TryGetValue(n, out var kind) ? kind : null;
    }

    public static string? FileOf(string kind)
    {
        if (!Kinds.Contains(kind) || !Directory.Exists(Dir)) return null;
        foreach (var ext in Exts)
        {
            var p = Path.Combine(Dir, kind + ext);
            if (File.Exists(p)) return p;
        }
        return null;
    }

    public static string Mime(string path) => Path.GetExtension(path).ToLowerInvariant() switch
    {
        ".mp3" => "audio/mpeg", ".ogg" => "audio/ogg", ".m4a" => "audio/mp4", ".flac" => "audio/flac", _ => "audio/wav",
    };

    /// <summary>{ kinds: [the sounds that have a file], stamp } for the page; stamp changes when the files do.</summary>
    public static JsonNode List()
    {
        var arr = new JsonArray();
        long stamp = 0;
        foreach (var k in Kinds)
            if (FileOf(k) is { } f)
            {
                arr.Add((JsonNode)k);
                stamp ^= File.GetLastWriteTimeUtc(f).Ticks + k.GetHashCode();
            }
        return new JsonObject { ["kinds"] = arr, ["stamp"] = stamp.ToString("x") };
    }

    /// <summary>Copies the files of a folder that match a sound; returns how many were taken.</summary>
    public static int LoadFolder(string folder)
    {
        int n = 0;
        var taken = new HashSet<string>();
        foreach (var file in Directory.EnumerateFiles(folder).OrderBy(f => f, StringComparer.OrdinalIgnoreCase))
        {
            if (!Exts.Contains(Path.GetExtension(file).ToLowerInvariant())) continue;
            if (new FileInfo(file).Length > 8 * 1024 * 1024) continue;
            if (KindOf(Path.GetFileName(file)) is not { } kind || !taken.Add(kind)) continue;
            Directory.CreateDirectory(Dir);
            foreach (var ext in Exts) TryDelete(Path.Combine(Dir, kind + ext));
            File.Copy(file, Path.Combine(Dir, kind + Path.GetExtension(file).ToLowerInvariant()), true);
            n++;
        }
        return n;
    }

    public static void Clear(string? kind)
    {
        if (!Directory.Exists(Dir)) return;
        foreach (var k in kind is { Length: > 0 } ? [kind] : Kinds)
            foreach (var ext in Exts) TryDelete(Path.Combine(Dir, k + ext));
    }

    static void TryDelete(string p)
    {
        try { if (File.Exists(p)) File.Delete(p); } catch (IOException) { } catch (UnauthorizedAccessException) { }
    }

    public static void Register()
    {
        WebBridge.On("bpSounds.list", _ => Task.FromResult<JsonNode?>(List()));
        WebBridge.On("bpSounds.loadFolder", async _ =>
        {
            if (App.Window is null || await Pickers.PickFolderAsync(App.Window) is not { } dir) return (JsonNode?)List();
            var n = await Task.Run(() => LoadFolder(dir));
            if (n == 0) App.Window.ShowError(L.T("No sounds"), L.F("{0} has no sound files with names Hybrid Launcher knows.", Path.GetFileName(dir)));
            else App.Window.ShowSuccess(L.F("{0} sounds loaded from {1}.", n, Path.GetFileName(dir)));
            return List();
        });
        WebBridge.On("bpSounds.clear", a =>
        {
            Clear(WebBridge.Str(a, "kind"));
            return Task.FromResult<JsonNode?>(List());
        });
    }
}
