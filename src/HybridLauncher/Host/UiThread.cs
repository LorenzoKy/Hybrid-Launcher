using System.Collections.Concurrent;
using System.Runtime.InteropServices;
using HybridLauncher.Core;

namespace HybridLauncher;

/// <summary>How soon queued UI work runs: High and Normal at the next message, Low when the thread has nothing else waiting.</summary>
public enum DispatcherQueuePriority { Low = -10, Normal = 0, High = 10 }

/// <summary>
/// The UI thread's work queue (3.0: Hybrid Launcher has no WinUI any more, so this replaces its DispatcherQueue with the same
/// calls). Work is posted to a message-only window of the UI thread and run from the thread's own Win32 message loop
/// (<see cref="App.Main"/>), which also serves the main window, the WebView2 and the tray icon.
///
/// Every piece of work runs inside a guard: an exception is logged and shown once (the app's crash-free policy), never thrown
/// into the message loop.
/// </summary>
public sealed class DispatcherQueue
{
    const uint WM_APP_WORK = 0x8000 + 1;
    const uint WM_TIMER = 0x0113;
    const nint LowTimerId = -1;

    static DispatcherQueue? _main;
    readonly int _threadId;
    readonly IntPtr _hwnd;
    readonly ConcurrentQueue<Action> _normal = new();
    readonly ConcurrentQueue<Action> _low = new();
    int _posted;
    bool _lowTimer;
    readonly Dictionary<nint, DispatcherQueueTimer> _timers = [];
    nint _nextTimer = 1;
    static WndProc? _proc;

    /// <summary>The UI thread's queue (made by App.Main before anything else).</summary>
    public static DispatcherQueue Main => _main ?? throw new InvalidOperationException("The UI thread has not started");

    /// <summary>The queue of the thread asking, or null when it is not the UI thread.</summary>
    public static DispatcherQueue? GetForCurrentThread() => _main is { HasThreadAccess: true } m ? m : null;

    DispatcherQueue()
    {
        _threadId = Environment.CurrentManagedThreadId;
        _proc = Proc;
        var wc = new WNDCLASSEX
        {
            cbSize = (uint)Marshal.SizeOf<WNDCLASSEX>(),
            lpfnWndProc = Marshal.GetFunctionPointerForDelegate(_proc),
            hInstance = GetModuleHandle(null),
            lpszClassName = "HybridLauncherUiQueue",
        };
        RegisterClassEx(ref wc);
        // HWND_MESSAGE: a window that is never shown and gets no broadcasts, only what is posted to it.
        _hwnd = CreateWindowEx(0, wc.lpszClassName, "", 0, 0, 0, 0, 0, new IntPtr(-3), IntPtr.Zero, wc.hInstance, IntPtr.Zero);
    }

    /// <summary>Made once, on the thread that will run the message loop.</summary>
    internal static DispatcherQueue CreateForThisThread()
    {
        _main ??= new DispatcherQueue();
        SynchronizationContext.SetSynchronizationContext(new UiSynchronizationContext(_main));
        return _main;
    }

    public bool HasThreadAccess => Environment.CurrentManagedThreadId == _threadId;

    public bool TryEnqueue(Action work) => TryEnqueue(DispatcherQueuePriority.Normal, work);

    public bool TryEnqueue(DispatcherQueuePriority priority, Action work)
    {
        if (_hwnd == IntPtr.Zero || Stopped) return false;
        (priority == DispatcherQueuePriority.Low ? _low : _normal).Enqueue(work);
        Wake();
        return true;
    }

    /// <summary>True once the message loop has ended (the app is closing): nothing queued runs any more.</summary>
    public bool Stopped { get; internal set; }

    void Wake()
    {
        if (Interlocked.Exchange(ref _posted, 1) == 0) PostMessage(_hwnd, WM_APP_WORK, IntPtr.Zero, IntPtr.Zero);
    }

    public DispatcherQueueTimer CreateTimer() => new(this);

    internal nint StartTimer(DispatcherQueueTimer timer, nint id, TimeSpan interval)
    {
        if (id == 0) id = _nextTimer++;
        _timers[id] = timer;
        SetTimer(_hwnd, id, (uint)Math.Clamp(interval.TotalMilliseconds, 1, int.MaxValue), IntPtr.Zero);
        return id;
    }

    internal void StopTimer(nint id)
    {
        if (id == 0) return;
        KillTimer(_hwnd, id);
        _timers.Remove(id);
    }

