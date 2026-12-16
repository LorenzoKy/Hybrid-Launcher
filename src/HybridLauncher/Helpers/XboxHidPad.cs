using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using HybridLauncher.Core;
using Microsoft.Win32.SafeHandles;

namespace HybridLauncher.Helpers;

/// <summary>
/// Descriptor-driven Raw HID reader for Xbox-family gamepads (UsagePage 0x01 / Usage 0x05).
/// Uses HidP_GetCaps, HidP_GetButtonCaps, HidP_GetValueCaps, HidP_GetUsages, and HidP_GetUsageValue
/// so any Xbox-family controller (xusb22.sys, Xbox One/Series USB or Bluetooth, XInput-compatible HID)
/// decodes cleanly without hardcoded report offsets. Used as a fallback when Windows 11 FSE zeroes
/// XInput and Windows.Gaming.Input for unpackaged processes while hidclass.sys still streams live reports.
/// </summary>
public static class XboxHidPad
{
    public readonly struct State : IEquatable<State>
    {
        public readonly ushort Buttons;
        public readonly double LX, LY, RX, RY, LT, RT;

        public State(ushort buttons, double lx, double ly, double rx, double ry, double lt, double rt)
        {
            Buttons = buttons;
            LX = lx;
            LY = ly;
            RX = rx;
            RY = ry;
            LT = lt;
            RT = rt;
        }

        public bool HasActivity =>
            Buttons != 0
            || Math.Abs(LX) > 0.2 || Math.Abs(LY) > 0.2 || Math.Abs(RX) > 0.2 || Math.Abs(RY) > 0.2
            || LT > 0.1 || RT > 0.1;

        public bool Equals(State other) =>
            Buttons == other.Buttons
            && LX == other.LX && LY == other.LY
            && RX == other.RX && RY == other.RY
            && LT == other.LT && RT == other.RT;

        public override bool Equals(object? obj) => obj is State s && Equals(s);
        public override int GetHashCode() => HashCode.Combine(Buttons, LX, LY, RX, RY, LT, RT);
        public static bool operator ==(State left, State right) => left.Equals(right);
        public static bool operator !=(State left, State right) => !left.Equals(right);
    }

    enum TriggerMode { None, MergedZ, Separate }

    readonly struct AxisCap
    {
        public readonly ushort UsagePage;
        public readonly ushort Usage;
        public readonly ushort LinkCollection;
        public readonly ushort BitSize;
        public readonly int LogicalMin;
        public readonly int LogicalMax;
        public readonly bool HasNull;

        public AxisCap(ushort usagePage, ushort usage, ushort linkCollection, ushort bitSize, int logicalMin, int logicalMax, bool hasNull)
        {
            UsagePage = usagePage;
            Usage = usage;
            LinkCollection = linkCollection;
            BitSize = bitSize;
            LogicalMin = logicalMin;
            LogicalMax = logicalMax;
            HasNull = hasNull;
        }
    }

    sealed class DescriptorMap
    {
        public int InputReportByteLength;
        public int ButtonCount;
        public ushort MinButtonUsage;
        public ushort MaxButtonUsage;
        public bool HasButtonPage;
        public bool HasConsumerBack;
        public bool HasDesktopDpad;
        public bool UseExtendedXboxButtons;
        public AxisCap? LX;
        public AxisCap? LY;
        public AxisCap? RX;
        public AxisCap? RY;
        public AxisCap? LT;
        public AxisCap? RT;
        public AxisCap? MergedZ;
        public AxisCap? Hat;
        public TriggerMode Triggers;

        public string Summary()
        {
            var parts = new List<string>(6);
            if (HasButtonPage)
            {
                string mapKind = UseExtendedXboxButtons ? "xbox15" : "xbox10";
                parts.Add($"buttons={ButtonCount}({MinButtonUsage}..{MaxButtonUsage},{mapKind})");
            }
            if (HasConsumerBack) parts.Add("consumerBack=0x0224");
            if (HasDesktopDpad) parts.Add("dpadButtons=0x90..0x93");
            if (Hat is { } h) parts.Add($"hat={h.LogicalMin}..{h.LogicalMax}");

            var axes = new List<string>(4);
            if (LX is not null) axes.Add("LX");
            if (LY is not null) axes.Add("LY");
            if (RX is not null) axes.Add("RX");
            if (RY is not null) axes.Add("RY");
            if (axes.Count > 0) parts.Add("axes=" + string.Join(",", axes));

            parts.Add(Triggers switch
            {
                TriggerMode.MergedZ => "triggers=merged-Z",
                TriggerMode.Separate => "triggers=separate",
                _ => "triggers=none",
            });

            return string.Join(" ", parts);
        }
    }

