using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Web;
using Windows.Gaming.Input;

namespace HybridLauncher;

/// <summary>What a controller press means in Hybrid Launcher, whatever the controller (Xbox layout names).</summary>
public enum PadKey { Up, Down, Left, Right, A, B, X, Y, LB, RB, LT, RT, Menu, View, L3, R3 }

/// <summary>
/// The controller in Hybrid Launcher's window: the D-pad or the left stick moves the focus from control to
/// control (as the arrow keys and Tab do) and the right stick scrolls; the buttons do what Settings → Controller gives them
/// (<see cref="PadActions"/>; by default A presses, B goes back, X opens the right-click menu, Y plays, LB / RB change tab, LT / RT
/// scroll a page, Menu jumps to the game list, View to Search). Read only while Hybrid Launcher is the window in front, so a
/// game running on top never steers it; it is read once per display refresh, only while a controller is connected.
///
/// 3.0: the pages are web pages, so the controller is read here and what it means is sent to the page ("pad" events, pad.ts):
/// the page moves its focus by direction, presses, closes, scrolls with the same glide as the wheel and shows the focus ring.
/// </summary>
public sealed partial class MainWindow
{
    /// <summary>The controller is read once per display refresh (Helpers.FrameClock), while this is set.</summary>
    IDisposable? _padClock;
    readonly HashSet<PadKey> _padHeld = [];
    readonly HashSet<PadKey> _padNow = [];
    PadKey? _padDir;
    DateTime _padRepeat;
    /// <summary>When a button that scrolls a page (LT / RT by default) went down: held, it keeps scrolling.</summary>
    DateTime _padScrollSince;
    PadKey? _padScrollKey;
    /// <summary>How long a page button is held before it scrolls on by itself (a tap stays one page).</summary>
    const double HoldScrollAfterMs = 150;
    /// <summary>The ms since the last reading: the right stick scrolls by time, the same speed at any refresh rate.</summary>
    double _padMs = 1000.0 / 60;

    public static bool PadConnected { get; private set; }

    /// <summary>Settings → Features → Controller navigation was switched: the controller is read again, or left alone.</summary>
    public void GamepadSettingChanged() => _padApply?.Invoke();

    /// <summary>Stops the 350 ms gamepad scan timer while hidden in tray (Home button has its own hook) and resumes on show.</summary>
    internal void SetPadTrayPaused(bool paused)
    {
        if (paused)
        {
            _padScanTimer?.Stop();
            StopPad();
            _padHeld.Clear();
            _padDir = null;
        }
        else if (!_closed)
        {
            _padScanTimer?.Start();
            _padApply?.Invoke();
        }
    }

    Action? _padApply;

    /// <summary>The controller is being read (the self-test checks it stops when Controller navigation is off).</summary>
    bool PadReading => _padClock is not null;
    DispatcherQueueTimer? _padScanTimer;
    long _lastFocusReclaimTick;
    long _strandedSinceTick;
    bool _reclaimedThisLoss;
    string _lastFgStateKey = "";
    const long OverlayGoneDwellMs = 2200;
    const long ReclaimCooldownMs = 4000;
    const long MidNavQuietMs = 1500;

    static bool HasLivePadActivity() =>
        Helpers.XInputPad.HasAnyInput()
        || (Helpers.DualSensePad.TryRead(out var ds) && ds.HasActivity)
        || (AppState.Settings.XboxFseMode && Helpers.XboxHidPad.TryRead(out var xh) && xh.HasActivity);

