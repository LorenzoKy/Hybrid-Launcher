using System.Runtime.InteropServices;
using System.Threading;
using HybridLauncher.Core;
using Microsoft.Win32.SafeHandles;

namespace HybridLauncher.Helpers;

/// <summary>
/// Direct Sony DualSense / DualSense Edge / DualShock 4 HID reader (USB and Bluetooth).
/// Reads shared overlapped HID input reports without needing Steam Input or DS4Windows,
/// so controller navigation works natively in WebView2 even when Windows.Gaming.Input ignores focus.
/// </summary>
public static class DualSensePad
{
    public readonly struct State
    {
        public readonly double LX, LY, RX, RY, LT, RT;
        public readonly bool DPadUp, DPadDown, DPadLeft, DPadRight;
        public readonly bool Cross, Circle, Square, Triangle;
        public readonly bool L1, R1, L3, R3, Create, Options, PsButton;

        public State(
            double lx, double ly, double rx, double ry, double lt, double rt,
            bool dUp, bool dDown, bool dLeft, bool dRight,
            bool cross, bool circle, bool square, bool triangle,
            bool l1, bool r1, bool l3, bool r3, bool create, bool options, bool ps)
        {
            LX = lx; LY = ly; RX = rx; RY = ry; LT = lt; RT = rt;
            DPadUp = dUp; DPadDown = dDown; DPadLeft = dLeft; DPadRight = dRight;
            Cross = cross; Circle = circle; Square = square; Triangle = triangle;
            L1 = l1; R1 = r1; L3 = l3; R3 = r3;
            Create = create; Options = options; PsButton = ps;
        }

        public bool HasActivity =>
            DPadUp || DPadDown || DPadLeft || DPadRight || Cross || Circle || Square || Triangle
            || L1 || R1 || L3 || R3 || Create || Options || PsButton
            || Math.Abs(LX) > 0.2 || Math.Abs(LY) > 0.2 || Math.Abs(RX) > 0.2 || Math.Abs(RY) > 0.2
            || LT > 0.1 || RT > 0.1;
    }

    const ushort SonyVid = 0x054C;
    const uint GenericRead = 0x80000000;
    const uint FileShareReadWrite = 0x00000001 | 0x00000002;
    const uint OpenExisting = 3;
    const uint FileFlagOverlapped = 0x40000000;
    const uint DigcfPresent = 0x02;
    const uint DigcfDeviceInterface = 0x10;
    const uint ErrorIoPending = 997;

    static readonly object Gate = new();
    static SafeFileHandle? _handle;
    static string? _productName;
    static ushort _pid;
    static int _inputLen;
    static State _latest;
    static bool _hasState;
    static long _lastScanTick;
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

    public static bool TryRead(out State state)
    {
        lock (Gate)
        {
            if (_handle is { IsInvalid: false, IsClosed: false } && _hasState)
            {
                state = _latest;
                return true;
            }
        }
        state = default;
        return false;
    }

    public static void Refresh()
    {
        lock (Gate)
        {
            if (_shutdown) return;
            if (_handle is { IsInvalid: false, IsClosed: false }) return;
            long now = Environment.TickCount64;
            if (now - _lastScanTick < 1000) return;
            _lastScanTick = now;

            if (!TryOpenFirstSonyPad(out var handle, out ushort pid, out string name, out int inputLen) || handle is null)
                return;

            _handle = handle;
            _pid = pid;
            _productName = name;
            _inputLen = inputLen;
            _hasState = false;
            _stopEvent?.Dispose();
            _stopEvent = new ManualResetEventSlim(false);
            var ev = _stopEvent;
            _readerThread = new Thread(() => ReaderLoop(handle, pid, inputLen, ev))
            {
                IsBackground = true,
                Name = "DualSensePadReader",
            };
            _readerThread.Start();
            Log.Info($"DualSense HID connected: {name} (PID 0x{pid:X4}, report {inputLen}B)");
        }
    }

    public static void Shutdown()
    {
        Thread? joinThread = null;
        lock (Gate)
        {
            _shutdown = true;
            CloseCurrentLocked(out joinThread);
        }
        try { joinThread?.Join(200); } catch { }
    }