    /// <summary>Owns one native HID preparsed data pointer and guarantees it is freed at most once.</summary>
    sealed class PreparsedGuard
    {
        IntPtr _ptr;
        public PreparsedGuard(IntPtr ptr) => _ptr = ptr;
        public IntPtr Pointer => Volatile.Read(ref _ptr);
        public void FreeOnce()
        {
            var p = Interlocked.Exchange(ref _ptr, IntPtr.Zero);
            if (p != IntPtr.Zero)
            {
                try { HidD_FreePreparsedData(p); } catch { }
            }
        }
    }

    const ushort SonyVid = 0x054C;
    const ushort MicrosoftVid = 0x045E;
    const ushort UsagePageGenericDesktop = 0x01;
    const ushort UsagePageSimulation = 0x02;
    const ushort UsagePageButton = 0x09;
    const ushort UsagePageConsumer = 0x0C;
    const ushort UsageGamepad = 0x05;
    const ushort UsageX = 0x30;
    const ushort UsageY = 0x31;
    const ushort UsageZ = 0x32;
    const ushort UsageRx = 0x33;
    const ushort UsageRy = 0x34;
    const ushort UsageRz = 0x35;
    const ushort UsageHatSwitch = 0x39;
    const ushort UsageDpadUp = 0x90;
    const ushort UsageDpadDown = 0x91;
    const ushort UsageDpadRight = 0x92;
    const ushort UsageDpadLeft = 0x93;
    const ushort UsageAccelerator = 0xC4;
    const ushort UsageBrake = 0xC5;
    const ushort UsageAcBack = 0x0224;

    const int HidPInput = 0;
    const int HidPStatusSuccess = 0x00110000;

    const uint GenericRead = 0x80000000;
    const uint FileShareReadWrite = 0x00000001 | 0x00000002;
    const uint OpenExisting = 3;
    const uint FileFlagOverlapped = 0x40000000;
    const uint DigcfPresent = 0x02;
    const uint DigcfDeviceInterface = 0x10;
    const int ErrorIoPending = 997;

    static readonly object Gate = new();
    static SafeFileHandle? _handle;
    static PreparsedGuard? _preparsed;
    static DescriptorMap? _map;
    static string? _productName;
    static State _latest;
    static bool _hasState;
    static long _lastActivityTick;
    static long _lastScanTick;
    static bool _startupLogged;
    static bool _shutdown;
    static Thread? _readerThread;
    static ManualResetEventSlim? _stopEvent;

    public static bool AnyConnected()
    {
        lock (Gate) return _handle is { IsInvalid: false, IsClosed: false };
    }

    public static string? ConnectedName()
    {
        lock (Gate) return _handle is { IsInvalid: false, IsClosed: false } ? _productName : null;
    }

    public static bool TryRead(out State state) => TryRead(out state, out _);

    public static bool TryRead(out State state, out long lastActivityTick)
    {
        lock (Gate)
        {
            if (_handle is { IsInvalid: false, IsClosed: false } && _hasState)
            {
                if (_latest.HasActivity)
                    _lastActivityTick = Environment.TickCount64;
                state = _latest;
                lastActivityTick = _lastActivityTick;
                return true;
            }
        }
        state = default;
        lastActivityTick = 0;
        return false;
    }

    public static bool HasRecentActivity(long windowMs = 500)
    {
        lock (Gate)
        {
            if (_handle is not { IsInvalid: false, IsClosed: false } || !_hasState) return false;
            if (_latest.HasActivity)
            {
                _lastActivityTick = Environment.TickCount64;
                return true;
            }
            return _lastActivityTick > 0 && Environment.TickCount64 - _lastActivityTick <= windowMs;
        }
    }

    public static void Refresh()
    {
        lock (Gate)
        {
            if (_shutdown) return;
            if (_handle is { IsInvalid: false, IsClosed: false }) return;
            long now = Environment.TickCount64;
            if (_startupLogged && now - _lastScanTick < 1000) return;
            _lastScanTick = now;

            bool firstScan = !_startupLogged;
            _startupLogged = true;

            if (!TryOpenFirstXboxPad(
                    out var handle, out IntPtr preparsedPtr, out var map,
                    out ushort vid, out ushort pid, out string name,
                    out int matchedIfaces, out int openFailCount, out int lastOpenErr)
                || handle is null || preparsedPtr == IntPtr.Zero || map is null)
            {
                if (firstScan)
                {
                    if (openFailCount > 0)
                        Log.Info($"Xbox HID: open=FAIL matched={matchedIfaces} openErrors={openFailCount} lastWin32Err={lastOpenErr}");
                    else
                        Log.Info($"Xbox HID: open=NONE matched={matchedIfaces} (no non-Sony UsagePage 0x01 Usage 0x05 gamepad)");
                }
                return;
            }

            var guard = new PreparsedGuard(preparsedPtr);
            _handle = handle;
            _preparsed = guard;
            _map = map;
            _productName = name;
            _latest = default;
            _hasState = false;
            _lastActivityTick = 0;
            _stopEvent?.Dispose();
            _stopEvent = new ManualResetEventSlim(false);
            var ev = _stopEvent;

            _readerThread = new Thread(() => ReaderLoop(handle, guard, map, ev))
            {
                IsBackground = true,
                Name = "XboxHidPadReader",
            };
            _readerThread.Start();
            Log.Info($"Xbox HID: open=OK name=\"{name}\" vid=0x{vid:X4} pid=0x{pid:X4} reportLen={map.InputReportByteLength}B controls=[{map.Summary()}]");
        }
    }