    void StartGamepad()
    {
        // The controller is read at each refresh of the display (vsync), so right-stick scrolling moves once per frame shown, but
        // only while one is connected and the window is in front: behind another app (a game) it is never read anyway, so the
        // clock stops instead of waking the process for nothing.
        bool? lastConnected = null;
        void Apply()
        {
            bool fse = AppState.Settings.XboxFseMode;
            Helpers.DualSensePad.Refresh();
            if (fse) Helpers.XboxHidPad.Refresh();
            else if (Helpers.XboxHidPad.AnyConnected()) Helpers.XboxHidPad.Stop();

            bool connected = Helpers.XInputPad.AnyConnected() || Helpers.DualSensePad.AnyConnected() || (fse && Helpers.XboxHidPad.AnyConnected()) || Gamepad.Gamepads.Count > 0;
            PadConnected = connected;
            if (lastConnected != connected)
            {
                lastConnected = connected;
                Log.Info(connected ? "Controller: connected" : "Controller: disconnected");
                ShellFeed.Changed();
                SettingsFeed.Changed();
            }

            bool isFg = IsForeground();

            // Re-assert WebView2 keyboard focus when our window is foreground but the page lost focus (e.g., after Game Bar).
            if (!_hidden && Win32Host.Visible && !Win32Host.Minimized && isFg && !Win32Host.HasWebFocus)
                Win32Host.EnsureWebFocus(750, idle: true);

            if (fse)
            {
                var fgSnap = Helpers.FocusGuard.InspectForeground();
                long nowTick = Environment.TickCount64;

                string fgStateKey = isFg
                    ? "ours"
                    : fgSnap.IsOverlay
                        ? $"overlay:{fgSnap.Process}:{fgSnap.Class}"
                        : fgSnap.IsStranded
                            ? $"stranded:{fgSnap.Process}:{fgSnap.Class}:{fgSnap.Visible}"
                            : fgSnap.IsPassiveShell
                                ? $"shell:{fgSnap.Process}:{fgSnap.Class}"
                                : $"app:{fgSnap.Process}";
                if (fgStateKey != _lastFgStateKey)
                {
                    bool hadPrev = _lastFgStateKey.Length > 0;
                    _lastFgStateKey = fgStateKey;
                    if (isFg)
                    {
                        if (hadPrev) Log.Info("Foreground: HybridLauncher.exe (owner)");
                    }
                    else if (fgSnap.IsOverlay)
                        Log.Info($"Foreground: yielded to shell overlay {fgSnap.Process} (class={fgSnap.Class})");
                    else if (fgSnap.IsStranded)
                        Log.Info($"Foreground: stranded on {fgSnap.Process} (class={fgSnap.Class}, visible={fgSnap.Visible}); waiting {OverlayGoneDwellMs} ms before reclaim");
                    else if (fgSnap.IsPassiveShell)
                        Log.Info($"Foreground: passive shell {fgSnap.Process} (class={fgSnap.Class})");
                    else
                        Log.Info($"Foreground: yielded to {fgSnap.Process} (class={fgSnap.Class})");
                }

                if (isFg || fgSnap.IsOverlay || !fgSnap.IsStranded)
                {
                    _strandedSinceTick = 0;
                    _reclaimedThisLoss = false;
                }
                else
                {
                    if (_strandedSinceTick == 0) _strandedSinceTick = nowTick;
                    if (ShellFeed.IsBigPicture && !_hidden && Win32Host.Visible && !Win32Host.Minimized && !_reclaimedThisLoss
                        && nowTick - _strandedSinceTick >= OverlayGoneDwellMs
                        && nowTick - _lastFocusReclaimTick >= ReclaimCooldownMs
                        && Helpers.FocusGuard.MsSinceInput() >= MidNavQuietMs
                        && !HasLivePadActivity())
                    {
                        _lastFocusReclaimTick = nowTick;
                        _reclaimedThisLoss = true;
                        _strandedSinceTick = 0;
                        Helpers.FocusGuard.Allow(1500);
                        ToFront(Win32Host.Hwnd);
                        Win32Host.Focus();
                        Log.Info($"Big Picture: reclaimed foreground after overlay closed (was {fgSnap.Process}, class={fgSnap.Class})");
                    }
                }

                _padShellFront = ShellHoldsFront(fgSnap, nowTick);
                Helpers.MediaPolicy.SetShellFront(!_hidden && Win32Host.Visible && !Win32Host.Minimized && (_padShellFront || fgSnap.IsOverlay || fgSnap.IsPassiveShell));
            }
            else
            {
                _strandedSinceTick = 0;
                _reclaimedThisLoss = false;
                _lastFgStateKey = "";
                _padShellFront = false;
                Helpers.MediaPolicy.SetShellFront(false);
            }

            bool active = isFg || _padShellFront;
            // Turned off in Settings: never read, so a tool that maps the controller to the mouse is the only one acting on it.
            if (PadConnected && active && !_hidden && AppState.Settings.GamepadInput)
                _padClock ??= Helpers.FrameClock.Subscribe(DispatcherQueue, ms => { _padMs = Math.Clamp(ms, 1, 50); PollPad(); });
            else { StopPad(); _padHeld.Clear(); _padDir = null; }
        }
        void Changed() => DispatcherQueue.TryEnqueue(Apply);
        _padApply = Apply;
        Gamepad.GamepadAdded += (_, _) => Changed();
        Gamepad.GamepadRemoved += (_, _) => Changed();
        Win32Host.ActiveChanged += isFront =>
        {
            if (isFront) Win32Host.EnsureWebFocus(250, idle: false);
            Apply();
        };
        Win32Host.StateChanged += Apply;

        // Lightweight 350ms watcher catches XInput controllers plugged/woken after launch and recovers focus transitions quickly.
        _padScanTimer = DispatcherQueue.CreateTimer();
        _padScanTimer.Interval = TimeSpan.FromMilliseconds(350);
        _padScanTimer.IsRepeating = true;
        _padScanTimer.Tick += (_, _) =>
        {
            if (!_closed && !_hidden) Apply();
        };
        if (!_hidden) _padScanTimer.Start();
        Changed();
    }

