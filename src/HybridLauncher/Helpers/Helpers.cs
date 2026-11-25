using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Security.Principal;
using HybridLauncher.Core;
using Windows.Storage;
using Windows.Storage.FileProperties;

namespace HybridLauncher.Helpers;

static class Native
{
    [DllImport("user32.dll")]
    internal static extern uint GetDpiForWindow(nint hwnd);

    [DllImport("user32.dll")]
    internal static extern bool SetForegroundWindow(nint hwnd);

    [DllImport("user32.dll")]
    internal static extern bool PostMessage(nint hwnd, uint msg, nint wParam, nint lParam);

    [DllImport("user32.dll")]
    internal static extern bool ShowWindow(nint hwnd, int cmd);

    [DllImport("user32.dll")]
    internal static extern bool IsIconic(nint hwnd);

    [DllImport("user32.dll")]
    internal static extern nint GetForegroundWindow();

    [DllImport("user32.dll")]
    internal static extern uint GetWindowThreadProcessId(nint hwnd, out uint pid);
}

/// <summary>How long nobody has touched the mouse, keyboard or a controller anywhere on the PC (any app).</summary>
public static class UserInput
{
    public static double IdleMs()
    {
        var info = new LastInputInfo { Size = (uint)Marshal.SizeOf<LastInputInfo>() };
        return GetLastInputInfo(ref info) ? unchecked((uint)Environment.TickCount - info.Time) : 0;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct LastInputInfo { public uint Size, Time; }

    [DllImport("user32.dll")]
    static extern bool GetLastInputInfo(ref LastInputInfo info);
}

public static class SingleInstance
{
    /// <summary>Brings the already running Hybrid Launcher window to the front.</summary>
    public static void FocusOther()
    {
        using var self = Process.GetCurrentProcess();
        foreach (var p in Process.GetProcessesByName(self.ProcessName))
        {
            using (p)
            {
                if (p.Id == self.Id || p.MainWindowHandle == 0) continue;
                if (Native.IsIconic(p.MainWindowHandle)) Native.ShowWindow(p.MainWindowHandle, 9); // SW_RESTORE
                Native.SetForegroundWindow(p.MainWindowHandle);
                return;
            }
        }
    }
}

/// <summary>Exe icons for the game list, loaded once through the shell thumbnail API and served to the pages as bytes.</summary>
public static class IconCache
{
    const int E_PENDING = unchecked((int)0x8000000A);

    // The shell answers E_PENDING when asked for many thumbnails at once: one at a time, with a short retry.
    static readonly SemaphoreSlim Gate = new(1, 1);

    static readonly Dictionary<string, (string Ext, byte[] Bytes)?> ByteCache = new(StringComparer.OrdinalIgnoreCase);