    /// <summary>Stops the HID reader cleanly without marking permanent process shutdown (used when FSE mode is toggled off).</summary>
    public static void Stop() => StopCore(permanent: false);

    public static void Shutdown() => StopCore(permanent: true);

    static void StopCore(bool permanent)
    {
        Thread? joinThread = null;
        lock (Gate)
        {
            if (permanent) _shutdown = true;
            _stopEvent?.Set();
            if (_handle is { IsInvalid: false, IsClosed: false } h)
            {
                try { CancelIoEx(h, IntPtr.Zero); } catch { }
            }
            joinThread = _readerThread;
            _readerThread = null;
        }
        bool joined = true;
        if (joinThread is not null)
        {
            try { joined = joinThread.Join(300); } catch { joined = false; }
        }
        lock (Gate)
        {
            // Only free handle/preparsed here if the reader thread already exited; otherwise ReaderLoop's finally owns cleanup.
            if (joined)
            {
                if (_handle is { IsInvalid: false, IsClosed: false } h)
                {
                    try { h.Dispose(); } catch { }
                }
                _preparsed?.FreeOnce();
            }
            _handle = null;
            _preparsed = null;
            _map = null;
            _productName = null;
            _hasState = false;
            _lastActivityTick = 0;
            if (!permanent) _startupLogged = false;
        }
    }

    static unsafe void ReaderLoop(SafeFileHandle handle, PreparsedGuard preparsed, DescriptorMap map, ManualResetEventSlim stop)
    {
        int readLen = Math.Max(map.InputReportByteLength, 1);
        byte[] buf = GC.AllocateArray<byte>(readLen, pinned: true);
        ushort[] usageBuf = new ushort[Math.Max(map.ButtonCount + 16, 64)];
        using var ioWait = new ManualResetEvent(false);
        nint evHandle = ioWait.SafeWaitHandle.DangerousGetHandle();
        bool prevActive = false;

        try
        {
            fixed (byte* pBuf = buf)
            {
                while (!stop.IsSet && !handle.IsClosed && !handle.IsInvalid)
                {
                    ioWait.Reset();
                    var overlapped = new NativeOverlapped { EventHandle = evHandle };
                    bool ok = ReadFile(handle, pBuf, (uint)readLen, out uint read, ref overlapped);
                    if (!ok)
                    {
                        int err = Marshal.GetLastWin32Error();
                        if (err == ErrorIoPending)
                        {
                            int signaled = WaitHandle.WaitAny([ioWait, stop.WaitHandle]);
                            if (signaled != 0)
                            {
                                try { CancelIoEx(handle, IntPtr.Zero); } catch { }
                                try { GetOverlappedResult(handle, ref overlapped, out _, true); } catch { }
                                break;
                            }
                            if (!GetOverlappedResult(handle, ref overlapped, out read, false))
                                break;
                        }
                        else
                        {
                            break;
                        }
                    }

                    IntPtr pp = preparsed.Pointer;
                    if (pp == IntPtr.Zero) break;

                    if (read > 0 && TryDecodeReport(pp, map, buf, (int)read, usageBuf, out var parsed))
                    {
                        bool nowActive = parsed.HasActivity;
                        long tick = Environment.TickCount64;
                        lock (Gate)
                        {
                            if (!ReferenceEquals(_handle, handle)) break;
                            _latest = parsed;
                            _hasState = true;
                            if (nowActive || prevActive)
                                _lastActivityTick = tick;
                        }
                        prevActive = nowActive;
                    }
                }
            }
        }
        catch { }
        finally
        {
            lock (Gate)
            {
                if (ReferenceEquals(_handle, handle))
                {
                    _handle = null;
                    _preparsed = null;
                    _map = null;
                    _productName = null;
                    _hasState = false;
                    _lastActivityTick = 0;
                }
            }
            try { handle.Dispose(); } catch { }
            preparsed.FreeOnce();
        }
    }