    void StopPad()
    {
        if (_padDriving || _padSentRate != 0) DriveVertical(0);
        if (_padDrivingX || _padSentRateX != 0) DriveHorizontal(0);
        _padClock?.Dispose();
        _padClock = null;
        _padDriving = false;
        _padSentRate = 0;
        _padDrivingX = false;
        _padSentRateX = 0;
    }

    static double NormXInputStick(short value) => Math.Clamp(value / 32767.0, -1.0, 1.0);

    void PollPad()
    {
        bool fg = IsForeground();
        if (_closed || _hidden || !AppState.Settings.GamepadInput || (!fg && !_padShellFront))
        {
            if (_padDriving || _padSentRate != 0) DriveVertical(0);
            if (_padDrivingX || _padSentRateX != 0) DriveHorizontal(0);
            _padHeld.Clear();
            _padDir = null;
            return;
        }

        bool dUp, dDown, dLeft, dRight;
        double lx, ly, rx, ry, lt, rt;
        bool btnA, btnB, btnX, btnY, btnLB, btnRB, btnMenu, btnView, btnL3, btnR3;

        // Read direct Sony DualSense/DualShock 4 HID first if connected & active (works over USB and Bluetooth without DS4Windows),
        // alongside XInput (preferring whichever has active input so both Xbox and PlayStation pads can coexist seamlessly).
        bool hasDs = Helpers.DualSensePad.TryRead(out var ds);
        bool hasXs = Helpers.XInputPad.TryReadMerged(out var xs);
        bool fse = AppState.Settings.XboxFseMode;
        Helpers.XboxHidPad.State xh = default;
        long xhActiveTick = 0;
        bool hasHid = fse && Helpers.XboxHidPad.TryRead(out xh, out xhActiveTick);

        bool xsAllZero = hasXs
            && xs.Buttons == 0
            && xs.LeftTrigger == 0 && xs.RightTrigger == 0
            && xs.LX == 0 && xs.LY == 0 && xs.RX == 0 && xs.RY == 0;
        bool useHid = fse && xsAllZero && hasHid
            && (xh.HasActivity || (xhActiveTick > 0 && Environment.TickCount64 - xhActiveTick <= 500));

        if (hasDs && (!hasXs || ds.HasActivity))
        {
            dUp = ds.DPadUp;
            dDown = ds.DPadDown;
            dLeft = ds.DPadLeft;
            dRight = ds.DPadRight;
            lx = ds.LX;
            ly = ds.LY;
            rx = ds.RX;
            ry = ds.RY;
            lt = ds.LT;
            rt = ds.RT;
            btnA = ds.Cross;
            btnB = ds.Circle;
            btnX = ds.Square;
            btnY = ds.Triangle;
            btnLB = ds.L1;
            btnRB = ds.R1;
            var ctrl = AppState.Settings.Controller;
            bool psHandledByHome = ctrl.HomeButton && ctrl.HomePlayStation;
            btnMenu = ds.Options || (!psHandledByHome && ds.PsButton);
            btnView = ds.Create;
            btnL3 = ds.L3;
            btnR3 = ds.R3;
        }
        else if (useHid)
        {
            // Fallback when XInput reports a connected pad with all-zero buttons/sticks/triggers in Windows 11 FSE
            // while direct Raw HID has seen activity in the last 500 ms. XInput remains authoritative whenever it reports input.
            ushort hb = xh.Buttons;
            dUp = (hb & Helpers.XInputPad.DPadUp) != 0;
            dDown = (hb & Helpers.XInputPad.DPadDown) != 0;
            dLeft = (hb & Helpers.XInputPad.DPadLeft) != 0;
            dRight = (hb & Helpers.XInputPad.DPadRight) != 0;
            lx = xh.LX;
            ly = xh.LY;
            rx = xh.RX;
            ry = xh.RY;
            lt = xh.LT;
            rt = xh.RT;
            btnA = (hb & Helpers.XInputPad.A) != 0;
            btnB = (hb & Helpers.XInputPad.B) != 0;
            btnX = (hb & Helpers.XInputPad.X) != 0;
            btnY = (hb & Helpers.XInputPad.Y) != 0;
            btnLB = (hb & Helpers.XInputPad.LeftShoulder) != 0;
            btnRB = (hb & Helpers.XInputPad.RightShoulder) != 0;
            btnMenu = (hb & Helpers.XInputPad.Start) != 0;
            btnView = (hb & Helpers.XInputPad.Back) != 0;
            btnL3 = (hb & Helpers.XInputPad.LeftThumb) != 0;
            btnR3 = (hb & Helpers.XInputPad.RightThumb) != 0;
        }
        else if (hasXs)
        {
            ushort xb = xs.Buttons;
            dUp = (xb & Helpers.XInputPad.DPadUp) != 0;
            dDown = (xb & Helpers.XInputPad.DPadDown) != 0;
            dLeft = (xb & Helpers.XInputPad.DPadLeft) != 0;
            dRight = (xb & Helpers.XInputPad.DPadRight) != 0;
            lx = NormXInputStick(xs.LX);
            ly = NormXInputStick(xs.LY);
            rx = NormXInputStick(xs.RX);
            ry = NormXInputStick(xs.RY);
            lt = xs.LeftTrigger / 255.0;
            rt = xs.RightTrigger / 255.0;
            btnA = (xb & Helpers.XInputPad.A) != 0;
            btnB = (xb & Helpers.XInputPad.B) != 0;
            btnX = (xb & Helpers.XInputPad.X) != 0;
            btnY = (xb & Helpers.XInputPad.Y) != 0;
            btnLB = (xb & Helpers.XInputPad.LeftShoulder) != 0;
            btnRB = (xb & Helpers.XInputPad.RightShoulder) != 0;
            btnMenu = (xb & Helpers.XInputPad.Start) != 0;
            btnView = (xb & Helpers.XInputPad.Back) != 0;
            btnL3 = (xb & Helpers.XInputPad.LeftThumb) != 0;
            btnR3 = (xb & Helpers.XInputPad.RightThumb) != 0;
        }
        else
        {
            var pads = Gamepad.Gamepads;
            if (pads.Count == 0) { _padHeld.Clear(); _padDir = null; return; }
            GamepadReading r;
            try { r = pads[0].GetCurrentReading(); }
            catch { return; }
            var b = r.Buttons;
            dUp = (b & GamepadButtons.DPadUp) != 0;
            dDown = (b & GamepadButtons.DPadDown) != 0;
            dLeft = (b & GamepadButtons.DPadLeft) != 0;
            dRight = (b & GamepadButtons.DPadRight) != 0;
            lx = r.LeftThumbstickX;
            ly = r.LeftThumbstickY;
            rx = r.RightThumbstickX;
            ry = r.RightThumbstickY;
            lt = r.LeftTrigger;
            rt = r.RightTrigger;
            btnA = (b & GamepadButtons.A) != 0;
            btnB = (b & GamepadButtons.B) != 0;
            btnX = (b & GamepadButtons.X) != 0;
            btnY = (b & GamepadButtons.Y) != 0;
            btnLB = (b & GamepadButtons.LeftShoulder) != 0;
            btnRB = (b & GamepadButtons.RightShoulder) != 0;
            btnMenu = (b & GamepadButtons.Menu) != 0;
            btnView = (b & GamepadButtons.View) != 0;
            btnL3 = (b & GamepadButtons.LeftThumbstick) != 0;
            btnR3 = (b & GamepadButtons.RightThumbstick) != 0;
        }

        // One set for every reading (read once per display refresh: a new one each time was garbage at 180 a second).
        var now = _padNow;
        now.Clear();
        void On(bool down, PadKey k) { if (down) now.Add(k); }
        // D-Pad has crisp 4-way priority; Left Stick uses radial deadzone + dominant axis so diagonals never double-trigger.
        double lMag = Math.Sqrt(lx * lx + ly * ly);
        if (dUp || dDown || dLeft || dRight)
        {
            On(dUp, PadKey.Up);
            On(dDown, PadKey.Down);
            On(dLeft, PadKey.Left);
            On(dRight, PadKey.Right);
        }
        else if (lMag > 0.44)
        {
            if (Math.Abs(lx) > Math.Abs(ly)) On(true, lx > 0 ? PadKey.Right : PadKey.Left);
            else On(true, ly > 0 ? PadKey.Up : PadKey.Down);
        }
        On(btnA, PadKey.A);
        On(btnB, PadKey.B);
        On(btnX, PadKey.X);
        On(btnY, PadKey.Y);
        On(btnLB, PadKey.LB);
        On(btnRB, PadKey.RB);
        On(lt > 0.55, PadKey.LT);
        On(rt > 0.55, PadKey.RT);
        On(btnMenu, PadKey.Menu);
        On(btnView, PadKey.View);
        On(btnL3, PadKey.L3);
        On(btnR3, PadKey.R3);

        var t = DateTime.UtcNow;
        if (_padTester && (t - _padTesterLast).TotalMilliseconds >= 33)
        {
            _padTesterLast = t;
            var pressed = new JsonArray();
            foreach (var pk in now) pressed.Add((JsonNode)pk.ToString());
            WebHost.Post("bp.padState", new JsonObject
            {
                ["pressed"] = pressed,
                ["lx"] = Math.Round(lx, 3),
                ["ly"] = Math.Round(ly, 3),
                ["rx"] = Math.Round(rx, 3),
                ["ry"] = Math.Round(ry, 3),
                ["lt"] = Math.Round(lt, 3),
                ["rt"] = Math.Round(rt, 3),
            });
        }

        // During the controller test (Settings → Controller), the pad feeds the tester only: no navigation, actions, or scroll.
        if (_padTester)
        {
            _padDir = null;
            _padScrollKey = null;
            if (_padDriving) DriveVertical(0);
            if (_padDrivingX) DriveHorizontal(0);
            if (now.Count > 0 || Math.Abs(rx) > StickDead || Math.Abs(ry) > StickDead)
            {
                Helpers.FocusGuard.NoteControllerInput();
                if (!fg) ReclaimFromShell();
            }
            _padHeld.Clear();
            _padHeld.UnionWith(now);
            return;
        }

        // Buttons act once per press. On a copy: a press can run a poll again inside Pad (2.3-rc.6, seen as "Collection was
        // modified" when A was pressed on the pop-up settings), which refills the shared list mid-loop.
        foreach (var k in now.ToArray())
            if (k > PadKey.Right && !_padHeld.Contains(k)) Pad(k);

        // A direction acts on press, then repeats after a short pause; in Big Picture pace repeats so UI transitions stay smooth without IPC backlog.
        PadKey? dir = now.Contains(PadKey.Up) ? PadKey.Up : now.Contains(PadKey.Down) ? PadKey.Down : now.Contains(PadKey.Left) ? PadKey.Left : now.Contains(PadKey.Right) ? PadKey.Right : null;
        bool inBp = ShellFeed.IsBigPicture;
        if (dir is null) _padDir = null;
        else if (dir != _padDir) { _padDir = dir; _padRepeat = t.AddMilliseconds(inBp ? 290 : 320); Pad(dir.Value); }
        else if (t >= _padRepeat)
        {
            bool fast = lMag > 0.90 || dUp || dDown || dLeft || dRight;
            _padRepeat = t.AddMilliseconds(inBp ? (fast ? 115 : 150) : (fast ? 95 : 130));
            Pad(dir.Value);
        }
        if (now.Count > 0 || Math.Abs(rx) > StickDead || Math.Abs(ry) > StickDead)
        {
            Helpers.FocusGuard.NoteControllerInput();
            if (!fg) ReclaimFromShell();
            else if (!Win32Host.HasWebFocus) Win32Host.EnsureWebFocus(750, idle: false);
        }
        _padHeld.Clear();
        _padHeld.UnionWith(now);

        // 2.3-rc.2: a page button (LT / RT by default) held down keeps scrolling, once per frame, until it is let go: a tap is
        // one page, holding it glides on, faster the longer it is held (and, for a trigger, the deeper it is pressed).
        PadKey? scrollKey = null;
        int scrollSign = 0;
        double trigRate = 0;
        foreach (var k in now)
        {
            var action = PadActions.ActionOf(k);
            if (action is PadAction.PageUp or PadAction.PageDown) { scrollKey = k; scrollSign = action == PadAction.PageDown ? 1 : -1; break; }
        }
        if (scrollKey != _padScrollKey) { _padScrollKey = scrollKey; _padScrollSince = t; }
        else if (scrollKey is { } held && (t - _padScrollSince).TotalMilliseconds >= HoldScrollAfterMs)
        {
            double heldMs = (t - _padScrollSince).TotalMilliseconds - HoldScrollAfterMs;
            double depth = held switch
            {
                PadKey.LT => Math.Clamp((lt - 0.6) / 0.4, 0, 1),
                PadKey.RT => Math.Clamp((rt - 0.6) / 0.4, 0, 1),
                _ => 1,
            };
            // From 1400 px/s up to 3600 px/s after a second and a half (eased in, no step); a trigger only just past its
            // click point goes at 60%.
            double ramp = Math.Clamp(heldMs / 1500, 0, 1);
            double speed = (1400 + 2200 * ramp * ramp * (3 - 2 * ramp)) * (0.75 + 0.25 * depth);
            trigRate = scrollSign * speed;
        }

        bool stick = Math.Abs(ry) > StickDead || Math.Abs(rx) > StickDead;
        // The right stick scrolls what is under the focus, a little each frame, through the same glide as the mouse wheel. The
        // speed grows smoothly from the dead zone (no jump when the stick leaves it) up to 2400 px/s at full tilt.
        // 2.3-rc.4: what is held is a speed (px/s) for the page's glide, not a few pixels pushed each poll: the page moves at a
        // steady pace on the compositor and eases out when let go (Glide.Drive).
        double rate = trigRate + (stick ? -StickSpeed(ry) : 0);
        if (rate != 0 || _padDriving) DriveVertical(rate);
        double rateX = ShellFeed.IsBigPicture && stick ? StickSpeed(rx) : 0;
        if (rateX != 0 || _padDrivingX) DriveHorizontal(rateX);
    }

