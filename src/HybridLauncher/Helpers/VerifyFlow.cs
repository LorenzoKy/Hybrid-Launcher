using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Core.Detection;

namespace HybridLauncher.Helpers;

/// <summary>
/// "Verify game files…" (2.1): says what will happen, warns about the mods a verify can undo, then has the game's own
/// launcher verify it: started at once (Steam, Epic) or opened with the steps (the others). See <see cref="GameVerify"/>.
/// 2.1-rc.3 verified inside Hybrid Launcher (<see cref="Downloads.StartVerify"/>); it did not work well enough and is off
/// since 2.1-rc.4 (the user's call), so the launcher always does it.
/// </summary>
public static class VerifyFlow
{
    public static async Task RunAsync(Game game)
    {
        if (GameSessions.IsActive(game.Id)) { App.Window?.ShowInfo(L.F("Close {0} first: its files are in use.", game.Title)); return; }
        if (Downloads.Updating(game.Id)) { App.Window?.OpenDownloads(); return; }
        var plan = GameVerify.For(game);

        {
            if (!plan.Possible)
            {
                var modal = Web.WebDialogs.Open(new System.Text.Json.Nodes.JsonObject
                {
                    ["title"] = L.T("Verify game files"),
                    ["body"] = new System.Text.Json.Nodes.JsonArray((System.Text.Json.Nodes.JsonNode)(game.Direct
                        ? L.T("Hybrid Launcher downloaded this game itself, so no launcher keeps a list of its files to check them against. Download it again to repair it.")
                        : L.T("This game was not installed by a launcher Hybrid Launcher knows, so nothing can check its files. Reinstall it to repair it."))),
                    ["buttons"] = new System.Text.Json.Nodes.JsonArray((System.Text.Json.Nodes.JsonNode)Web.WebDialogs.Button("close", L.T("Close"), "accent")),
                    ["default"] = "close",
                });
                await modal.NextAsync();
                return;
            }
            AppState.Settings.Games.TryGetValue(game.Id, out var wgs);
            List<ModTag> wmods;
            try { wmods = await Task.Run(() => InstalledMods.Find(game, wgs)); } catch { wmods = []; }
            var body = L.F("{0} checks every file of {1} against its own list and downloads again what is missing or damaged. It helps when the game crashes at start, after a failed update, or when a mod left it broken.", plan.Launcher!, game.Title);
            if (wmods.Count > 0)
            {
                var mNames = string.Join(", ", wmods.Select(m => m.Short switch { "Opti" => "OptiScaler", "RS" => "ReShade", "RDX" => "RenoDX", "U+" => "Ultra+", _ => m.Short }).Distinct());
                body += "\n\n" + L.T("Mods in this game") + ": " + L.F("Installed here: {0}. A verify puts back any game file a mod replaced (a swapped DLSS or FSR dll, a patched exe); files a mod added are usually left alone. Check the mods' tabs afterwards.", mNames);
            }
            if (!plan.Direct && plan.Steps is { } wsteps)
                body += "\n\n" + L.F("{0} has no direct link for this: Hybrid Launcher opens it, then:", plan.Launcher!) + "\n" + L.T(wsteps);
            if (!await Web.WebDialogs.ConfirmAsync(L.F("Verify the files of {0}", game.Title), body, plan.Direct ? L.T("Verify") : L.F("Open {0}", plan.Launcher!))) return;
            Log.Info($"Verify {game.Name} through {plan.Launcher} ({(plan.Direct ? "direct" : "steps")})");
            if (!GameVerify.Start(plan)) App.Window?.ShowInfo(L.F("{0} could not be opened. Is it installed?", plan.Launcher!));
            else if (plan.Direct) App.Window?.ShowInfo(L.F("{0} is checking the files of {1}.", plan.Launcher!, game.Title));
            return;
        }
    }
}
