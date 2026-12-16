using System.Runtime.InteropServices;
using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// A tick on the UI thread once per display refresh (3.0: XAML's frame clock is gone), for the work that must follow the screen:
/// reading the controller. A background thread waits for each vertical blank (DwmFlush) and queues one tick, never more than one
/// waiting, only while something is subscribed; with nothing subscribed the thread sleeps.
/// </summary>
public static class FrameClock
{
    sealed class Sub(DispatcherQueue queue, Action<double> tick)
    {
        public readonly DispatcherQueue Queue = queue;
        public readonly Action<double> Tick = tick;
        public int Pending;
        public long Last = System.Diagnostics.Stopwatch.GetTimestamp();
    }

    static readonly List<Sub> Subs = [];
    static readonly AutoResetEvent Wake = new(false);
    static Thread? _thread;

    /// <summary>Calls <paramref name="tick"/> with the ms since the last tick, once per refresh, until the result is disposed.</summary>
    public static IDisposable Subscribe(DispatcherQueue queue, Action<double> tick)
    {
        var sub = new Sub(queue, tick);
        lock (Subs) Subs.Add(sub);
        if (_thread is null)
        {
            _thread = new Thread(Run) { IsBackground = true, Name = "Frame clock", Priority = ThreadPriority.AboveNormal };
            _thread.Start();
        }
        Wake.Set();
        return new Handle(sub);
    }

    sealed class Handle(Sub sub) : IDisposable
    {
        public void Dispose()
        {
            lock (Subs) Subs.Remove(sub);
        }
    }

    static void Run()
    {
        while (true)
        {
            Sub[] subs;
            lock (Subs) subs = [.. Subs];
            if (subs.Length == 0) { Wake.WaitOne(); continue; }
            // The next vertical blank of the screen (about 16 ms at 60 Hz, 5.5 at 180); a minimised session has none: a short sleep.
            if (DwmFlush() != 0) Thread.Sleep(8);
            foreach (var s in subs)
            {
                if (Interlocked.Exchange(ref s.Pending, 1) == 1) continue;
                if (!s.Queue.TryEnqueue(DispatcherQueuePriority.High, () =>
                {
                    long now = System.Diagnostics.Stopwatch.GetTimestamp();
                    double ms = System.Diagnostics.Stopwatch.GetElapsedTime(s.Last, now).TotalMilliseconds;
                    s.Last = now;
                    Volatile.Write(ref s.Pending, 0);
                    try { s.Tick(ms); }
                    catch (Exception ex) { Log.Warn($"Frame clock: {ex.Message}"); }
                }))
                {
                    Volatile.Write(ref s.Pending, 0);
                }
            }
        }
    }

    [DllImport("dwmapi.dll")] static extern int DwmFlush();
}
