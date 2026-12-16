using System.Diagnostics;
using System.Runtime.InteropServices;
using System.Text.Json.Nodes;
using HybridLauncher.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The PC's power actions for Big Picture's Power menu: sleep, hibernate, restart, shut down. A test instance (its own HL_DATA
/// folder) only writes what it would do to the log and does nothing, so no test can put the PC to sleep or turn it off.
/// </summary>
internal static class PcPower
{
    [DllImport("powrprof.dll", SetLastError = true)]
    static extern bool SetSuspendState(bool hibernate, bool forceCritical, bool disableWakeEvent);

    [DllImport("powrprof.dll")]
    static extern bool IsPwrHibernateAllowed();

    [DllImport("powrprof.dll")]
    static extern bool IsPwrSuspendAllowed();

    /// <summary>What this PC allows: { sleep, hibernate } (restart and shut down are always there).</summary>
    public static JsonObject Caps()
    {
        bool sleep = true, hibernate = false;
        try { sleep = IsPwrSuspendAllowed(); } catch { }
        try { hibernate = IsPwrHibernateAllowed(); } catch { }
        return new JsonObject { ["sleep"] = sleep, ["hibernate"] = hibernate, ["test"] = AppInfo.SeparateData };
    }

    /// <summary>Runs "sleep", "hibernate", "restart" or "shutdown"; false for an unknown action or when Windows refused.</summary>
    public static bool Run(string action)
    {
        if (action is not ("sleep" or "hibernate" or "restart" or "shutdown")) return false;
        if (AppInfo.SeparateData)
        {
            Log.Info($"Power: {action} asked in a test instance, not done.");
            return true;
        }
        Log.Info($"Power: {action}.");
        try
        {
            switch (action)
            {
                case "sleep": return SetSuspendState(false, false, false);
                case "hibernate": return SetSuspendState(true, false, false);
                case "restart": return Shutdown("/r /t 0");
                case "shutdown": return Shutdown("/s /hybrid /t 0");
            }
        }
        catch (Exception ex)
        {
            Log.Warn($"Power: {action} failed: {ex.Message}");
        }
        return false;
    }

    static bool Shutdown(string args)
    {
        using var p = Process.Start(new ProcessStartInfo("shutdown.exe", args) { CreateNoWindow = true, UseShellExecute = false });
        return p is not null;
    }
}
