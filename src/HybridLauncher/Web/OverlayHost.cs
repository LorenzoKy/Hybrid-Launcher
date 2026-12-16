using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using HybridLauncher.Core;
using Microsoft.Web.WebView2.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The window the achievement pop-up is drawn in (3.0): a borderless, always-on-top tool window that never takes the focus, with
/// no surface of its own (WS_EX_NOREDIRECTIONBITMAP). The page (popup.tsx) is drawn into it by WebView2 through DirectComposition
/// (a CoreWebView2CompositionController on a DComp visual), so the window is see-through pixel by pixel: only what the toast
/// paints is ever on screen, never a dark box, while it moves, fades or closes.
///
/// It opens cloaked (Windows composes it but shows nothing) and is uncovered once the page has drawn its first frames, as the
/// XAML pop-up did. Kept for half a minute after the last toast, so a burst of unlocks does not start a browser for each one.
/// Clicks: a click dismisses the toast (the page is not clicked); while the toast is being placed by hand its body drags the
/// window and its Done button gets the click.
/// </summary>
internal sealed class OverlayHost
{
    const string ClassName = "HybridLauncherPopup";
    static WndProcDelegate? _proc;
    static OverlayHost? _instance;
    static readonly Dictionary<IntPtr, OverlayHost> ByHwnd = [];

    IntPtr _hwnd;
    CoreWebView2CompositionController? _controller;
    CoreWebView2Controller? _winController;
    IDCompositionDevice? _device;
    IDCompositionTarget? _target;
    IDCompositionVisual? _visual;
    Task? _starting;
    bool _ready;
    readonly List<string> _queue = [];
    DispatcherQueueTimer? _idle;

    /// <summary>A message from the page: "ready", "size" (w, h), "drawn", "done", "doneRect" (x, y, w, h), "done-button".</summary>
    public event Action<string, JsonObject>? Message;

    /// <summary>A click on the toast (not while placing).</summary>
    public event Action? Clicked;

    /// <summary>The placed toast was dropped somewhere (the window's new place in pixels).</summary>
    public event Action<int, int>? Dropped;

    /// <summary>Placing: the toast's body drags the window, its Done button (this box, in DIPs of the page) gets the clicks.</summary>
    public bool Placing { get; set; }

    (double X, double Y, double W, double H) _doneBox;
    double _scale = 1;

    public static OverlayHost Get() => _instance ??= new OverlayHost();

    public IntPtr Hwnd => _hwnd;

    public bool Exists => _hwnd != IntPtr.Zero;

    /// <summary>Makes the window and its browser (once; kept until idle for half a minute).</summary>
    public Task StartAsync() => _starting ??= StartCoreAsync();