    /// <summary>
    /// 3.0.0-rc.7: the window is shown full screen (Big Picture, maximized, or covering its monitor) while the foreground is
    /// held by the Xbox Full Screen Experience shell, the desktop or nothing (FocusGuard.ShellHoldsForeground). The controller
    /// is read then too: as the FSE home app (AnyFSE) Hybrid Launcher got touch but no controller. Refreshed by the 350 ms
    /// watcher, never per frame (it looks up the foreground's process).
    /// </summary>
    bool _padShellFront;
    string _padShellName = "";
    bool _padShellLogged;
    long _padShellReclaimTick;

    bool ShellHoldsFront(Helpers.FocusGuard.ForegroundSnapshot fgSnap, long nowTick)
    {
        if (!AppState.Settings.XboxFseMode) return false;
        if (_closed || _hidden || !Win32Host.Visible || Win32Host.Minimized) return false;
        if (!ShellFeed.IsBigPicture && !Win32Host.Maximized && !Helpers.FocusGuard.FullScreen(Win32Host.Hwnd)) return false;
        if (fgSnap.IsOverlay || !fgSnap.IsPassiveShell) return false;
        if (fgSnap.IsStranded && (_strandedSinceTick == 0 || nowTick - _strandedSinceTick < OverlayGoneDwellMs)) return false;
        _padShellName = fgSnap.Process;
        return true;
    }

