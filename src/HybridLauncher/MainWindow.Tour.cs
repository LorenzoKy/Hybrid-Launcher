using HybridLauncher.Core;
using HybridLauncher.Helpers;
using HybridLauncher.Web;

namespace HybridLauncher;

/// <summary>
/// The welcome tour at the first start: a tip beside each real part of the app, one at a time. The tour walks through the
/// window itself (it opens a game's page, Library, Downloads, My PC) so every tip points at the control it talks about, never
/// at a guess; a tip never covers what it explains. Next and Back move through it, "Skip tour" or Esc ends it at any step,
/// and Settings → Welcome tour starts it again. Steps about a game page are left out while no game is installed.
/// </summary>
public sealed partial class MainWindow
{
    bool _touring;
    int _tourStep;
    TourStep[] _steps = [];
    PageRoute _tourStart;

    /// <param name="Prepare">Opens the page the tip is about, before the tip shows.</param>
    /// <param name="Key">The part of the page the tip points at: the page finds it as [data-tour="key"] (Tour.tsx).</param>
    sealed record TourStep(string Title, string Text, Action? Prepare = null, string? Key = null);

    TourStep[] BuildTourSteps()
    {
        var game = AppState.Games.FirstOrDefault(g => !g.NotInstalled && !g.Installing);
        var list = new List<TourStep>
        {
            new(L.T("Welcome to Hybrid Launcher"),
                L.T("Your Steam, Epic, GOG and Xbox games in one place, with the tools PC players add to them: OptiScaler, ReShade, RenoDX, Luma, cloud saves and Smart HDR. This tour shows where each one is, on the real window; it takes about a minute.")),
            new(L.T("Your games"),
                L.T("Every installed game, grouped by launcher. Type here to search; the button beside the box sorts and filters. Right-click a game to pin it on top."),
                null, "search"),
        };
        if (game is not null)
        {
            list.Add(new(L.T("A game's page"),
                L.F("This is {0}'s page. Play starts the game; while it runs the same button stops it. Last played and play time are beside it.", game.Title),
                () => OpenGame(game.Id), "play"));
            if (!PageParts.HiddenEverywhere(AppState.Settings, PageParts.Hdr))
            list.Add(new(L.T("Smart HDR"),
                L.T("Turn it on and Windows HDR switches on when this game starts and off when it closes, even after a crash. When it is off, the tile shows what Windows HDR is now: On or Off."),
                null, "hdr"));
            // The tools the feature picker left out are not talked about.
            bool opti = !GameTabs.HiddenEverywhere("opti"), mods = !GameTabs.HiddenEverywhere("mods");
            list.Add(new(L.T("Tools for this game"),
                opti && mods ? L.T("Game has the overview, trailer and controller support. OptiScaler installs in one click and swaps DLSS, FSR and XeSS; Mods lists what is in the game folder and adds ReShade, RenoDX, Luma, DLSS 5 and DXVK; PCGamingWiki lists the game's known fixes. Drag a tab to reorder it.")
                : opti ? L.T("Game has the overview, trailer and controller support. OptiScaler installs in one click and swaps DLSS, FSR and XeSS. Drag a tab to reorder it.")
                : mods ? L.T("Game has the overview, trailer and controller support. Mods lists what is in the game folder and adds ReShade, RenoDX, Luma, DLSS 5 and DXVK. Drag a tab to reorder it.")
                : L.T("Game has the overview, trailer and controller support. Drag a tab to reorder it; Settings → Features turns the mod tools on."),
                null, "tabs"));
            list.Add(new(L.T("Game settings"),
                L.T("The gear opens the game's properties: launch options, which exe to start, desktop shortcut, files and uninstall."),
                null, "more"));
        }
        list.Add(new(L.T("Library"),
            L.T("Every game you own as covers, installed or not, with search and filters. A game that is not installed has Download on its page."),
            OpenLibrary, "library"));
        list.Add(new(L.T("Downloads"),
            L.T("Sign in to Steam, Epic or GOG with Accounts at the top right of this page to install the games you own. Downloads and game updates show here, with pause and resume."),
            OpenDownloads, "downloads"));
        list.Add(new(L.T("My PC"),
            L.T("Your graphics card, processor, memory and displays, with the exact version of every upscaler and frame generation your card runs, and Windows' own graphics switches."),
            OpenHardware, "mypc"));
        list.Add(new(L.T("Missing a game?"),
            L.T("Add its .exe, or a whole folder of games: each sub-folder becomes a game."),
            null, "add"));
        list.Add(new(L.T("Settings"),
            L.T("Colour themes, cloud saves (OneDrive, MEGA or a folder), achievement pop-ups, game updates and the app's own updates. This tour is in Settings → Features → Welcome tour."),
            null, "settings"));
        list.Add(new(L.T("You're set"),
            L.T("Open any game from the list to start. Have fun!")));
        return list.ToArray();
    }