    static bool TryDecodeReport(IntPtr preparsed, DescriptorMap map, byte[] report, int len, ushort[] usageBuf, out State state)
    {
        state = default;
        if (len <= 0) return false;

        uint reportLen = (uint)len;
        ushort buttons = 0;

        if (map.HasButtonPage)
        {
            uint count = (uint)usageBuf.Length;
            int st = HidP_GetUsages(HidPInput, UsagePageButton, 0, usageBuf, ref count, preparsed, report, reportLen);
            if (st == HidPStatusSuccess)
            {
                for (int i = 0; i < count; i++)
                    buttons |= MapButtonUsage(usageBuf[i], map.UseExtendedXboxButtons);
            }
            else if (st != unchecked((int)0xC0110004)) // HIDP_STATUS_USAGE_NOT_FOUND
            {
                if (st == unchecked((int)0xC011000A)) // HIDP_STATUS_INCOMPATIBLE_REPORT_ID
                    return false;
            }
        }

        if (map.HasConsumerBack)
        {
            uint count = (uint)usageBuf.Length;
            if (HidP_GetUsages(HidPInput, UsagePageConsumer, 0, usageBuf, ref count, preparsed, report, reportLen) == HidPStatusSuccess)
            {
                for (int i = 0; i < count; i++)
                {
                    if (usageBuf[i] == UsageAcBack)
                        buttons |= XInputPad.Back;
                }
            }
        }

        if (map.HasDesktopDpad)
        {
            uint count = (uint)usageBuf.Length;
            if (HidP_GetUsages(HidPInput, UsagePageGenericDesktop, 0, usageBuf, ref count, preparsed, report, reportLen) == HidPStatusSuccess)
            {
                for (int i = 0; i < count; i++)
                {
                    buttons |= usageBuf[i] switch
                    {
                        UsageDpadUp => XInputPad.DPadUp,
                        UsageDpadDown => XInputPad.DPadDown,
                        UsageDpadRight => XInputPad.DPadRight,
                        UsageDpadLeft => XInputPad.DPadLeft,
                        _ => (ushort)0,
                    };
                }
            }
        }

        if (map.Hat is { } hat)
        {
            int st = HidP_GetUsageValue(HidPInput, hat.UsagePage, hat.LinkCollection, hat.Usage, out uint rawHat, preparsed, report, reportLen);
            if (st == HidPStatusSuccess)
            {
                ResolveBounds(hat, out long min, out long max, out bool isSigned);
                long val = DecodeRawValue(rawHat, hat.BitSize, isSigned);
                if (val >= min && val <= max)
                {
                    long span = max - min + 1;
                    int pos = (int)(val - min);
                    if (span == 8)
                    {
                        if (pos is 0 or 1 or 7) buttons |= XInputPad.DPadUp;
                        if (pos is 1 or 2 or 3) buttons |= XInputPad.DPadRight;
                        if (pos is 3 or 4 or 5) buttons |= XInputPad.DPadDown;
                        if (pos is 5 or 6 or 7) buttons |= XInputPad.DPadLeft;
                    }
                    else if (span == 4)
                    {
                        if (pos == 0) buttons |= XInputPad.DPadUp;
                        else if (pos == 1) buttons |= XInputPad.DPadRight;
                        else if (pos == 2) buttons |= XInputPad.DPadDown;
                        else if (pos == 3) buttons |= XInputPad.DPadLeft;
                    }
                }
            }
            else if (st == unchecked((int)0xC011000A))
            {
                return false;
            }
        }

        double lx = ReadStickAxis(preparsed, map.LX, report, reportLen, invert: false);
        double ly = ReadStickAxis(preparsed, map.LY, report, reportLen, invert: true);
        double rx = ReadStickAxis(preparsed, map.RX, report, reportLen, invert: false);
        double ry = ReadStickAxis(preparsed, map.RY, report, reportLen, invert: true);

        double lt = 0, rt = 0;
        if (map.Triggers == TriggerMode.MergedZ && map.MergedZ is { } mz)
        {
            double z = ReadStickAxis(preparsed, mz, report, reportLen, invert: false);
            if (z > 0) lt = z;
            else if (z < 0) rt = -z;
        }
        else if (map.Triggers == TriggerMode.Separate)
        {
            lt = ReadTriggerAxis(preparsed, map.LT, report, reportLen);
            rt = ReadTriggerAxis(preparsed, map.RT, report, reportLen);
        }

        state = new State(buttons, lx, ly, rx, ry, lt, rt);
        return true;
    }

    static ushort MapButtonUsage(ushort usage, bool extendedXbox15)
    {
        if (extendedXbox15)
        {
            return usage switch
            {
                1 => XInputPad.A,
                2 => XInputPad.B,
                4 => XInputPad.X,
                5 => XInputPad.Y,
                7 => XInputPad.LeftShoulder,
                8 => XInputPad.RightShoulder,
                11 => XInputPad.Back,
                12 => XInputPad.Start,
                14 => XInputPad.LeftThumb,
                15 => XInputPad.RightThumb,
                _ => 0,
            };
        }

        return usage switch
        {
            1 => XInputPad.A,
            2 => XInputPad.B,
            3 => XInputPad.X,
            4 => XInputPad.Y,
            5 => XInputPad.LeftShoulder,
            6 => XInputPad.RightShoulder,
            7 => XInputPad.Back,
            8 => XInputPad.Start,
            9 => XInputPad.LeftThumb,
            10 => XInputPad.RightThumb,
            _ => 0,
        };
    }

