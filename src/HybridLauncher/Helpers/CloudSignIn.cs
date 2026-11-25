using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Cloud;
using HybridLauncher.Web;

namespace HybridLauncher.Helpers;

/// <summary>
/// Signing in to a cloud for saves: the provider's own page opens in the user's browser, and a window of the pages waits for it
/// (with a way to open the page again or to cancel). Hybrid Launcher never sees the password.
/// </summary>
static class CloudSignIn
{
    /// <summary>Signs in to MEGA; returns the account's e-mail address, or null when cancelled.</summary>
    public static Task<string?> MegaAsync() => BrowserAsync("MEGA",
        L.T("MEGA's sign-in page is open in your browser. Enter your e-mail and password there (and your two-factor code, if you use one); this window closes by itself."),
        L.T("Your e-mail and password go straight to MEGA, once. Hybrid Launcher keeps only the session MEGA opens, encrypted for your Windows user, never the password; signing out closes that session."),
        MegaAuth.SignInInBrowserAsync);

    static async Task<string?> BrowserAsync(string name, string waiting, string note, Func<Action<string>, CancellationToken, Task<string>> signIn)
    {
        if (!await WebDialogs.ReadyAsync()) return null;
        using var cts = new CancellationTokenSource();
        string? url = null;
        var modal = WebDialogs.Open(new JsonObject
        {
            ["title"] = L.F("Sign in to {0}", name),
            ["kind"] = "signin",
            ["brand"] = name,
            ["status"] = waiting,
            ["busy"] = true,
            ["note"] = note,
            ["buttons"] = new JsonArray((JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
                (JsonNode)WebDialogs.Button("again", L.T("Open the page again"), keep: true)),
        });
        var flow = signIn(u => { url = u; Ui.Open(u); }, cts.Token);
        _ = flow.ContinueWith(_ => modal.Answer(new JsonObject { ["button"] = "done" }), TaskScheduler.Default);
        while (true)
        {
            var pressed = WebBridge.Str(await modal.NextAsync(), "button");
            if (pressed == "again") { if (url is not null) Ui.Open(url); continue; }
            if (pressed != "done") cts.Cancel();
            break;
        }
        modal.Close();
        try
        {
            var email = await flow;
            App.Window?.ShowFromTray();
            return email;
        }
        catch (OperationCanceledException) { return null; }
        catch (Exception ex)
        {
            Log.Warn($"{name} sign-in: {ex.Message}");
            App.Window?.ShowError(L.F("Could not sign in to {0}", name), ex.Message, ex);
            return null;
        }
    }
}