    /// <summary>Raw icon bytes (PNG/JPEG/etc.) for the web UI, cached in memory and off the UI thread.</summary>
    public static async Task<(string Ext, byte[] Bytes)?> GetBytesAsync(string exe)
    {
        lock (ByteCache) if (ByteCache.TryGetValue(exe, out var hit)) return hit;

        var ext = Path.GetExtension(exe).ToLowerInvariant();
        if (ext is ".png" or ".jpg" or ".jpeg" or ".webp" or ".bmp" or ".ico")
        {
            (string Ext, byte[] Bytes)? res = null;
            try { if (File.Exists(exe)) res = (ext, await File.ReadAllBytesAsync(exe).ConfigureAwait(false)); }
            catch (Exception ex) { Log.Warn($"Icon bytes {exe}: {ex.Message}"); }
            lock (ByteCache) ByteCache[exe] = res;
            return res;
        }

        await Gate.WaitAsync().ConfigureAwait(false);
        try
        {
            lock (ByteCache) if (ByteCache.TryGetValue(exe, out var hit)) return hit;
            (string Ext, byte[] Bytes)? result = null;
            for (int attempt = 0; attempt < 4 && File.Exists(exe); attempt++)
            {
                try
                {
                    var file = await StorageFile.GetFileFromPathAsync(exe);
                    using var thumb = await file.GetThumbnailAsync(ThumbnailMode.SingleItem, 48, ThumbnailOptions.UseCurrentScale);
                    if (thumb is not null && thumb.Type == ThumbnailType.Icon && thumb.Size > 0)
                    {
                        var bytes = new byte[thumb.Size];
                        thumb.Seek(0);
                        using var reader = new Windows.Storage.Streams.DataReader(thumb.GetInputStreamAt(0));
                        await reader.LoadAsync((uint)thumb.Size);
                        reader.ReadBytes(bytes);
                        result = (".png", bytes);
                    }
                    break;
                }
                catch (Exception ex) when (ex.HResult == E_PENDING)
                {
                    await Task.Delay(250 * (attempt + 1)).ConfigureAwait(false);
                }
                catch (Exception ex)
                {
                    Log.Warn($"Icon bytes for {exe} failed: {ex.GetType().Name} 0x{ex.HResult:X8} {ex.Message}");
                    break;
                }
            }
            lock (ByteCache) ByteCache[exe] = result;
            return result;
        }
        finally
        {
            Gate.Release();
        }
    }
}

/// <summary>Windows App SDK pickers: they take a window id, so they also work when Hybrid Launcher runs elevated.</summary>
/// <summary>Opens a file or folder with what Windows uses for it (Explorer for a folder).</summary>
public static class Shell
{
    public static void Open(string path) =>
        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(path) { UseShellExecute = true })?.Dispose();
}

/// <summary>
/// Windows' own file and folder pickers, over the app's window (3.0: the Windows.Storage pickers, given the window's handle;
/// the owner argument is kept for the callers and not needed any more).
/// </summary>
public static class Pickers
{
    static T Owned<T>(T picker) where T : class
    {
        WinRT.Interop.InitializeWithWindow.Initialize(picker, Web.Win32Host.Hwnd);
        return picker;
    }

    public static async Task<string?> PickExeAsync(MainWindow? owner)
    {
        var picker = Owned(new Windows.Storage.Pickers.FileOpenPicker { SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.ComputerFolder });
        picker.FileTypeFilter.Add(".exe");
        var result = await picker.PickSingleFileAsync();
        return result?.Path;
    }

    public static async Task<string?> PickFileAsync(MainWindow? owner, params string[] extensions)
    {
        var picker = Owned(new Windows.Storage.Pickers.FileOpenPicker { SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.Downloads });
        foreach (var ext in extensions) picker.FileTypeFilter.Add(ext);
        var result = await picker.PickSingleFileAsync();
        return result?.Path;
    }

    public static async Task<List<string>> PickFilesAsync(MainWindow? owner, params string[] extensions)
    {
        var picker = Owned(new Windows.Storage.Pickers.FileOpenPicker { SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.Downloads });
        foreach (var ext in extensions) picker.FileTypeFilter.Add(ext);
        var results = await picker.PickMultipleFilesAsync();
        var paths = new List<string>();
        if (results is not null)
            for (int i = 0; i < results.Count; i++) paths.Add(results[i].Path);
        return paths;
    }

    /// <summary>A file to write: CSV or JSON (the first choice is the default), under <paramref name="name"/>.</summary>
    public static async Task<string?> PickSaveAsync(MainWindow? owner, string name, params (string Label, string Ext)[] types)
    {
        var picker = Owned(new Windows.Storage.Pickers.FileSavePicker
        {
            SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.DocumentsLibrary,
            SuggestedFileName = string.Concat(name.Split(Path.GetInvalidFileNameChars())),
        });
        foreach (var (label, ext) in types) picker.FileTypeChoices.Add(label, [ext]);
        var result = await picker.PickSaveFileAsync();
        return result?.Path;
    }