    static double ReadStickAxis(IntPtr preparsed, AxisCap? maybeCap, byte[] report, uint reportLen, bool invert)
    {
        if (maybeCap is not { } cap) return 0.0;
        if (HidP_GetUsageValue(HidPInput, cap.UsagePage, cap.LinkCollection, cap.Usage, out uint raw, preparsed, report, reportLen) != HidPStatusSuccess)
            return 0.0;

        ResolveBounds(cap, out long min, out long max, out bool isSigned);
        if (max <= min) return 0.0;

        long val = DecodeRawValue(raw, cap.BitSize, isSigned);
        double mid = (min + max) * 0.5;
        double half = (max - min) * 0.5;
        double v = Math.Clamp((val - mid) / half, -1.0, 1.0);
        if (invert) v = -v;
        return Math.Abs(v) < 0.04 ? 0.0 : v;
    }

    static double ReadTriggerAxis(IntPtr preparsed, AxisCap? maybeCap, byte[] report, uint reportLen)
    {
        if (maybeCap is not { } cap) return 0.0;
        if (HidP_GetUsageValue(HidPInput, cap.UsagePage, cap.LinkCollection, cap.Usage, out uint raw, preparsed, report, reportLen) != HidPStatusSuccess)
            return 0.0;

        ResolveBounds(cap, out long min, out long max, out bool isSigned);
        if (max <= min) return 0.0;

        long val = DecodeRawValue(raw, cap.BitSize, isSigned);
        double v = Math.Clamp((val - min) / (double)(max - min), 0.0, 1.0);
        return v < 0.02 ? 0.0 : v;
    }

    static void ResolveBounds(AxisCap cap, out long min, out long max, out bool isSigned)
    {
        if (cap.LogicalMin == 0 && cap.LogicalMax < 0 && cap.BitSize is > 0 and <= 31)
        {
            min = 0;
            max = (1L << cap.BitSize) - 1;
            isSigned = false;
            return;
        }
        if (cap.LogicalMax <= cap.LogicalMin && cap.BitSize is > 0 and <= 31)
        {
            min = 0;
            max = (1L << cap.BitSize) - 1;
            isSigned = false;
            return;
        }
        min = cap.LogicalMin;
        max = cap.LogicalMax;
        isSigned = cap.LogicalMin < 0;
    }

    static long DecodeRawValue(uint raw, ushort bitSize, bool isSigned)
    {
        if (!isSigned) return raw;
        if (bitSize is > 0 and < 32)
        {
            uint signBit = 1u << (bitSize - 1);
            return (raw & signBit) != 0 ? (long)unchecked((int)(raw | (~0u << bitSize))) : raw;
        }
        return unchecked((int)raw);
    }