    /// <summary>Controller input while a passive shell holds the foreground in FSE mode: never reclaim while a real shell overlay is on screen or before dwell expires.</summary>
    void ReclaimFromShell()
    {
        if (!AppState.Settings.XboxFseMode) return;
        var snap = Helpers.FocusGuard.InspectForeground();
        if (snap.IsOverlay || !snap.IsPassiveShell) return;
        long nowTick = Environment.TickCount64;
        if (snap.IsStranded && (_strandedSinceTick == 0 || nowTick - _strandedSinceTick < OverlayGoneDwellMs)) return;
        if (!_padShellLogged)
        {
            _padShellLogged = true;
            Log.Info($"Controller: read while {snap.Process} holds the foreground (passive shell)");
        }
        if (nowTick - _padShellReclaimTick < ReclaimCooldownMs) return;
        _padShellReclaimTick = nowTick;
        Helpers.FocusGuard.Allow(1500);
        ToFront(Win32Host.Hwnd);
        Win32Host.Focus();
    }

    bool _padDriving;
    double _padSentRate;
    bool _padDrivingX;
    double _padSentRateX;
    static volatile bool _padTester;
    DateTime _padTesterLast;

    internal static void SetPadTester(bool on) => _padTester = on;

    /// <summary>Held vertical scroll at <paramref name="rate"/> px/s (0 lets go, easing out): the page glides at that speed.</summary>
    void DriveVertical(double rate)
    {
        if (rate == 0) _padDriving = false;
        else _padDriving = true;
        // Sent only when the speed changes enough to matter: a held stick sends a few messages, not one per frame.
        if (rate == 0 ? _padSentRate == 0 : Math.Abs(rate - _padSentRate) < Math.Max(40, Math.Abs(_padSentRate) * 0.06)) return;
        _padSentRate = rate;
        PadPost(new JsonObject { ["drive"] = rate });
    }

