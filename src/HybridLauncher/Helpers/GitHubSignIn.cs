using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Net;
using HybridLauncher.Web;

namespace HybridLauncher.Helpers;

/// <summary>
/// The optional GitHub sign-in that lifts GitHub's limit on listing releases (OptiScaler, forks, ReShade, mods), in a window of
/// the pages: it shows the code, opens github.com/login/device and waits there until the user confirms (or cancels). Also opened
/// by the app itself when that limit runs out (the toast's Sign in button: "github.signIn").
/// </summary>
public static class GitHubSignIn
{
    static bool _open;

    public static void Register() => WebBridge.On("github.signIn", a => { _ = SignInAsync(); });

    /// <summary>Returns true when signed in.</summary>
    public static async Task<bool> SignInAsync()
    {
        if (_open || !GitHubAuth.CanSignIn || !await WebDialogs.ReadyAsync()) return false;
        _open = true;
        using var cts = new CancellationTokenSource();
        string userCode = "…";
        string? uri = null;
        string statusText = L.T("Asking GitHub for a code…");
        JsonObject Spec() => new()
        {
            ["body"] = new JsonArray((JsonNode)L.T("Type this code on GitHub's page and confirm. Hybrid Launcher asks for no permissions: it can only read what anyone can see, to list versions.")),
            ["code"] = userCode,
            ["status"] = statusText,
        };
        var spec = Spec();
        spec["title"] = L.T("Sign in to GitHub");
        spec["buttons"] = new JsonArray(
            (JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
            (JsonNode)WebDialogs.Button("copy", L.T("Copy code and open GitHub"), "accent", keep: true));
        spec["default"] = "copy";
        var modal = WebDialogs.Open(spec);
        bool ok = false;
        var flow = GitHubAuth.SignInAsync(d =>
        {
            userCode = d.UserCode;
            uri = d.VerificationUri;
            statusText = L.F("Waiting for you to confirm on {0}…", d.VerificationUri.Replace("https://", ""));
            modal.Patch(Spec());
        }, cts.Token);
        _ = flow.ContinueWith(t =>
        {
            if (t.IsCompletedSuccessfully) { ok = true; modal.Close(); modal.Answer(new JsonObject { ["button"] = "done" }); }
            else if (t.Exception?.GetBaseException() is { } ex) { statusText = ex.Message; modal.Patch(Spec()); }
        }, TaskScheduler.Default);
        try
        {
            while (true)
            {
                var r = await modal.NextAsync();
                if (WebBridge.Str(r, "button") != "copy") break;
                if (userCode != "…") ClipboardText.Set(userCode);
                if (uri is not null) GameLauncher.OpenUri(uri);
            }
        }
        finally
        {
            cts.Cancel();
            _open = false;
        }
        try { await flow; } catch { /* cancelled, or the error is already in the window */ }
        if (ok) App.Window?.ShowSuccess(L.F("Signed in to GitHub as {0}. Version lists load again.", GitHubAuth.Login ?? "GitHub"));
        return ok;
    }
}

/// <summary>Text to the clipboard (Windows' own clipboard, from the UI thread).</summary>
public static class ClipboardText
{
    public static void Set(string text)
    {
        try
        {
            var pkg = new Windows.ApplicationModel.DataTransfer.DataPackage();
            pkg.SetText(text);
            Windows.ApplicationModel.DataTransfer.Clipboard.SetContent(pkg);
            Windows.ApplicationModel.DataTransfer.Clipboard.Flush();
        }
        catch (Exception ex) { Log.Warn($"Clipboard: {ex.Message}"); }
    }
}