    async Task StartCoreAsync()
    {
        CreateWindow();
        try
        {
            var env = await WebHost.EnvironmentAsync();
            // DirectComposition: a device, a target for the window (topmost in its own visual tree) and the visual the browser draws into.
            var iid = typeof(IDCompositionDevice).GUID;
            Check(DCompositionCreateDevice(IntPtr.Zero, in iid, out var devPtr));
            try { _device = (IDCompositionDevice)Marshal.GetObjectForIUnknown(devPtr); }
            finally { if (devPtr != IntPtr.Zero) Marshal.Release(devPtr); }
            Check(_device.CreateTargetForHwnd(_hwnd, true, out _target));
            Check(_device.CreateVisual(out _visual));
            Check(_target!.SetRoot(_visual!));
            Check(_device.Commit());
            try
            {
                _controller = await env.CreateCoreWebView2CompositionControllerAsync(_hwnd);
                _controller.RootVisualTarget = _visual;
                Check(_device.Commit());
            }
            catch (Exception cex)
            {
                Log.Warn($"Pop-up CompositionController failed ({cex.Message}); trying windowed DWM controller");
                // Recreate without WS_EX_NOREDIRECTIONBITMAP and extend DWM frame for per-pixel alpha.
                _visual = null; _target = null; _device = null;
                DestroyWindow(_hwnd); ByHwnd.Remove(_hwnd); _hwnd = IntPtr.Zero;
                CreateWindow(noredir: false);
                var mar = new MARGINS { left = -1, right = -1, top = -1, bottom = -1 };
                _ = DwmExtendFrameIntoClientArea(_hwnd, ref mar);
                var winCtrl = await env.CreateCoreWebView2ControllerAsync(_hwnd);
                _winController = winCtrl;
            }
            CoreWebView2 core;
            if (_controller is not null)
            {
                _controller.DefaultBackgroundColor = System.Drawing.Color.FromArgb(0, 0, 0, 0);
                // Device pixels per CSS pixel are the screen's scale only (not Windows' text size): the toast's sizes are DIPs, as before.
                _controller.ShouldDetectMonitorScaleChanges = false;
                _controller.RasterizationScale = _scale;
                _controller.IsVisible = true;
                core = _controller.CoreWebView2;
            }
            else
            {
                _winController!.DefaultBackgroundColor = System.Drawing.Color.FromArgb(0, 0, 0, 0);
                _winController.ShouldDetectMonitorScaleChanges = false;
                _winController.RasterizationScale = _scale;
                _winController.IsVisible = true;
                core = _winController.CoreWebView2;
            }
            var s = core.Settings;
            s.AreDevToolsEnabled = Environment.GetEnvironmentVariable("HL_WEB_DEVTOOLS") == "1";
            s.AreDefaultContextMenusEnabled = false;
            s.IsZoomControlEnabled = false;
            s.IsStatusBarEnabled = false;
            s.AreBrowserAcceleratorKeysEnabled = false;
            s.IsSwipeNavigationEnabled = false;
            s.IsNonClientRegionSupportEnabled = _winController is not null;
            core.IsMuted = true;
            core.SetVirtualHostNameToFolderMapping("app.hl", Path.Combine(AppContext.BaseDirectory, "wwwroot"), CoreWebView2HostResourceAccessKind.DenyCors);
            core.WebMessageReceived += (_, e) => OnMessage(e);
            core.NewWindowRequested += (_, e) => e.Handled = true;
            core.NavigationStarting += (_, e) => { if (!e.Uri.StartsWith("https://app.hl/", StringComparison.OrdinalIgnoreCase)) e.Cancel = true; };
            core.ProcessFailed += (_, e) =>
            {
                Log.Warn($"Pop-up page: browser process failed ({e.ProcessFailedKind}); made again at the next unlock");
                DispatcherQueue.Main.TryEnqueue(Close);
            };
            core.Navigate("https://app.hl/index.html?popup=1");
        }
        catch (Exception ex)
        {
            Log.Error("Pop-up window: the browser did not start", ex);
            Close();
            throw;
        }
    }

    static void Check(int hr) { if (hr < 0) Marshal.ThrowExceptionForHR(hr); }