    /// <summary>Held horizontal carousel/row scroll at <paramref name="rate"/> px/s in Big Picture.</summary>
    void DriveHorizontal(double rate)
    {
        if (rate == 0) _padDrivingX = false;
        else _padDrivingX = true;
        if (rate == 0 ? _padSentRateX == 0 : Math.Abs(rate - _padSentRateX) < Math.Max(40, Math.Abs(_padSentRateX) * 0.06)) return;
        _padSentRateX = rate;
        PadPost(new JsonObject { ["driveX"] = rate });
    }

    static void PadPost(JsonObject what) => WebHost.Post("pad", what);

    const double StickDead = 0.18;

    /// <summary>Pixels per second for a stick axis: 0 at the edge of the dead zone, 2400 at full tilt, finer in between.</summary>
    static double StickSpeed(double axis)
    {
        double a = (Math.Abs(axis) - StickDead) / (1 - StickDead);
        if (a <= 0) return 0;
        return Math.Sign(axis) * 2400 * Math.Pow(Math.Min(a, 1), 1.7);
    }

    /// <summary>One controller press (also the self-test's way in): a direction moves, a button does its action.</summary>
    public void Pad(PadKey key)
    {
        Helpers.UiPerf.Controller(key.ToString());
        try
        {
            // In Big Picture Mode, dispatch raw logical console buttons directly to the dedicated Big Picture input engine
            // so Play (Y), Options (X), Search (View), Quick Access (Menu), and LB/RB tab switching work everywhere reliably.
            if (ShellFeed.IsBigPicture)
            {
                WebHost.Post("bp.pad", new JsonObject { ["key"] = key.ToString() });
                return;
            }
            switch (key)
            {
                case PadKey.Up: PadPost(new JsonObject { ["move"] = "up" }); break;
                case PadKey.Down: PadPost(new JsonObject { ["move"] = "down" }); break;
                case PadKey.Left: PadPost(new JsonObject { ["move"] = "left" }); break;
                case PadKey.Right: PadPost(new JsonObject { ["move"] = "right" }); break;
                default: Do(PadActions.ActionOf(key)); break;
            }
        }
        catch (Exception ex) { Log.Warn($"Controller {key}: {ex.Message}"); }
    }

