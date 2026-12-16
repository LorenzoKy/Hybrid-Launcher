using System.Runtime.InteropServices;
using HybridLauncher.Core;
using Microsoft.Web.WebView2.Core;

namespace HybridLauncher.Web;

/// <summary>
/// A browser window of its own (3.0, no XAML): a plain Win32 window owned by the app's (it stays above it and closes with it),
/// centred on it, with a WebView2 filling it. For pages that are not the app's: a launcher's own sign-in page (Epic, GOG,
/// Xbox), Epic's store page where the user answers Epic's check. <see cref="OpenAsync"/> with <c>visible: false</c> makes one
/// that is never shown (the Epic store page the achievement queries are sent from).
///
/// It uses the app's own browser environment (WebHost), so the sign-in cookies live in Hybrid Launcher's folder and one family
/// of browser processes serves the whole app.
/// </summary>
internal sealed class PopupBrowser
{
    const string ClassName = "HybridLauncherBrowser";
    static WndProcDelegate? _proc;
    static readonly Dictionary<IntPtr, PopupBrowser> Open_ = [];

    IntPtr _hwnd;
    CoreWebView2Controller? _controller;
    readonly TaskCompletionSource _closed = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>The page's browser (null until <see cref="OpenAsync"/> finished, or after the window closed).</summary>
    public CoreWebView2? Core => _controller?.CoreWebView2;

    /// <summary>Done once the window is closed, by the user or by <see cref="Close"/>.</summary>
    public Task Closed => _closed.Task;

    public bool IsClosed => _closed.Task.IsCompleted;

    /// <summary>
    /// Opens <paramref name="url"/> in a window <paramref name="width"/> × <paramref name="height"/> (at the app window's scale)
    /// titled <paramref name="title"/>. Links that open a window of their own (a captcha, "sign in with...") stay in this one.
    /// </summary>
    public static async Task<PopupBrowser> OpenAsync(string title, string url, int width, int height, bool visible = true)
    {
        var popup = new PopupBrowser();
        popup.Create(title, width, height, visible);
        try
        {
            var env = await WebHost.EnvironmentAsync();
            if (popup.IsClosed) return popup;
            var controller = await env.CreateCoreWebView2ControllerAsync(popup._hwnd);
            if (popup.IsClosed) { controller.Close(); return popup; }
            popup._controller = controller;
            popup.Fit();
            controller.IsVisible = true;
            var core = controller.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = visible;
            core.Settings.IsStatusBarEnabled = false;
            core.NewWindowRequested += (_, e) =>
            {
                e.Handled = true;
                if (visible) core.Navigate(e.Uri);
            };
            core.DocumentTitleChanged += (_, _) => { if (visible && popup._hwnd != IntPtr.Zero) SetWindowText(popup._hwnd, $"{title} · {core.DocumentTitle}"); };
            core.Navigate(url);
        }
        catch (Exception ex)
        {
            Log.Warn($"Browser window \"{title}\": {ex.Message}");
            popup.Close();
            throw;
        }
        return popup;
    }

    void Create(string title, int width, int height, bool visible)
    {
        var instance = GetModuleHandle(null);
        if (_proc is null)
        {
            _proc = WndProc;
            IntPtr large = IntPtr.Zero, small = IntPtr.Zero;
            try { ExtractIconEx(Environment.ProcessPath ?? "", 0, out large, out small, 1); } catch { }
            var wc = new WNDCLASSEX
            {
                cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
                style = 0x0002 | 0x0001,
                lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_proc),
                hInstance = instance,
                hCursor = LoadCursor(IntPtr.Zero, 32512),
                hbrBackground = CreateSolidBrush(0x00202020),
                lpszClassName = ClassName,
                hIcon = large,
                hIconSm = small,
            };
            RegisterClassEx(ref wc);
        }
        var owner = visible ? Win32Host.Hwnd : IntPtr.Zero;
        double k = Win32Host.Scale;
        int w = (int)(width * k), h = (int)(height * k);
        int x = 0, y = 0;
        if (Win32Host.Exists)
        {
            GetWindowRect(Win32Host.Hwnd, out var r);
            x = r.Left + (r.Right - r.Left - w) / 2;
            y = r.Top + (r.Bottom - r.Top - h) / 2;
        }
        // A frame without maximize or minimize: a page to answer, not an app of its own; not in Alt+Tab (owned).
        const uint WS_CAPTION = 0x00C00000, WS_SYSMENU = 0x00080000, WS_THICKFRAME = 0x00040000;
        _hwnd = CreateWindowEx(0, ClassName, title, WS_CAPTION | WS_SYSMENU | WS_THICKFRAME, x, y, w, h, owner, IntPtr.Zero, instance, IntPtr.Zero);
        Open_[_hwnd] = this;
        int dark = 1;
        DwmSetWindowAttribute(_hwnd, 20, ref dark, sizeof(int));
        if (visible)
        {
            ShowWindow(_hwnd, 5);
            SetForegroundWindow(_hwnd);
        }
    }

    void Fit()
    {
        if (_controller is null || _hwnd == IntPtr.Zero) return;
        GetClientRect(_hwnd, out var r);
        _controller.Bounds = new System.Drawing.Rectangle(0, 0, r.Right - r.Left, r.Bottom - r.Top);
    }

    /// <summary>Closes the window (nothing happens when it is already closed).</summary>
    public void Close()
    {
        if (_hwnd != IntPtr.Zero) DestroyWindow(_hwnd);
        else Gone();
    }

    void Gone()
    {
        try { _controller?.Close(); } catch { }
        _controller = null;
        _closed.TrySetResult();
    }

    /// <summary>Hides the window (its page keeps running).</summary>
    public void Hide() { if (_hwnd != IntPtr.Zero) ShowWindow(_hwnd, 0); }

    static IntPtr WndProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        try
        {
            if (Open_.TryGetValue(hwnd, out var popup))
                switch (msg)
                {
                    case 0x0005: // WM_SIZE
                        popup.Fit();
                        return IntPtr.Zero;
                    case 0x0003: // WM_MOVE
                        popup._controller?.NotifyParentWindowPositionChanged();
                        break;
                    case 0x0006: // WM_ACTIVATE
                        if ((wParam.ToInt64() & 0xFFFF) != 0) popup._controller?.MoveFocus(CoreWebView2MoveFocusReason.Programmatic);
                        break;
                    case 0x0002: // WM_DESTROY
                        Open_.Remove(hwnd);
                        popup._hwnd = IntPtr.Zero;
                        popup.Gone();
                        // The app's window comes back in front.
                        if (Win32Host.Visible) SetForegroundWindow(Win32Host.Hwnd);
                        return IntPtr.Zero;
                }
        }
        catch (Exception ex) { Log.Warn($"Browser window message 0x{msg:X4}: {ex.Message}"); }
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }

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
    [DllImport("user32.dll")] static extern bool SetForegroundWindow(IntPtr hwnd);
    [DllImport("user32.dll")] static extern bool GetClientRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr hwnd, out RECT r);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern bool SetWindowText(IntPtr hwnd, string text);
    [DllImport("user32.dll")] static extern IntPtr LoadCursor(IntPtr instance, int id);
    [DllImport("gdi32.dll")] static extern IntPtr CreateSolidBrush(uint color);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string? name);
    [DllImport("shell32.dll", CharSet = CharSet.Unicode)] static extern uint ExtractIconEx(string file, int index, out IntPtr large, out IntPtr small, uint count);
    [DllImport("dwmapi.dll")] static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);
}