    /// <summary>Starts the tour from its first tip (first start, or Settings → Take the tour again).</summary>
    public void StartTour()
    {
        EndTour(markSeen: false);
        _steps = BuildTourSteps();
        _tourStep = 0;
        _tourStart = _current;
        _touring = true;
        ShowTourStep();
    }

    void MoveTour(int by)
    {
        if (!_touring) return;
        _tourStep += by;
        if (_tourStep >= _steps.Length) { EndTour(markSeen: true); return; }
        _tourStep = Math.Max(0, _tourStep);
        DispatcherQueue.TryEnqueue(ShowTourStep);
    }

    void ShowTourStep()
    {
        if (!_touring) return;
        int at = _tourStep;
        var step = _steps[at];
        if (step.Prepare is { } prepare)
        {
            try { prepare(); } catch (Exception ex) { Log.Warn($"Tour: {ex.Message}"); }
            // The page it opened lays out first: the tip then finds its control where it really is.
            // Only if the tour is still on this step (Next or Back pressed twice quickly moves on without it).
            TourLater(450, () => { if (_touring && _tourStep == at) OpenTourTip(step); });
        }
        else OpenTourTip(step);
    }

    // Through Later, which holds the timer: a timer nothing held was collected while Downloads loaded, the next tip never
    // opened and the tour looked closed after Next.
    void TourLater(int ms, Action action) => Later.Run(DispatcherQueue, TimeSpan.FromMilliseconds(ms), action);

    /// <summary>The step drawn by the page (Tour.tsx): its text, where it points and its buttons.</summary>
    void OpenTourTip(TourStep step)
    {
        if (!_touring || _closed) return;
        bool isLast = _tourStep == _steps.Length - 1;
        TourFeed.Show(new System.Text.Json.Nodes.JsonObject
        {
            ["index"] = _tourStep,
            ["count"] = _steps.Length,
            ["title"] = step.Title,
            ["text"] = step.Text,
            ["target"] = step.Key,
            ["last"] = isLast,
            ["next"] = _tourStep == 0 ? L.T("Start") : isLast ? L.T("Let's go") : L.T("Next"),
            ["skip"] = L.T("Skip tour"),
            ["back"] = L.T("Back"),
            ["of"] = isLast ? "" : L.F("{0} of {1}", _tourStep, _steps.Length - 2),
            ["support"] = _tourStep == 0 ? TourFeed.Support() : null,
        });
    }

    internal void TourMoveFromWeb(int by) => MoveTour(by);
    internal void TourEndFromWeb() => EndTour(markSeen: true);

    void EndTour(bool markSeen)
    {
        TourFeed.Show(null);
        if (_touring)
        {
            _touring = false;
            // Back where the tour started.
            if (markSeen && _current != _tourStart && _tourStart.Name != "home") Navigate(_tourStart);
        }
        if (markSeen && !AppState.Settings.TourSeen)
        {
            AppState.Settings.TourSeen = true;
            // A first start: this version is the one the welcome was about, no "new version" window for it.
            AppState.Settings.LastVersionSeen = AppUpdates.Current.ToString(3);
            SettingsStore.Save();
        }
    }

    /// <summary>At the first start, once the window has settled: the feature picker, then the tour (not in the self-test, not from the tray).</summary>
    void MaybeStartTour()
    {
        if (AppState.Settings.TourSeen) { MaybeShowWhatsNew(); return; }
        if (_hidden || Environment.GetCommandLineArgs().Contains("--selftest", StringComparer.OrdinalIgnoreCase)) return;
        var timer = DispatcherQueue.CreateTimer();
        timer.Interval = TimeSpan.FromSeconds(1.5);
        timer.IsRepeating = false;
        timer.Tick += (t, _) =>
        {
            t.Stop();
            if (_closed || _hidden || AppState.Settings.TourSeen) return;
            // First the features to keep, then the tour shows only those.
            if (!AppState.Settings.FeaturesChosen) ShowFeaturePicker(firstStart: true, StartTour);
            else StartTour();
        };
        _tourTimer = timer;
        timer.Start();
    }

    DispatcherQueueTimer? _tourTimer;

    /// <summary>Self-test: the tour's steps one by one.</summary>
    internal bool SelfTestTourStep(int step)
    {
        if (step > 0 && _touring && _steps[_tourStep].Key == "play" && WebGameId is null)
            throw new InvalidOperationException("the tour did not open the game's page");
        if (step == 0) StartTour();
        else if (step >= _steps.Length) { EndTour(markSeen: false); return false; }
        else MoveTour(+1);
        return true;
    }
}