    /// <summary>What a button does (Settings → Controller).</summary>
    public void Do(PadAction action)
    {
        switch (action)
        {
            // A presses what has the focus; B closes an open menu or window first, else goes back a page (the page decides).
            case PadAction.Press: PadPost(new JsonObject { ["press"] = true }); break;
            case PadAction.Back: PadPost(new JsonObject { ["back"] = true }); break;
            // X: the right-click menu of what has the focus (a library cover's, a list item's), when it has one.
            case PadAction.Menu: PadPost(new JsonObject { ["menu"] = true }); break;
            case PadAction.Play:
                if (WebGameId is { } id) Web.LibraryFeed.Launch(id);
                break;
            case PadAction.PrevTab or PadAction.NextTab:
                int by = action == PadAction.PrevTab ? -1 : 1;
                // A game page and Settings step through their tabs; the other pages through the sections.
                if (_current.Name is "game" or "settings") PadPost(new JsonObject { ["tab"] = by });
                else StepSection(by);
                break;
            case PadAction.PageUp: PadPost(new JsonObject { ["page"] = -0.85 }); break;
            case PadAction.PageDown: PadPost(new JsonObject { ["page"] = 0.85 }); break;
            case PadAction.GameList: PadPost(new JsonObject { ["focus"] = "list" }); break;
            case PadAction.Search: PadPost(new JsonObject { ["focus"] = "search" }); break;
            case PadAction.PrevSection: StepSection(-1); break;
            case PadAction.NextSection: StepSection(1); break;
        }
    }

