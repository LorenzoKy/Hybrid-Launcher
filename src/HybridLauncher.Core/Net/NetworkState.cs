using System.Net.NetworkInformation;

namespace HybridLauncher.Core.Net;

/// <summary>
/// Event-driven network availability state (zero polling). Subscribes to Windows network availability and address
/// changes once, so every online check across the launcher (Cloud Saves, ConfigSync, GameUpdater, AppUpdater,
/// ModUpdates, OptiScaler, SteamGridDB, PCGamingWiki) skips in 0 ms when the PC is offline.
/// </summary>
public static class NetworkState
{
    static volatile bool _isOnline;
    static int _initialized;

    // Windows cloud-file / OneDrive Files On-Demand attributes:
    // FILE_ATTRIBUTE_OFFLINE (0x1000), FILE_ATTRIBUTE_RECALL_ON_OPEN (0x40000), FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS (0x400000)
    const int OfflineFileAttributes = 0x00001000 | 0x00040000 | 0x00400000;

    /// <summary>Raised when online/offline status changes.</summary>
    public static event Action<bool>? Changed;

    /// <summary>True when at least one non-loopback, non-tunnel network interface is operational with an IP address.</summary>
    public static bool IsOnline
    {
        get
        {
            EnsureInitialized();
            return _isOnline;
        }
    }

    static void EnsureInitialized()
    {
        if (Interlocked.CompareExchange(ref _initialized, 1, 0) != 0) return;
        _isOnline = ProbeOnce();
        try
        {
            NetworkChange.NetworkAvailabilityChanged += (_, _) => Refresh();
            NetworkChange.NetworkAddressChanged += (_, _) => Refresh();
        }
        catch { }
    }

    static void Refresh()
    {
        bool next = ProbeOnce();
        if (next == _isOnline) return;
        _isOnline = next;
        Log.Info(next ? "Network: online" : "Network: offline");
        try { Changed?.Invoke(next); } catch { }
    }

    static bool ProbeOnce()
    {
        try
        {
            if (!NetworkInterface.GetIsNetworkAvailable()) return false;
            foreach (var ni in NetworkInterface.GetAllNetworkInterfaces())
            {
                if (ni.OperationalStatus != OperationalStatus.Up) continue;
                if (ni.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel) continue;
                var props = ni.GetIPProperties();
                if (props.UnicastAddresses.Count > 0) return true;
            }
            return false;
        }
        catch
        {
            return true;
        }
    }

    /// <summary>
    /// True when <paramref name="path"/> is a cloud placeholder (e.g. OneDrive Files On-Demand) whose bytes are not
    /// locally hydrated on disk — reading it while offline would fail or hang.
    /// </summary>
    public static bool IsCloudPlaceholder(string path)
    {
        try
        {
            if (!File.Exists(path)) return false;
            int attr = (int)File.GetAttributes(path);
            return (attr & OfflineFileAttributes) != 0;
        }
        catch
        {
            return false;
        }
    }
}
