namespace HybridLauncher.Helpers;

/// <summary>
/// Interface size (Settings → Appearance, GitHub issue #7), on top of Windows' display scale: the web pages zoom themselves to
/// it (scale.ts, through WebHost.Scale), so text and icons are drawn at their final size and stay crisp.
/// </summary>
public static class UiScale
{
    public static readonly int[] Steps = [50, 67, 75, 80, 90, 100, 110, 125, 150, 175, 200];

    /// <summary>The current factor (1 = 100%).</summary>
    public static double Factor { get; private set; } = 1;

    /// <summary>Interface size changed (the web pages zoom to it: WebHost).</summary>
    public static event Action? Changed;

    public static void Set(int percent)
    {
        percent = Math.Clamp(percent, 50, 200);
        Factor = percent / 100.0;
        Changed?.Invoke();
    }
}
