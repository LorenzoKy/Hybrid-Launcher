using System.Runtime.InteropServices;
using HybridLauncher.Core;

namespace HybridLauncher.Web;

/// <summary>
/// Windows 11's snap layouts on the page's Maximize button. The page draws the caption buttons, and the WebView2 covers the
/// whole client area, so Windows never asks the window what is under the pointer there and never offers the layouts. A small
/// see-through child window (no surface: WS_EX_NOREDIRECTIONBITMAP) sits on top of the page's Maximize button and answers
/// WM_NCHITTEST with HTMAXBUTTON, as Windows Terminal's drag bar does: hovering it shows the layouts, a click maximizes or
/// restores. The page tells where its button is ("shell.maxRect") and is told the button's state ("maxButton": none, hover,
/// press) to draw it, since the pointer now reaches this window and not the page.
/// </summary>
internal static partial class Win32Host
{
    static IntPtr _snap;
    static WndProcDelegate? _snapProc;
    static string _snapState = "none";
    static bool _snapTracking;

    /// <summary>The page's Maximize button, in the client area's physical pixels (empty: none shown, e.g. Big Picture).</summary>
    public static void SetMaxButtonRect(int x, int y, int w, int h) => DispatcherQueue.Main.TryEnqueue(() =>
    {
        if (Hwnd == IntPtr.Zero) return;
        if (w <= 0 || h <= 0 || _fullscreen)
        {
            if (_snap != IntPtr.Zero) ShowWindow(_snap, 0);
            return;
        }
        EnsureSnapWindow();
        if (_snap == IntPtr.Zero) return;
        // On top of the WebView2's own window, at the button's place.
        SetWindowPos(_snap, IntPtr.Zero /* HWND_TOP */, x, y, w, h, 0x0010 | 0x0040); // NOACTIVATE | SHOWWINDOW
    });

    static void EnsureSnapWindow()
    {
        if (_snap != IntPtr.Zero) return;
        var instance = GetModuleHandle(null);
        _snapProc = SnapProc;
        const string cls = "HybridLauncherSnapTarget";
        var wc = new WNDCLASSEX
        {
            cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
            lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_snapProc),
            hInstance = instance,
            hCursor = LoadCursor(IntPtr.Zero, 32512),
            lpszClassName = cls,
        };
        RegisterClassEx(ref wc);
        const uint WS_CHILD = 0x40000000, WS_CLIPSIBLINGS = 0x04000000;
        const uint WS_EX_LAYERED = 0x00080000, WS_EX_NOREDIRECTIONBITMAP = 0x00200000;
        _snap = CreateWindowEx(WS_EX_LAYERED | WS_EX_NOREDIRECTIONBITMAP, cls, "", WS_CHILD | WS_CLIPSIBLINGS, 0, 0, 0, 0, Hwnd, IntPtr.Zero, instance, IntPtr.Zero);
        if (_snap == IntPtr.Zero) { Log.Warn("Snap layouts: the button window could not be made"); return; }
        // A layered window takes the pointer only once it has its attributes; with no surface it still draws nothing.
        SetLayeredWindowAttributes(_snap, 0, 255, 0x2); // LWA_ALPHA
    }

    static void SetSnapState(string state)
    {
        if (_snapState == state) return;
        _snapState = state;
        WebFeeds.Send("maxButton", System.Text.Json.Nodes.JsonValue.Create(state)!, force: true);
    }

    static IntPtr SnapProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        try
        {
            switch (msg)
            {
                case 0x0084: // WM_NCHITTEST: this is the window's Maximize button (Windows then offers the snap layouts)
                    return 9; // HTMAXBUTTON
                case 0x00A0: // WM_NCMOUSEMOVE
                    if (!_snapTracking)
                    {
                        var tme = new TRACKMOUSEEVENT { cbSize = Marshal.SizeOf<TRACKMOUSEEVENT>(), dwFlags = 0x00000002 | 0x00000010, hwndTrack = hwnd }; // LEAVE | NONCLIENT
                        _snapTracking = TrackMouseEvent(ref tme);
                    }
                    if (_snapState != "press") SetSnapState("hover");
                    return IntPtr.Zero;
                case 0x02A2: // WM_NCMOUSELEAVE
                    _snapTracking = false;
                    SetSnapState("none");
                    return IntPtr.Zero;
                case 0x00A1: // WM_NCLBUTTONDOWN
                    SetSnapState("press");
                    return IntPtr.Zero;
                case 0x00A2: // WM_NCLBUTTONUP
                    if (_snapState == "press")
                    {
                        SetSnapState("hover");
                        ToggleMaximize();
                    }
                    return IntPtr.Zero;
                case 0x00A3: // WM_NCLBUTTONDBLCLK
                case 0x00A4: // WM_NCRBUTTONDOWN
                case 0x00A5: // WM_NCRBUTTONUP
                    return IntPtr.Zero;
            }
        }
        catch (Exception ex) { Log.Warn($"Snap layouts: {ex.Message}"); }
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }

    [StructLayout(LayoutKind.Sequential)] struct TRACKMOUSEEVENT { public int cbSize; public uint dwFlags; public IntPtr hwndTrack; public uint dwHoverTime; }
    [DllImport("user32.dll")] static extern bool TrackMouseEvent(ref TRACKMOUSEEVENT tme);
    [DllImport("user32.dll")] static extern bool SetLayeredWindowAttributes(IntPtr hwnd, uint key, byte alpha, uint flags);
}