    /// <summary>My PC, Library, Downloads, Settings: the one before or after the open page (a game page counts as the Library).</summary>
    public void StepSection(int by)
    {
        string[] order = ["hardware", "library", "downloads", "settings"];
        int at = Array.IndexOf(order, _current.Name);
        if (at < 0) at = 1;
        var next = order[((at + by) % order.Length + order.Length) % order.Length];
        switch (next)
        {
            case "hardware": OpenHardware(); break;
            case "library": OpenLibrary(); break;
            case "downloads": OpenDownloads(); break;
            default: OpenSettings(AppState.Settings.SettingsTab); break;
        }
        PadPost(new JsonObject { ["focus"] = "page" });
    }

    /// <summary>Scrolls what is under the focus (else the page) sideways by <paramref name="right"/> px.</summary>
    void Scroll(double down, double right) => PadPost(new JsonObject { ["scroll"] = new JsonArray((JsonNode)right, (JsonNode)down) });

    bool IsForeground()
    {
        try
        {
            var fg = Helpers.Native.GetForegroundWindow();
            if (fg == IntPtr.Zero) return false;
            if (fg == Win32Host.Hwnd) return true;
            if (GetAncestor(fg, 2 /* GA_ROOT */) == Win32Host.Hwnd || GetAncestor(fg, 3 /* GA_ROOTOWNER */) == Win32Host.Hwnd)
                return true;
            _ = GetWindowThreadProcessId(fg, out uint pid);
            return pid == (uint)Environment.ProcessId;
        }
        catch { return false; }
    }

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern uint GetWindowThreadProcessId(nint hWnd, out uint processId);

    [System.Runtime.InteropServices.DllImport("user32.dll")]
    static extern nint GetAncestor(nint hwnd, uint gaFlags);
}