    static void CloseCurrentLocked(out Thread? thread)
    {
        _stopEvent?.Set();
        if (_handle is { IsInvalid: false, IsClosed: false } h)
        {
            try { CancelIoEx(h, IntPtr.Zero); } catch { }
            try { h.Dispose(); } catch { }
        }
        _handle = null;
        _productName = null;
        _hasState = false;
        thread = _readerThread;
        _readerThread = null;
    }

    static unsafe void ReaderLoop(SafeFileHandle handle, ushort pid, int inputLen, ManualResetEventSlim stop)
    {
        var buf = new byte[Math.Max(inputLen, 96)];
        using var ioWait = new ManualResetEvent(false);
        nint evHandle = ioWait.SafeWaitHandle.DangerousGetHandle();

        try
        {
            while (!stop.IsSet && !handle.IsClosed && !handle.IsInvalid)
            {
                ioWait.Reset();
                var overlapped = new NativeOverlapped { EventHandle = evHandle };
                bool ok = ReadFile(handle, buf, (uint)Math.Min(inputLen, buf.Length), out uint read, ref overlapped);
                if (!ok)
                {
                    int err = Marshal.GetLastWin32Error();
                    if (err == ErrorIoPending)
                    {
                        int signaled = WaitHandle.WaitAny([ioWait, stop.WaitHandle]);
                        if (signaled != 0)
                        {
                            try { CancelIoEx(handle, IntPtr.Zero); } catch { }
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

                if (read > 0 && TryParseReport(pid, inputLen, buf, (int)read, out var parsed))
                {
                    lock (Gate)
                    {
                        if (!ReferenceEquals(_handle, handle)) break;
                        _latest = parsed;
                        _hasState = true;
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
                    try { handle.Dispose(); } catch { }
                    _handle = null;
                    _productName = null;
                    _hasState = false;
                }
            }
        }
    }

    static bool TryParseReport(ushort pid, int inputLen, byte[] buf, int len, out State state)
    {
        state = default;
        if (len < 10) return false;

        bool isDualSense = pid is 0x0CE6 or 0x0DF2;
        byte id = buf[0];
        int lx, ly, rx, ry, lt, rt;
        byte b0, b1, b2;

        if (isDualSense)
        {
            if (id == 0x01 && inputLen >= 64 && len >= 11)
            {
                // DualSense USB report
                lx = buf[1]; ly = buf[2]; rx = buf[3]; ry = buf[4];
                lt = buf[5]; rt = buf[6];
                b0 = buf[8]; b1 = buf[9]; b2 = buf[10];
            }
            else if (id == 0x31 && len >= 12)
            {
                // DualSense Bluetooth extended report
                lx = buf[2]; ly = buf[3]; rx = buf[4]; ry = buf[5];
                lt = buf[6]; rt = buf[7];
                b0 = buf[10]; b1 = buf[11]; b2 = len > 12 ? buf[12] : (byte)0;
            }
            else if (id == 0x01 && inputLen < 64 && len >= 10)
            {
                // DualSense Bluetooth simple report (prior to feature enable)
                lx = buf[1]; ly = buf[2]; rx = buf[3]; ry = buf[4];
                b0 = buf[5]; b1 = buf[6]; b2 = buf[7];
                lt = buf[8]; rt = buf[9];
            }
            else
            {
                return false;
            }
        }
        else
        {
            // DualShock 4 USB (0x01) or Bluetooth (0x11)
            int off = id == 0x11 ? 2 : 0;
            if (len < 10 + off) return false;
            lx = buf[1 + off]; ly = buf[2 + off]; rx = buf[3 + off]; ry = buf[4 + off];
            b0 = buf[5 + off]; b1 = buf[6 + off]; b2 = buf[7 + off];
            lt = buf[8 + off]; rt = buf[9 + off];
        }

        int dpad = b0 & 0x0F;
        bool dUp = dpad is 0 or 1 or 7;
        bool dRight = dpad is 1 or 2 or 3;
        bool dDown = dpad is 3 or 4 or 5;
        bool dLeft = dpad is 5 or 6 or 7;

        state = new State(
            lx: NormAxis(lx),
            ly: -NormAxis(ly),
            rx: NormAxis(rx),
            ry: -NormAxis(ry),
            lt: Math.Clamp(lt / 255.0, 0.0, 1.0),
            rt: Math.Clamp(rt / 255.0, 0.0, 1.0),
            dUp: dUp, dDown: dDown, dLeft: dLeft, dRight: dRight,
            cross: (b0 & 0x20) != 0,
            circle: (b0 & 0x40) != 0,
            square: (b0 & 0x10) != 0,
            triangle: (b0 & 0x80) != 0,
            l1: (b1 & 0x01) != 0,
            r1: (b1 & 0x02) != 0,
            l3: (b1 & 0x40) != 0,
            r3: (b1 & 0x80) != 0,
            create: (b1 & 0x10) != 0,
            options: (b1 & 0x20) != 0,
            ps: (b2 & 0x01) != 0);
        return true;
    }

    static double NormAxis(int raw)
    {
        double v = Math.Clamp((raw - 127.5) / 127.5, -1.0, 1.0);
        return Math.Abs(v) < 0.04 ? 0.0 : v;
    }

    static string NameForPid(ushort pid) => pid switch
    {
        0x0DF2 => "DualSense Edge",
        0x0CE6 => "DualSense",
        0x09CC or 0x05C4 => "DualShock 4",
        _ => "PlayStation Controller",
    };

    static bool TryOpenFirstSonyPad(out SafeFileHandle? outHandle, out ushort outPid, out string outName, out int outInputLen)
    {
        outHandle = null;
        outPid = 0;
        outName = "";
        outInputLen = 0;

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
                        handle.Dispose();
                        continue;
                    }

                    bool matched = false;
                    try
                    {
                        var attrs = new HIDD_ATTRIBUTES { Size = (uint)Marshal.SizeOf<HIDD_ATTRIBUTES>() };
                        if (HidD_GetAttributes(handle, ref attrs)
                            && attrs.VendorID == SonyVid
                            && attrs.ProductID is 0x0CE6 or 0x0DF2 or 0x09CC or 0x05C4
                            && HidD_GetPreparsedData(handle, out IntPtr preparsed))
                        {
                            try
                            {
                                if (HidP_GetCaps(preparsed, out HIDP_CAPS caps) >= 0
                                    && caps.UsagePage == 0x01
                                    && caps.Usage == 0x05
                                    && caps.InputReportByteLength >= 10)
                                {
                                    outHandle = handle;
                                    outPid = attrs.ProductID;
                                    outName = NameForPid(attrs.ProductID);
                                    outInputLen = caps.InputReportByteLength;
                                    matched = true;
                                }
                            }
                            finally
                            {
                                HidD_FreePreparsedData(preparsed);
                            }
                        }
                    }
                    finally
                    {
                        if (!matched) handle.Dispose();
                    }

                    if (matched) return true;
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

        return false;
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

    [DllImport("hid.dll")]
    static extern void HidD_GetHidGuid(out Guid hidGuid);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_GetAttributes(SafeFileHandle hidDeviceObject, ref HIDD_ATTRIBUTES attributes);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_GetPreparsedData(SafeFileHandle hidDeviceObject, out IntPtr preparsedData);

    [DllImport("hid.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool HidD_FreePreparsedData(IntPtr preparsedData);

    [DllImport("hid.dll")]
    static extern int HidP_GetCaps(IntPtr preparsedData, out HIDP_CAPS capabilities);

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
    static extern unsafe bool ReadFile(SafeFileHandle hFile, byte[] lpBuffer, uint nNumberOfBytesToRead, out uint lpNumberOfBytesRead, ref NativeOverlapped lpOverlapped);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern unsafe bool GetOverlappedResult(SafeFileHandle hFile, ref NativeOverlapped lpOverlapped, out uint lpNumberOfBytesTransferred, [MarshalAs(UnmanagedType.U1)] bool bWait);

    [DllImport("kernel32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.U1)]
    static extern bool CancelIoEx(SafeFileHandle hFile, IntPtr lpOverlapped);
}
