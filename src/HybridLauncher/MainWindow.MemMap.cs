using System.Runtime.InteropServices;
using HybridLauncher.Core;

namespace HybridLauncher;

/// <summary>Self-test diagnostics (2.3.1): where the process's committed memory is, by kind, and its biggest regions.</summary>
public sealed partial class MainWindow
{
    [StructLayout(LayoutKind.Sequential)]
    struct MemInfo { public nint Base, AllocBase; public uint AllocProtect; public ushort P1; public nint Size; public uint State, Protect, Type; }

    [DllImport("kernel32.dll")] static extern nint VirtualQuery(nint address, out MemInfo info, nint length);

    [DllImport("kernel32.dll")] static extern uint GetProcessHeaps(uint count, nint[] heaps);
    [StructLayout(LayoutKind.Sequential)] struct HeapSummaryInfo { public uint Cb; public nuint Allocated, Committed, Reserved, MaxReserve; }
    [DllImport("kernel32.dll")] static extern bool HeapSummary(nint heap, uint flags, ref HeapSummaryInfo summary);

    static System.Threading.Timer? _timeline;

    /// <summary>HL_MEMLOG=1: private bytes, working set and managed size every 2 s in the log, to match growth with what the log says was happening.</summary>
    internal static void StartMemoryTimeline()
    {
        if (Environment.GetEnvironmentVariable("HL_MEMLOG") != "1") return;
        long last = 0;
        _timeline = new System.Threading.Timer(_ =>
        {
            using var me = System.Diagnostics.Process.GetCurrentProcess();
            long priv = me.PrivateMemorySize64 >> 20;
            if (Math.Abs(priv - last) >= 8) Log.Info($"MEMLINE private {priv} MB (was {last}), working set {me.WorkingSet64 >> 20} MB, managed {GC.GetTotalMemory(false) >> 20} MB");
            last = priv;
        }, null, 0, 1000);
    }

    internal static void LogMemoryMap(string at)
    {
        long image = 0, mapped = 0, priv = 0, privWritable = 0;
        var big = new List<(long Size, nint Base, uint Type, uint Protect)>();
        nint addr = 0;
        while (VirtualQuery(addr, out var mi, Marshal.SizeOf<MemInfo>()) != 0)
        {
            if (mi.State == 0x1000)
            {
                long size = mi.Size;
                if (mi.Type == 0x1000000) image += size; else if (mi.Type == 0x40000) mapped += size; else { priv += size; if ((mi.Protect & 0xC4) != 0) privWritable += size; }
                if (size >= 8 << 20) big.Add((size, mi.Base, mi.Type, mi.Protect));
            }
            long next = (long)mi.Base + (long)mi.Size;
            if (next <= (long)addr || next > 0x7FFFFFFE0000) break;
            addr = (nint)next;
        }
        var heaps = new nint[512]; uint hn = GetProcessHeaps(512, heaps);
        long hAlloc = 0, hCommit = 0; var top = new List<(long Alloc, long Commit)>();
        for (int i = 0; i < Math.Min(hn, 512); i++)
        {
            var hs = new HeapSummaryInfo { Cb = (uint)Marshal.SizeOf<HeapSummaryInfo>() };
            if (HeapSummary(heaps[i], 0, ref hs)) { hAlloc += (long)hs.Allocated; hCommit += (long)hs.Committed; top.Add(((long)hs.Allocated, (long)hs.Committed)); }
        }
        Log.Info($"MEMMAP {at}: {hn} win32 heaps, allocated {hAlloc >> 20} MB of {hCommit >> 20} MB committed; biggest: {string.Join(", ", top.OrderByDescending(t => t.Commit).Take(4).Select(t => $"{t.Alloc >> 20}/{t.Commit >> 20}"))}");
        Log.Info($"MEMMAP {at}: committed image {image >> 20} MB, mapped {mapped >> 20} MB, private {priv >> 20} MB (writable {privWritable >> 20} MB)");
        foreach (var b in big.OrderByDescending(x => x.Size).Take(12))
            Log.Info($"MEMMAP   {b.Size >> 20} MB at 0x{b.Base:X} type 0x{b.Type:X} protect 0x{b.Protect:X}");
    }
}