    static DescriptorMap? ParseDescriptor(IntPtr preparsed, in HIDP_CAPS caps)
    {
        var map = new DescriptorMap
        {
            InputReportByteLength = caps.InputReportByteLength,
            MinButtonUsage = ushort.MaxValue,
        };

        if (caps.NumberInputButtonCaps > 0)
        {
            ushort btnLen = caps.NumberInputButtonCaps;
            var btnCaps = new HIDP_BUTTON_CAPS[btnLen];
            if (HidP_GetButtonCaps(HidPInput, btnCaps, ref btnLen, preparsed) == HidPStatusSuccess)
            {
                for (int i = 0; i < btnLen; i++)
                {
                    var bc = btnCaps[i];
                    ushort uMin = bc.UsageMin;
                    ushort uMax = bc.IsRange != 0 ? bc.UsageMax : bc.UsageMin;
                    if (uMax < uMin) uMax = uMin;

                    if (bc.UsagePage == UsagePageButton)
                    {
                        map.HasButtonPage = true;
                        map.ButtonCount += (uMax - uMin) + 1;
                        if (uMin < map.MinButtonUsage) map.MinButtonUsage = uMin;
                        if (uMax > map.MaxButtonUsage) map.MaxButtonUsage = uMax;
                    }
                    else if (bc.UsagePage == UsagePageConsumer)
                    {
                        if (UsageAcBack >= uMin && UsageAcBack <= uMax)
                            map.HasConsumerBack = true;
                    }
                    else if (bc.UsagePage == UsagePageGenericDesktop)
                    {
                        if (uMin <= UsageDpadLeft && uMax >= UsageDpadUp)
                            map.HasDesktopDpad = true;
                    }
                }
            }
        }

        if (map.MinButtonUsage == ushort.MaxValue) map.MinButtonUsage = 0;
        map.UseExtendedXboxButtons = map.HasConsumerBack || map.MaxButtonUsage >= 14;

        AxisCap? capX = null, capY = null, capZ = null, capRx = null, capRy = null, capRz = null;
        AxisCap? capBrake = null, capAccel = null, capHat = null;

        if (caps.NumberInputValueCaps > 0)
        {
            ushort valLen = caps.NumberInputValueCaps;
            var valCaps = new HIDP_VALUE_CAPS[valLen];
            if (HidP_GetValueCaps(HidPInput, valCaps, ref valLen, preparsed) == HidPStatusSuccess)
            {
                for (int i = 0; i < valLen; i++)
                {
                    var vc = valCaps[i];
                    ushort uMin = vc.UsageMin;
                    ushort uMax = vc.IsRange != 0 ? vc.UsageMax : vc.UsageMin;
                    if (uMax < uMin) uMax = uMin;

                    for (ushort u = uMin; u <= uMax; u++)
                    {
                        var ac = new AxisCap(vc.UsagePage, u, vc.LinkCollection, vc.BitSize, vc.LogicalMin, vc.LogicalMax, vc.HasNull != 0);
                        if (vc.UsagePage == UsagePageGenericDesktop)
                        {
                            switch (u)
                            {
                                case UsageX: capX ??= ac; break;
                                case UsageY: capY ??= ac; break;
                                case UsageZ: capZ ??= ac; break;
                                case UsageRx: capRx ??= ac; break;
                                case UsageRy: capRy ??= ac; break;
                                case UsageRz: capRz ??= ac; break;
                                case UsageHatSwitch: capHat ??= ac; break;
                            }
                        }
                        else if (vc.UsagePage == UsagePageSimulation)
                        {
                            switch (u)
                            {
                                case UsageBrake: capBrake ??= ac; break;
                                case UsageAccelerator: capAccel ??= ac; break;
                            }
                        }
                    }
                }
            }
        }

        map.LX = capX;
        map.LY = capY;
        map.Hat = capHat;

        if (capRx is not null || capRy is not null)
        {
            map.RX = capRx;
            map.RY = capRy;
            if (capBrake is not null || capAccel is not null)
            {
                map.LT = capBrake;
                map.RT = capAccel;
                map.Triggers = TriggerMode.Separate;
            }
            else if (capZ is not null && capRz is not null)
            {
                map.LT = capZ;
                map.RT = capRz;
                map.Triggers = TriggerMode.Separate;
            }
            else if (capZ is not null)
            {
                map.MergedZ = capZ;
                map.Triggers = TriggerMode.MergedZ;
            }
        }
        else if (capZ is not null || capRz is not null)
        {
            map.RX = capZ;
            map.RY = capRz;
            if (capBrake is not null || capAccel is not null)
            {
                map.LT = capBrake;
                map.RT = capAccel;
                map.Triggers = TriggerMode.Separate;
            }
        }
        else if (capBrake is not null || capAccel is not null)
        {
            map.LT = capBrake;
            map.RT = capAccel;
            map.Triggers = TriggerMode.Separate;
        }

        bool anyControl = map.HasButtonPage || map.Hat is not null || map.HasDesktopDpad || map.LX is not null || map.LY is not null;
        return anyControl ? map : null;
    }

    static bool IsSonyDevice(ushort vid) => vid == SonyVid;

    static string ReadProductName(SafeFileHandle handle, ushort vid, ushort pid)
    {
        try
        {
            var sb = new StringBuilder(128);
            if (HidD_GetProductString(handle, sb, (uint)(sb.Capacity * 2)) && sb.Length > 0)
                return sb.ToString().Trim();
        }
        catch { }
        return vid == MicrosoftVid ? $"Xbox Controller (0x{pid:X4})" : $"HID Gamepad ({vid:X4}:{pid:X4})";
    }

