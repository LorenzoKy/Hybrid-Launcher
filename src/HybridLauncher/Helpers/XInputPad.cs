using System.Runtime.InteropServices;

namespace HybridLauncher.Helpers;

/// <summary>
/// Shared XInput reader (via xinput1_4.dll's extended XInputGetStateEx #100, which also includes the Guide button).
/// Works reliably in unpackaged Win32 + WebView2 apps regardless of WebView2 child window focus. Disconnected slots are
/// probed at most once per second because querying empty XInput slots blocks several milliseconds on some drivers.
/// </summary>
public static class XInputPad
{
    [StructLayout(LayoutKind.Sequential)]
    public struct State
    {
        public uint Packet;
        public ushort Buttons;
        public byte LeftTrigger, RightTrigger;
        public short LX, LY, RX, RY;
    }

    public const ushort DPadUp = 0x0001;
    public const ushort DPadDown = 0x0002;
    public const ushort DPadLeft = 0x0004;
    public const ushort DPadRight = 0x0008;
    public const ushort Start = 0x0010;
    public const ushort Back = 0x0020;
    public const ushort LeftThumb = 0x0040;
    public const ushort RightThumb = 0x0080;
    public const ushort LeftShoulder = 0x0100;
    public const ushort RightShoulder = 0x0200;
    public const ushort Guide = 0x0400;
    public const ushort A = 0x1000;
    public const ushort B = 0x2000;
    public const ushort X = 0x4000;
    public const ushort Y = 0x8000;

    [DllImport("xinput1_4.dll", EntryPoint = "#100")]
    static extern int XInputGetStateEx(uint index, out State state);

    static readonly long[] NextProbeMs = new long[4];
    static readonly bool[] ConnectedSlots = new bool[4];

    public static bool TryGetState(uint slot, out State state)
    {
        state = default;
        if (slot >= 4) return false;
        long now = Environment.TickCount64;
        if (!ConnectedSlots[slot] && now < NextProbeMs[slot]) return false;

        try
        {
            if (XInputGetStateEx(slot, out state) == 0)
            {
                ConnectedSlots[slot] = true;
                return true;
            }
        }
        catch
        {
            NextProbeMs[slot] = now + 5000;
            ConnectedSlots[slot] = false;
            return false;
        }

        ConnectedSlots[slot] = false;
        NextProbeMs[slot] = now + 1000;
        return false;
    }

    /// <summary>True if at least one XInput controller (slots 0..3) is currently connected.</summary>
    public static bool AnyConnected()
    {
        bool any = false;
        for (uint i = 0; i < 4; i++)
            if (TryGetState(i, out _)) any = true;
        return any;
    }

    /// <summary>Returns the indices of currently connected XInput slots (0..3).</summary>
    public static List<int> ConnectedIndices()
    {
        var list = new List<int>(4);
        for (uint i = 0; i < 4; i++)
            if (TryGetState(i, out _)) list.Add((int)i);
        return list;
    }

    /// <summary>
    /// Reads all active XInput slots and merges them (taking whichever slot has active input or combining slots),
    /// so controllers assigned to slot 1..3 (common after Bluetooth reconnects or multiple adapters) still control the UI.
    /// </summary>
    public static bool TryReadMerged(out State merged)
    {
        merged = default;
        bool any = false;
        double bestL = 0, bestR = 0;
        for (uint i = 0; i < 4; i++)
        {
            if (!TryGetState(i, out var st)) continue;
            any = true;
            merged.Buttons |= (ushort)(st.Buttons & ~Guide);
            if (st.LeftTrigger > merged.LeftTrigger) merged.LeftTrigger = st.LeftTrigger;
            if (st.RightTrigger > merged.RightTrigger) merged.RightTrigger = st.RightTrigger;

            double lMag = Math.Abs((int)st.LX) + Math.Abs((int)st.LY);
            if (lMag > bestL) { bestL = lMag; merged.LX = st.LX; merged.LY = st.LY; }
            double rMag = Math.Abs((int)st.RX) + Math.Abs((int)st.RY);
            if (rMag > bestR) { bestR = rMag; merged.RX = st.RX; merged.RY = st.RY; }
        }
        return any;
    }

    /// <summary>True when any connected XInput controller currently has an active button press, trigger, or stick deflection.</summary>
    public static bool HasAnyInput()
    {
        for (uint i = 0; i < 4; i++)
        {
            if (!TryGetState(i, out var st)) continue;
            if ((st.Buttons & ~Guide) != 0 || st.LeftTrigger > 30 || st.RightTrigger > 30
                || Math.Abs((int)st.LX) > 12000 || Math.Abs((int)st.LY) > 12000
                || Math.Abs((int)st.RX) > 12000 || Math.Abs((int)st.RY) > 12000)
                return true;
        }
        return false;
    }
}