    IntPtr Proc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam)
    {
        if (msg == WM_APP_WORK)
        {
            RunQueued();
            return IntPtr.Zero;
        }
        if (msg == WM_TIMER)
        {
            if (wParam == LowTimerId)
            {
                KillTimer(_hwnd, LowTimerId);
                _lowTimer = false;
                if (!_normal.IsEmpty) Wake();
                else RunLow();
                return IntPtr.Zero;
            }
            if (_timers.TryGetValue(wParam, out var timer)) Guard(timer.Fire);
            return IntPtr.Zero;
        }
        return DefWindowProc(hwnd, msg, wParam, lParam);
    }

    void RunQueued()
    {
        Volatile.Write(ref _posted, 0);
        // What is queued now runs; what that work queues runs at the next message (input and painting go between).
        int count = _normal.Count;
        for (int i = 0; i < count && _normal.TryDequeue(out var work); i++) Guard(work);
        if (!_normal.IsEmpty) Wake();
        // Low work yields to waiting input/paint via a low-priority timer rather than re-posting WM_APP_WORK, because
        // posted messages preempt WM_PAINT in GetMessage and would starve painting when WM_PAINT is waiting.
        if (_low.Count > 0) RunLow();
    }

    void RunLow()
    {
        if (Stopped || _low.IsEmpty) return;
        const uint QS_INPUT_PAINT = 0x0407 | 0x0020;
        if ((GetQueueStatus(QS_INPUT_PAINT) >> 16) == 0 && _low.TryDequeue(out var low)) Guard(low);
        if (!_low.IsEmpty && !_lowTimer && _hwnd != IntPtr.Zero)
        {
            _lowTimer = true;
            SetTimer(_hwnd, LowTimerId, 16, IntPtr.Zero);
        }
    }

    static long _workCount;

    /// <summary>Pieces of UI work run so far (self-test, UI stall watch).</summary>
    public static long WorkCount => Interlocked.Read(ref _workCount);

    static void Guard(Action work)
    {
        Interlocked.Increment(ref _workCount);
        try { work(); }
        catch (Exception ex) { App.UiError(ex); }
    }

    delegate IntPtr WndProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);

    [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
    struct WNDCLASSEX
    {
        public uint cbSize; public uint style; public IntPtr lpfnWndProc; public int cbClsExtra; public int cbWndExtra;
        public IntPtr hInstance; public IntPtr hIcon; public IntPtr hCursor; public IntPtr hbrBackground;
        public string? lpszMenuName; public string lpszClassName; public IntPtr hIconSm;
    }

    [DllImport("user32.dll", CharSet = CharSet.Unicode)] static extern ushort RegisterClassEx(ref WNDCLASSEX wc);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    static extern IntPtr CreateWindowEx(uint exStyle, string cls, string title, uint style, int x, int y, int w, int h, IntPtr parent, IntPtr menu, IntPtr instance, IntPtr param);
    [DllImport("user32.dll")] static extern IntPtr DefWindowProc(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern bool PostMessage(IntPtr hwnd, uint msg, IntPtr wParam, IntPtr lParam);
    [DllImport("user32.dll")] static extern nint SetTimer(IntPtr hwnd, nint id, uint ms, IntPtr proc);
    [DllImport("user32.dll")] static extern bool KillTimer(IntPtr hwnd, nint id);
    [DllImport("user32.dll")] static extern uint GetQueueStatus(uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)] static extern IntPtr GetModuleHandle(string? name);
}

/// <summary>A repeating (or one-shot) timer on the UI thread, with WinUI's DispatcherQueueTimer calls.</summary>
public sealed class DispatcherQueueTimer
{
    readonly DispatcherQueue _queue;
    nint _id;
    TimeSpan _interval = TimeSpan.FromMilliseconds(100);

    internal DispatcherQueueTimer(DispatcherQueue queue) => _queue = queue;

    public TimeSpan Interval
    {
        get => _interval;
        set
        {
            _interval = value;
            if (IsRunning) _id = _queue.StartTimer(this, _id, value);
        }
    }

    public bool IsRepeating { get; set; } = true;

    public bool IsRunning => _id != 0;

    public event Windows.Foundation.TypedEventHandler<DispatcherQueueTimer, object?>? Tick;

    public void Start()
    {
        if (!_queue.HasThreadAccess) { _queue.TryEnqueue(Start); return; }
        _id = _queue.StartTimer(this, _id, _interval);
    }

    public void Stop()
    {
        if (!_queue.HasThreadAccess) { _queue.TryEnqueue(Stop); return; }
        _queue.StopTimer(_id);
        _id = 0;
    }

    internal void Fire()
    {
        if (!IsRepeating) Stop();
        Tick?.Invoke(this, null);
    }
}

/// <summary>"await" on the UI thread comes back to the UI thread.</summary>
sealed class UiSynchronizationContext(DispatcherQueue queue) : SynchronizationContext
{
    public override void Post(SendOrPostCallback d, object? state) => queue.TryEnqueue(() => d(state));

    public override void Send(SendOrPostCallback d, object? state)
    {
        if (queue.HasThreadAccess) { d(state); return; }
        using var done = new ManualResetEventSlim();
        Exception? error = null;
        queue.TryEnqueue(() => { try { d(state); } catch (Exception ex) { error = ex; } finally { done.Set(); } });
        done.Wait();
        if (error is not null) throw error;
    }

    public override SynchronizationContext CreateCopy() => this;
}