    void CreateWindow(bool noredir = true)
    {
        var instance = GetModuleHandle(null);
        if (_proc is null)
        {
            _proc = WndProc;
            var wc = new WNDCLASSEX
            {
                cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
                lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_proc),
                hInstance = instance,
                hCursor = LoadCursor(IntPtr.Zero, 32512),
                lpszClassName = ClassName,
            };
            RegisterClassEx(ref wc);
        }
        const uint WS_POPUP = 0x80000000;
        const uint WS_EX_TOOLWINDOW = 0x80, WS_EX_TOPMOST = 0x8, WS_EX_NOACTIVATE = 0x08000000, WS_EX_NOREDIRECTIONBITMAP = 0x00200000;
        // Not visible yet: it shows once it has its place, cloaked until its first frames are drawn.
        uint ex = WS_EX_TOOLWINDOW | WS_EX_TOPMOST | WS_EX_NOACTIVATE | (noredir ? WS_EX_NOREDIRECTIONBITMAP : 0u);
        _hwnd = CreateWindowEx(ex, ClassName, "Hybrid Launcher achievement",
            WS_POPUP, -32000, -32000, 16, 16, IntPtr.Zero, IntPtr.Zero, instance, IntPtr.Zero);
        if (_hwnd == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error(), "CreateWindowEx failed for pop-up");
        ByHwnd[_hwnd] = this;
        Cloak(true);
        // The toast draws its own rounded corners: Windows' round-off and its thin frame are off; no show / hide animation of
        // Windows' own (it left a ghost of the toast on screen after it closed).
        int noRound = 1, none = unchecked((int)0xFFFFFFFE), noTransitions = 1;
        _ = DwmSetWindowAttribute(_hwnd, 33, ref noRound, sizeof(int));
        _ = DwmSetWindowAttribute(_hwnd, 34, ref none, sizeof(int));
        _ = DwmSetWindowAttribute(_hwnd, 3, ref noTransitions, sizeof(int));
        ShowWindow(_hwnd, 4); // SW_SHOWNOACTIVATE (still cloaked)
    }

    CoreWebView2? ActiveCore => _controller?.CoreWebView2 ?? _winController?.CoreWebView2;

    /// <summary>Sends a message to the page (kept until the page says it is ready).</summary>
    public void Post(string name, JsonNode? data)
    {
        var json = new JsonObject { ["t"] = "event", ["name"] = name, ["data"] = data }.ToJsonString(WebJson.Write);
        if (!_ready || ActiveCore is not { } core) { _queue.Add(json); return; }
        try { core.PostWebMessageAsJson(json); }
        catch (Exception ex) { Log.Warn($"Pop-up page: post failed: {ex.Message}"); }
    }

    void OnMessage(CoreWebView2WebMessageReceivedEventArgs e)
    {
        if (!e.Source.StartsWith("https://app.hl/", StringComparison.OrdinalIgnoreCase)) return;
        JsonObject? m;
        try { m = JsonNode.Parse(e.WebMessageAsJson) as JsonObject; }
        catch { return; }
        if (m is null) return;
        var name = WebBridge.Str(m, "name");
        var data = m["data"] as JsonObject ?? [];
        if (name == "ready")
        {
            _ready = true;
            var waiting = _queue.ToList();
            _queue.Clear();
            if (ActiveCore is { } core)
                foreach (var j in waiting) core.PostWebMessageAsJson(j);
        }
        else if (name == "doneRect")
            _doneBox = (WebBridge.Num(data, "x"), WebBridge.Num(data, "y"), WebBridge.Num(data, "w"), WebBridge.Num(data, "h"));
        else if (name == "click" && !Placing)
            Clicked?.Invoke();
        Message?.Invoke(name, data);
    }

    /// <summary>The screen scale the page draws at (device pixels per DIP).</summary>
    public void SetScale(double scale)
    {
        _scale = scale <= 0 ? 1 : scale;
        try
        {
            if (_controller is not null) _controller.RasterizationScale = _scale;
            if (_winController is not null) _winController.RasterizationScale = _scale;
        }
        catch { }
    }

    /// <summary>Puts the window at its place and size (pixels), still cloaked; the browser fills it.</summary>
    public void Place(int x, int y, int w, int h)
    {
        if (_hwnd == IntPtr.Zero) return;
        SetWindowPos(_hwnd, new IntPtr(-1) /* HWND_TOPMOST */, x, y, w, h, 0x0010 /* NOACTIVATE */);
        if (_controller is not null)
        {
            _controller.Bounds = new System.Drawing.Rectangle(0, 0, w, h);
            _controller.NotifyParentWindowPositionChanged();
        }
        if (_winController is not null)
        {
            _winController.Bounds = new System.Drawing.Rectangle(0, 0, w, h);
            _winController.NotifyParentWindowPositionChanged();
        }
    }

    /// <summary>Self-test: a picture of the toast's page (PNG); false when there is none.</summary>
    public async Task<bool> CaptureAsync(Stream stream)
    {
        if (ActiveCore is not { } core) return false;
        try { await core.CapturePreviewAsync(CoreWebView2CapturePreviewImageFormat.Png, stream); return true; }
        catch (Exception ex) { Log.Warn($"Pop-up capture: {ex.Message}"); return false; }
    }

    /// <summary>On screen (false) or composed but not shown (true), from the next DWM frame.</summary>
    public void Cloak(bool on)
    {
        if (_hwnd == IntPtr.Zero) return;
        int value = on ? 1 : 0;
        _ = DwmSetWindowAttribute(_hwnd, 13 /* DWMWA_CLOAK */, ref value, sizeof(int));
    }

    public bool Cloaked => _hwnd != IntPtr.Zero && DwmGetWindowAttribute(_hwnd, 14, out int c, sizeof(int)) == 0 && c != 0;

    /// <summary>The toast left: the window waits, cloaked, for the next one (closed after half a minute without one).</summary>
    public void Rest()
    {
        Cloak(true);
        Placing = false;
        _idle ??= DispatcherQueue.Main.CreateTimer();
        _idle.IsRepeating = false;
        _idle.Interval = TimeSpan.FromSeconds(30);
        _idle.Tick -= OnIdle;
        _idle.Tick += OnIdle;
        _idle.Stop();
        _idle.Start();
    }

    /// <summary>A toast is coming: the window stays.</summary>
    public void Busy() => _idle?.Stop();

    void OnIdle(DispatcherQueueTimer t, object? _) => Close();

    /// <summary>The window and its browser go (idle, the app closing, a failed browser).</summary>
    public void Close()
    {
        _idle?.Stop();
        try { _controller?.Close(); } catch { }
        try { _winController?.Close(); } catch { }
        _controller = null;
        _winController = null;
        _visual = null;
        _target = null;
        _device = null;
        _ready = false;
        _queue.Clear();
        _starting = null;
        if (_hwnd != IntPtr.Zero) { ByHwnd.Remove(_hwnd); DestroyWindow(_hwnd); }
        _hwnd = IntPtr.Zero;
        if (ReferenceEquals(_instance, this)) _instance = null;
    }

    static IntPtr WndProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        ByHwnd.TryGetValue(hwnd, out var me);
        try
        {
            if (me is not null)
                switch (msg)
                {
                    case 0x0021: // WM_MOUSEACTIVATE: never takes the focus from the game
                        return new IntPtr(3); // MA_NOACTIVATE
                    case 0x0084 when me.Placing: // WM_NCHITTEST: the body drags, the Done button is clicked
                    {
                        GetWindowRect(hwnd, out var r);
                        double px = ((short)((long)lParam & 0xFFFF) - r.Left) / me._scale, py = ((short)((long)lParam >> 16 & 0xFFFF) - r.Top) / me._scale;
                        var b = me._doneBox;
                        return px >= b.X && px <= b.X + b.W && py >= b.Y && py <= b.Y + b.H ? new IntPtr(1) : new IntPtr(2); // HTCLIENT : HTCAPTION
                    }
                    case 0x0232: // WM_EXITSIZEMOVE: the placed toast was dropped
                    {
                        GetWindowRect(hwnd, out var r);
                        me.Dropped?.Invoke(r.Left, r.Top);
                        return IntPtr.Zero;
                    }
                    case 0x0202 when !me.Placing: // WM_LBUTTONUP: a click sends the toast away
                        me.Clicked?.Invoke();
                        return IntPtr.Zero;
                    case 0x0200 or 0x0201 or 0x0202 when me.Placing: // mouse over / on the Done button: to the page
                    {
                        var kind = msg switch { 0x0201 => CoreWebView2MouseEventKind.LeftButtonDown, 0x0202 => CoreWebView2MouseEventKind.LeftButtonUp, _ => CoreWebView2MouseEventKind.Move };
                        var pt = new System.Drawing.Point((short)((long)lParam & 0xFFFF), (short)((long)lParam >> 16 & 0xFFFF));
                        me._controller?.SendMouseInput(kind, (CoreWebView2MouseEventVirtualKeys)(int)wParam, 0, pt);
                        return IntPtr.Zero;
                    }
                    case 0x0020 when me._controller is not null: // WM_SETCURSOR
                        SetCursor(LoadCursor(IntPtr.Zero, me.Placing ? 32646 /* SIZEALL */ : 32649 /* HAND */));
                        return new IntPtr(1);
                }
        }
        catch (Exception ex) { Log.Warn($"Pop-up window message 0x{msg:X4}: {ex.Message}"); }
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }

    // ---------- DirectComposition (only the calls used here, in the interfaces' own order) ----------

    [ComImport, Guid("C37EA93A-E7AA-450D-B16F-9746CB0407F3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDCompositionDevice
    {
        [PreserveSig] int Commit();
        [PreserveSig] int WaitForCommitCompletion();
        [PreserveSig] int GetFrameStatistics(IntPtr statistics);
        [PreserveSig] int CreateTargetForHwnd(IntPtr hwnd, [MarshalAs(UnmanagedType.Bool)] bool topmost, out IDCompositionTarget target);
        [PreserveSig] int CreateVisual(out IDCompositionVisual visual);
    }

    [ComImport, Guid("eacdd04c-117e-4e17-88f4-d1b12b0e3d89"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDCompositionTarget
    {
        [PreserveSig] int SetRoot(IDCompositionVisual visual);
    }

    [ComImport, Guid("4d93059d-097b-4651-9a60-f0f25116e2f3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
    interface IDCompositionVisual { }

    [DllImport("dcomp.dll")]
    static extern int DCompositionCreateDevice(IntPtr dxgiDevice, in Guid iid, out IntPtr device);

    // ---------- Win32 ----------

    delegate IntPtr WndProcDelegate(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize; public uint style; public IntPtr lpfnWndProc; public int cbClsExtra; public int cbWndExtra;
        public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground;
        public string? lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
    }

    [StructLayout(LayoutKind.Sequential)] struct RECT { public int Left, Top, Right, Bottom; }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(uint exStyle, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr hwnd, int cmd);
    [DllImport("user32.dll")] static extern bool DestroyWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool SetWindowPos(IntPtr hwnd, IntPtr after, int x, int y, int w, int h, uint flags);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr instance, int id);
    [DllImport("user32.dll")] static extern IntPtr SetCursor(IntPtr cursor);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string? name);
    [StructLayout(LayoutKind.Sequential)] struct MARGINS { public int left, right, top, bottom; }
    [DllImport("dwmapi.dll")] static extern int DwmExtendFrameIntoClientArea(IntPtr hwnd, ref MARGINS marInset);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
    [DllImport("dwmapi.dll")] static extern int DwmGetWindowAttribute(IntPtr hwnd, int attr, out int value, int size);
}
