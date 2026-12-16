using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// 2.3.1: WinUI objects are small managed wrappers over big native ones (a retired game page, a view's pictures, a flyout). The
/// collector only runs when the MANAGED heap grows, which stays at 20-70 MB, so retired pages sat uncollected - with their native
/// trees, 40-100 MB each - until something else happened to trigger a collection. This watches the process's own private bytes: when
/// they grew by <see cref="Growth"/> since the last collection and the user is not working with the app, a collection runs
/// (concurrent, no compaction, no wait) and WinUI lets go of what it freed over the next frames; a second one follows a few seconds
/// later for the objects the first one only queued for release.
/// </summary>
static class NativeMemory
{
    const long Growth = 80L << 20;
    static System.Threading.Timer? _timer;
    static long _baseline;
    static int _followUp;

    /// <summary>2.3.1: idle long enough for a collection (WinUI frees native memory over the next frames: never mid-gesture).
    /// It was 1.5 s: a collection landed every few seconds while the user looked at a page.</summary>
    const double QuietMs = 10_000;

    /// <summary>The user has not touched the PC for a few minutes.</summary>
    public static bool UserAway => UserInput.IdleMs() > 120_000;

    public static void Start()
    {
        _baseline = Private();
        _timer = new System.Threading.Timer(_ => Tick(), null, TimeSpan.FromSeconds(15), TimeSpan.FromSeconds(30));
        MediaPolicy.Changed += UpdateTimer;
        UpdateTimer();
    }

    static void UpdateTimer()
    {
        if (_timer is null) return;
        if (MediaPolicy.WindowHidden)
            _timer.Change(Timeout.Infinite, Timeout.Infinite);
        else
            _timer.Change(TimeSpan.FromSeconds(30), TimeSpan.FromSeconds(30));
    }

    static long Private()
    {
        using var me = System.Diagnostics.Process.GetCurrentProcess();
        return me.PrivateMemorySize64;
    }

    /// <summary>A page was retired or a cache emptied: a collection is due at the next quiet moment.</summary>
    public static void Pressure() => Interlocked.Exchange(ref _pressure, 1);
    static int _pressure;

    static void Tick()
    {
        try
        {
            if (App.ShuttingDown) return;
            if (Efficiency.HoldMemory) return;
            if (Interlocked.Exchange(ref _followUp, 0) == 1) { GC.Collect(2, GCCollectionMode.Forced, blocking: false); return; }
            long now = Private();
            bool grew = now - _baseline > Growth;
            if (!grew && Volatile.Read(ref _pressure) == 0) { if (now < _baseline) _baseline = now; return; }
            // Not while the user works with the window: a collection never lands in the middle of a scroll or an animation.
            if (UserInput.IdleMs() < QuietMs && !MediaPolicy.Quiet) return;
            Interlocked.Exchange(ref _pressure, 0);
            GC.Collect(2, GCCollectionMode.Forced, blocking: false);
            Interlocked.Exchange(ref _followUp, 1);
            _baseline = Private();
            Log.Info($"Native memory: collection at {now >> 20} MB private");
        }
        catch (Exception ex) { Log.Warn($"Native memory: {ex.Message}"); }
    }
}