    static bool TryOpenFirstXboxPad(
        out SafeFileHandle? outHandle,
        out IntPtr outPreparsed,
        out DescriptorMap? outMap,
        out ushort outVid,
        out ushort outPid,
        out string outName,
        out int matchedIfaces,
        out int openFailCount,
        out int lastOpenErr)
    {
        outHandle = null;
        outPreparsed = IntPtr.Zero;
        outMap = null;
        outVid = 0;
        outPid = 0;
        outName = "";
        matchedIfaces = 0;
        openFailCount = 0;
        lastOpenErr = 0;

        int bestScore = int.MinValue;

        HidD_GetHidGuid(out Guid hidGuid);
        IntPtr devInfo = SetupDiGetClassDevs(ref hidGuid, IntPtr.Zero, IntPtr.Zero, DigcfPresent | DigcfDeviceInterface);
        if (devInfo == new IntPtr(-1)) return false;

        try
        {
            uint idx = 0;
            var iface = new SP_DEVICE_INTERFACE_DATA { cbSize = (uint)Marshal.SizeOf<SP_DEVICE_INTERFACE_DATA>() };
            while (SetupDiEnumDeviceInterfaces(devInfo, IntPtr.Zero, ref hidGuid, idx++, ref iface))
            {
                SetupDiGetDeviceInterfaceDetail(devInfo, ref iface, IntPtr.Zero, 0, out uint reqSize, IntPtr.Zero);
                if (reqSize <= 4 || reqSize > 4096) continue;

                IntPtr detailBuf = Marshal.AllocHGlobal((int)reqSize);
                try
                {
                    Marshal.WriteInt32(detailBuf, IntPtr.Size == 8 ? 8 : 6);
                    if (!SetupDiGetDeviceInterfaceDetail(devInfo, ref iface, detailBuf, reqSize, out _, IntPtr.Zero))
                        continue;

                    string? path = Marshal.PtrToStringUni(IntPtr.Add(detailBuf, 4));
                    if (string.IsNullOrEmpty(path)) continue;

                    var handle = CreateFile(path, GenericRead, FileShareReadWrite, IntPtr.Zero, OpenExisting, FileFlagOverlapped, IntPtr.Zero);
                    if (handle.IsInvalid)
                    {
                        int err = Marshal.GetLastWin32Error();
                        if (path.Contains("ig_", StringComparison.OrdinalIgnoreCase))
                        {
                            openFailCount++;
                            lastOpenErr = err;
                        }
                        handle.Dispose();
                        continue;
                    }

                    bool kept = false;
                    IntPtr preparsed = IntPtr.Zero;
                    try
                    {
                        var attrs = new HIDD_ATTRIBUTES { Size = (uint)Marshal.SizeOf<HIDD_ATTRIBUTES>() };
                        if (!HidD_GetAttributes(handle, ref attrs)) continue;
                        if (IsSonyDevice(attrs.VendorID)) continue;
                        if (!HidD_GetPreparsedData(handle, out preparsed) || preparsed == IntPtr.Zero) continue;
                        if (HidP_GetCaps(preparsed, out HIDP_CAPS caps) != HidPStatusSuccess) continue;
                        if (caps.UsagePage != UsagePageGenericDesktop || caps.Usage != UsageGamepad || caps.InputReportByteLength == 0)
                            continue;

                        matchedIfaces++;
                        var map = ParseDescriptor(preparsed, in caps);
                        if (map is null) continue;

                        int score = map.ButtonCount;
                        if (attrs.VendorID == MicrosoftVid) score += 100;
                        if (path.Contains("&ig_", StringComparison.OrdinalIgnoreCase)) score += 100;
                        if (map.Hat is not null) score += 10;
                        if (map.LX is not null && map.LY is not null) score += 10;

                        if (score > bestScore)
                        {
                            if (outHandle is not null) { try { outHandle.Dispose(); } catch { } }
                            if (outPreparsed != IntPtr.Zero) { try { HidD_FreePreparsedData(outPreparsed); } catch { } }

                            bestScore = score;
                            outHandle = handle;
                            outPreparsed = preparsed;
                            outMap = map;
                            outVid = attrs.VendorID;
                            outPid = attrs.ProductID;
                            outName = ReadProductName(handle, attrs.VendorID, attrs.ProductID);
                            kept = true;
                        }
                    }
                    finally
                    {
                        if (!kept)
                        {
                            if (preparsed != IntPtr.Zero)
                            {
                                try { HidD_FreePreparsedData(preparsed); } catch { }
                            }
                            handle.Dispose();
                        }
                    }
                }
                finally
                {
                    Marshal.FreeHGlobal(detailBuf);
                }
            }
        }
        finally
        {
            SetupDiDestroyDeviceInfoList(devInfo);
        }

        return outHandle is not null && outPreparsed != IntPtr.Zero && outMap is not null;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct SP_DEVICE_INTERFACE_DATA
    {
        public uint cbSize;
        public Guid InterfaceClassGuid;
        public uint Flags;
        public UIntPtr Reserved;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct HIDD_ATTRIBUTES
    {
        public uint Size;
        public ushort VendorID;
        public ushort ProductID;
        public ushort VersionNumber;
    }

    [StructLayout(LayoutKind.Sequential)]
    struct HIDP_CAPS
    {
        public ushort Usage;
        public ushort UsagePage;
        public ushort InputReportByteLength;
        public ushort OutputReportByteLength;
        public ushort FeatureReportByteLength;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 17)]
        public ushort[] Reserved;
        public ushort NumberLinkCollectionNodes;
        public ushort NumberInputButtonCaps;
        public ushort NumberInputValueCaps;
        public ushort NumberInputDataIndices;
        public ushort NumberOutputButtonCaps;
        public ushort NumberOutputValueCaps;
        public ushort NumberOutputDataIndices;
        public ushort NumberFeatureButtonCaps;
        public ushort NumberFeatureValueCaps;
        public ushort NumberFeatureDataIndices;
    }

    [StructLayout(LayoutKind.Explicit, Size = 72)]
    struct HIDP_BUTTON_CAPS
    {
        [FieldOffset(0)] public ushort UsagePage;
        [FieldOffset(2)] public byte ReportID;
        [FieldOffset(3)] public byte IsAlias;
        [FieldOffset(4)] public ushort BitField;
        [FieldOffset(6)] public ushort LinkCollection;
        [FieldOffset(8)] public ushort LinkUsage;
        [FieldOffset(10)] public ushort LinkUsagePage;
        [FieldOffset(12)] public byte IsRange;
        [FieldOffset(13)] public byte IsStringRange;
        [FieldOffset(14)] public byte IsDesignatorRange;
        [FieldOffset(15)] public byte IsAbsolute;
        [FieldOffset(56)] public ushort UsageMin;
        [FieldOffset(58)] public ushort UsageMax;
        [FieldOffset(68)] public ushort DataIndexMin;
        [FieldOffset(70)] public ushort DataIndexMax;
    }