    public static async Task<string?> PickFolderAsync(MainWindow? owner)
    {
        var picker = Owned(new Windows.Storage.Pickers.FolderPicker { SuggestedStartLocation = Windows.Storage.Pickers.PickerLocationId.ComputerFolder });
        picker.FileTypeFilter.Add("*");
        var result = await picker.PickSingleFolderAsync();
        return result?.Path;
    }
}

public static class Elevation
{
    public static bool IsAdmin
    {
        get
        {
            using var id = WindowsIdentity.GetCurrent();
            return new WindowsPrincipal(id).IsInRole(WindowsBuiltInRole.Administrator);
        }
    }

    /// <summary>Starts a new elevated instance and closes this one. Returns false if the user declined UAC.</summary>
    public static bool RestartElevated()
    {
        try
        {
            SettingsStore.Save();
            SettingsStore.Flush();
            Process.Start(new ProcessStartInfo(Environment.ProcessPath!) { UseShellExecute = true, Verb = "runas" })?.Dispose();
            App.Exit();
            return true;
        }
        catch (System.ComponentModel.Win32Exception)
        {
            return false;
        }
    }
}

/// <summary>
/// A local file read into memory, for the picture decoders (2.3-rc.7). A plain read: StorageFile.GetFileFromPathAsync goes
/// through Windows' file broker, which refuses an app at low integrity even to read (the sandboxed self-test, run-selftest
/// -Sandbox), and costs a round trip for nothing on a path the app already has.
/// </summary>
public static class LocalFile
{
    public static async Task<Windows.Storage.Streams.IRandomAccessStream> OpenReadAsync(string path)
    {
        var bytes = await File.ReadAllBytesAsync(path).ConfigureAwait(false);
        var stream = new Windows.Storage.Streams.InMemoryRandomAccessStream();
        await stream.WriteAsync(System.Runtime.InteropServices.WindowsRuntime.WindowsRuntimeBufferExtensions.AsBuffer(bytes));
        stream.Seek(0);
        return stream;
    }
}

/// <summary>Small helpers the app's code shares.</summary>
public static class Ui
{
    /// <summary>Runs <paramref name="action"/>; a failure is logged and shown, never thrown.</summary>
    public static void Safe(Action action)
    {
        try { action(); }
        catch (Exception ex)
        {
            Log.Warn($"Action failed: {ex}");
            App.Window?.ShowError(L.T("Action failed"), ex.Message, ex);
        }
    }

    /// <summary>A PCGamingWiki feature's state in words and its tone.</summary>
    public static (string Text, Tones.Tone Tone) State(HybridLauncher.Core.Media.PcgwFeature? f) => f is null ? (L.T("Unknown"), Tones.Tone.Unknown) : f.State switch
    {
        "true" or "always on" => (f.State == "always on" ? L.T("Always on") : L.T("Yes"), Tones.Tone.Good),
        "false" => (L.T("No"), Tones.Tone.Bad),
        "limited" => (L.T("Limited"), Tones.Tone.Partial),
        "hackable" => (L.T("With a fix"), Tones.Tone.Partial),
        "n/a" => ("N/A", Tones.Tone.Unknown),
        _ => (L.T("Unknown"), Tones.Tone.Unknown),
    };

    /// <summary>Opens a web address in the user's browser (or a launcher's own link); a failure is logged, never thrown.</summary>
    public static void Open(string? uri)
    {
        try { if (!string.IsNullOrWhiteSpace(uri)) GameLauncher.OpenUri(uri); }
        catch (Exception ex) { Log.Warn($"Open {uri}: {ex.Message}"); }
    }
}

/// <summary>The few fixed colours the app's code names (Windows' own Colors class is part of XAML).</summary>
public static class Colors
{
    public static readonly Windows.UI.Color White = Windows.UI.Color.FromArgb(0xFF, 0xFF, 0xFF, 0xFF);
    public static readonly Windows.UI.Color Black = Windows.UI.Color.FromArgb(0xFF, 0x00, 0x00, 0x00);
    public static readonly Windows.UI.Color Transparent = Windows.UI.Color.FromArgb(0x00, 0xFF, 0xFF, 0xFF);
}