    [StructLayout(LayoutKind.Explicit, Size = 72)]
    struct HIDP_VALUE_CAPS
    {
        [FieldOffset(0)] public ushort UsagePage;
        [FieldOffset(2)] public byte ReportID;
        [FieldOffset(3)] public byte IsAlias;
        [FieldOffset(4)] public ushort BitField;
        [FieldOffset(6)] public ushort LinkCollection;
        [FieldOffset(8)] public ushort LinkUsage;
        [FieldOffset(10)] public ushort LinkUsagePage;
        [FieldOffset(12)] public byte IsRange;
        [FieldOffset(13)] public byte IsStringRange;
        [FieldOffset(14)] public byte IsDesignatorRange;
        [FieldOffset(15)] public byte IsAbsolute;
        [FieldOffset(16)] public byte HasNull;
        [FieldOffset(18)] public ushort BitSize;
        [FieldOffset(20)] public ushort ReportCount;
        [FieldOffset(40)] public int LogicalMin;
        [FieldOffset(44)] public int LogicalMax;
        [FieldOffset(48)] public int PhysicalMin;
        [FieldOffset(52)] public int PhysicalMax;
        [FieldOffset(56)] public ushort UsageMin;
        [FieldOffset(58)] public ushort UsageMax;
        [FieldOffset(68)] public ushort DataIndexMin;
        [FieldOffset(70)] public ushort DataIndexMax;
    }

    [DllImport("hid.dll")]
    static extern void HidD_GetHidGuid(out Guid hidGuid);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_GetAttributes(SafeFileHandle hidDeviceObject, ref HIDD_ATTRIBUTES attributes);

    [DllImport("hid.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_GetProductString(SafeFileHandle hidDeviceObject, StringBuilder buffer, uint bufferLength);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_GetPreparsedData(SafeFileHandle hidDeviceObject, out IntPtr preparsedData);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_FreePreparsedData(IntPtr preparsedData);

    [DllImport("hid.dll")]
    static extern int HidP_GetCaps(IntPtr preparsedData, out HIDP_CAPS capabilities);

    [DllImport("hid.dll")]
    static extern int HidP_GetButtonCaps(int reportType, [Out] HIDP_BUTTON_CAPS[] buttonCaps, ref ushort buttonCapsLength, IntPtr preparsedData);

    [DllImport("hid.dll")]
    static extern int HidP_GetValueCaps(int reportType, [Out] HIDP_VALUE_CAPS[] valueCaps, ref ushort valueCapsLength, IntPtr preparsedData);

    [DllImport("hid.dll")]
    static extern int HidP_GetUsages(int reportType, ushort usagePage, ushort linkCollection, [Out] ushort[] usageList, ref uint usageLength, IntPtr preparsedData, byte[] report, uint reportLength);

    [DllImport("hid.dll")]
    static extern int HidP_GetUsageValue(int reportType, ushort usagePage, ushort linkCollection, ushort usage, out uint usageValue, IntPtr preparsedData, byte[] report, uint reportLength);

    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern IntPtr SetupDiGetClassDevs(ref Guid classGuid, IntPtr enumerator, IntPtr hwndParent, uint flags);

    [DllImport("setupapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool SetupDiEnumDeviceInterfaces(IntPtr deviceInfoSet, IntPtr deviceInfoData, ref Guid interfaceClassGuid, uint memberIndex, ref SP_DEVICE_INTERFACE_DATA deviceInterfaceData);

    [DllImport("setupapi.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool SetupDiGetDeviceInterfaceDetail(IntPtr deviceInfoSet, ref SP_DEVICE_INTERFACE_DATA deviceInterfaceData, IntPtr deviceInterfaceDetailData, uint deviceInterfaceDetailDataSize, out uint requiredSize, IntPtr deviceInfoData);

    [DllImport("setupapi.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool SetupDiDestroyDeviceInfoList(IntPtr deviceInfoSet);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    static extern SafeFileHandle CreateFile(string fileName, uint desiredAccess, uint shareMode, IntPtr securityAttributes, uint creationDisposition, uint flagsAndAttributes, IntPtr templateFile);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern unsafe bool ReadFile(SafeFileHandle hFile, byte* lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, ref NativeOverlapped lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern unsafe bool GetOverlappedResult(SafeFileHandle hFile, ref NativeOverlapped lpOverlapped, out uint lpNumberOfBytesTransferred, [MarshalAs(UnmanagedType.U1)] bool bWait);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool CancelIoEx(SafeFileHandle hFile, IntPtr lpOverlapped);
}
