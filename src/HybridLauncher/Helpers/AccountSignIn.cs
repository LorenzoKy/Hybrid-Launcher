using System.Text.Json.Nodes;
using HybridLauncher.Core;
using HybridLauncher.Core.Accounts;
using HybridLauncher.Web;
using Microsoft.Web.WebView2.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// Signing in to a launcher account from Hybrid Launcher (3.0: no XAML).
/// Steam: a window of the pages laid out as the Steam client's own sign-in, name and password sent straight to Steam's
/// authentication (Steam Guard asked there) beside a QR code scanned with the Steam mobile app; only Steam's refresh token is kept.
/// Epic, GOG and Xbox: their own sign-in page in a browser window of its own above Hybrid Launcher (<see cref="PopupBrowser"/>),
/// which hands back a code; Hybrid Launcher never sees the password, and the app's window says what is going on meanwhile.
/// Tokens are kept encrypted for this Windows user.
/// </summary>
static class AccountSignIn
{
    /// <summary>Signs in; returns the account's name, or null when cancelled.</summary>
    public static async Task<string?> RunAsync(GameStore store)
    {
        try
        {
            var name = store switch
            {
                GameStore.Steam => await SteamAsync(),
                GameStore.Epic => await BrowserAsync("Epic Games", GameStore.Epic, EpicAccount.LoginUrl, async web =>
                {
                    if (!web.Source.StartsWith(EpicAccount.RedirectPrefix, StringComparison.OrdinalIgnoreCase)) return null;
                    var text = await web.ExecuteScriptAsync("document.body.innerText");
                    return EpicAccount.CodeFromPage(text);
                }, EpicAccount.SignInAsync),
                GameStore.Gog => await BrowserAsync("GOG", GameStore.Gog, GogAccount.LoginUrl,
                    web => Task.FromResult(GogAccount.CodeFromUrl(web.Source)), GogAccount.SignInAsync),
                _ => null,
            };
            if (name is null) return null;
            var a = AppState.Settings.Accounts;
            switch (store)
            {
                case GameStore.Steam: a.SteamName = name; a.Steam = true; break;
                case GameStore.Epic: a.EpicName = name; a.Epic = true; break;
                case GameStore.Gog: a.GogName = name; a.Gog = true; break;
            }
            SettingsStore.Save();
            Log.Info($"Signed in to {store}");
            return name;
        }
        catch (OperationCanceledException) { return null; }
        catch (Exception ex)
        {
            Log.Warn($"{store} sign-in: {ex.Message}");
            App.Window?.ShowError(L.F("Could not sign in to {0}", StoreLogos.Label(store)), ex.Message, ex);
            return null;
        }
    }

    public static void SignOut(GameStore store)
    {
        switch (store)
        {
            case GameStore.Steam: SteamAccount.SignOut(); AppState.Settings.Accounts.SteamName = null; break;
            case GameStore.Epic: EpicAccount.SignOut(); AppState.Settings.Accounts.EpicName = null; break;
            case GameStore.Gog: GogAccount.SignOut(); AppState.Settings.Accounts.GogName = null; break;
        }
        SettingsStore.Save();
        Log.Info($"Signed out of {store}");
    }

    // ---------- Steam: its own sign-in, in a window of the pages ----------

    /// <summary>What went wrong with a Steam sign-in, in words: a refusal from Steam, a dropped connection, or the error itself.</summary>
    static string SteamProblem(Exception ex) => ex switch
    {
        SteamKit2.Authentication.AuthenticationException ae => L.F("Steam said no: {0}", ae.Result),
        OperationCanceledException or TimeoutException => L.T("Steam closed the connection before the sign-in finished. Try again."),
        _ => ex.Message,
    };

    /// <summary>
    /// As the Steam client's sign-in window: name and password on the left (Steam Guard asked under them, or approved in the
    /// Steam mobile app), a QR code to scan with the Steam mobile app on the right. Whichever finishes first signs in.
    /// </summary>
    static async Task<string?> SteamAsync()
    {
        if (!await WebDialogs.ReadyAsync()) return null;
        var ui = DispatcherQueue.Main;
        var done = new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
        using var qrCts = new CancellationTokenSource();
        using var stop = new CancellationTokenSource();

        // What the window shows, patched as the sign-in goes on.
        string status = "", qrStatus = L.T("Use the Steam mobile app to sign in via QR code"), button = L.T("Sign in");
        string? qr = null;
        bool busy = false, askCode = false;
        JsonObject State() => new()
        {
            ["status"] = status,
            ["qr"] = qr,
            ["qrStatus"] = qrStatus,
            ["busy"] = busy,
            ["fields"] = Fields(),
            ["buttons"] = new JsonArray((JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
                (JsonNode)new JsonObject { ["id"] = "signin", ["label"] = button, ["style"] = "accent", ["keep"] = true, ["disabled"] = busy }),
        };
        JsonArray Fields()
        {
            var f = new JsonArray(
                (JsonNode)WebDialogs.Field("user", "text", L.T("Sign in with account name"), placeholder: L.T("The name you sign in with, not your profile name")),
                (JsonNode)WebDialogs.Field("pass", "password", L.T("Password")));
            if (askCode) f.Add((JsonNode)WebDialogs.Field("code", "code", "Steam Guard", placeholder: "ABC12"));
            foreach (var x in f) if (x is JsonObject o) o["disabled"] = busy && !askCode;
            return f;
        }

        var spec = State();
        spec["title"] = L.T("Sign in to Steam");
        spec["kind"] = "signin";
        spec["brand"] = "Steam";
        spec["qrTitle"] = L.T("Or sign in with QR");
        spec["note"] = L.T("Both ways go straight to Steam, which hands back a sign-in token; Hybrid Launcher keeps only that token, encrypted for your Windows user.");
        spec["default"] = "signin";
        spec["wide"] = true;
        var modal = WebDialogs.Open(spec);
        void Patch() => modal.Patch(State());

        void Finish(string? name)
        {
            if (!done.TrySetResult(name)) return;
            qrCts.Cancel();
            stop.Cancel();
            modal.Close();
            modal.Answer(new JsonObject { ["button"] = "done" });
        }

        // The QR code: Steam's own, renewed by Steam every so often; approved in the Steam mobile app, it signs in.
        async Task QrAsync(int attempt = 0)
        {
            try
            {
                var name = await SteamAccount.SignInWithQrAsync(url => ui.TryEnqueue(() => { qr = QrDataUrl(url); Patch(); }), qrCts.Token);
                ui.TryEnqueue(() => Finish(name));
            }
            catch (Exception ex)
            {
                if (qrCts.IsCancellationRequested) return;
                Log.Warn($"Steam QR sign-in: {ex.GetType().Name}: {ex.Message}");
                // Steam dropped the connection (not the user): a new code, once or twice, before giving up.
                if (ex is OperationCanceledException && attempt < 2)
                {
                    await QrAsync(attempt + 1);
                    return;
                }
                ui.TryEnqueue(() => { qrStatus = SteamProblem(ex); Patch(); });
            }
        }

        TaskCompletionSource<string>? waitingCode = null;
        async Task NameAndPasswordAsync(string user, string pass)
        {
            // One sign-in at a time with Steam: the QR code gives way to the name and password.
            qrCts.Cancel();
            qrStatus = L.T("Signing in with the account name instead.");
            busy = true;
            status = L.T("Signing in to Steam…");
            Patch();
            var guard = new Guard(ui, (email, hint, retry) =>
            {
                askCode = true;
                busy = false;
                status = (retry ? L.T("That code was not right. Try the new one.") + " " : "")
                    + (email ? L.F("Steam sent a code to {0}.", hint ?? L.T("your e-mail")) : L.T("Type the code shown in the Steam mobile app."));
                button = L.T("Continue");
                Patch();
                waitingCode = new TaskCompletionSource<string>(TaskCreationOptions.RunContinuationsAsynchronously);
                return waitingCode.Task;
            }, () => { status = L.T("Approve the sign-in in the Steam mobile app…"); Patch(); });
            try
            {
                // Closing the window stops it too (2.3: it kept waiting for Steam Guard and could still save a token).
                Finish(await SteamAccount.SignInAsync(user, pass, guard, stop.Token));
            }
            catch (Exception ex)
            {
                if (done.Task.IsCompleted) return;
                Log.Warn($"Steam sign-in: {ex.GetType().Name}: {ex.Message}");
                status = SteamProblem(ex);
                busy = askCode = false;
                button = L.T("Sign in");
                Patch();
            }
        }

        _ = QrAsync();
        try
        {
            while (!done.Task.IsCompleted)
            {
                var r = await modal.NextAsync();
                var pressed = WebBridge.Str(r, "button");
                if (pressed == "done") break;
                if (pressed != "signin") { Finish(null); break; }
                var values = r["values"] as JsonObject ?? [];
                if (waitingCode is { } wait)
                {
                    var code = WebDialogs.Val(values, "code").Trim().ToUpperInvariant();
                    if (code.Length == 0) continue;
                    waitingCode = null;
                    busy = true;
                    status = L.T("Signing in to Steam…");
                    Patch();
                    wait.TrySetResult(code);
                    continue;
                }
                if (busy) continue;
                var user = WebDialogs.Val(values, "user").Trim();
                var pass = WebDialogs.Val(values, "pass");
                if (user.Length == 0 || pass.Length == 0) continue;
                _ = NameAndPasswordAsync(user, pass);
            }
        }
        finally
        {
            waitingCode?.TrySetCanceled();
            qrCts.Cancel();
            stop.Cancel();
        }
        return await done.Task;
    }

    /// <summary>The address as a QR code picture (black on white, crisp at any scale), as a data URL for the page.</summary>
    static string QrDataUrl(string url)
    {
        using var gen = new QRCoder.QRCodeGenerator();
        using var data = gen.CreateQrCode(url, QRCoder.QRCodeGenerator.ECCLevel.M);
        var png = new QRCoder.PngByteQRCode(data).GetGraphic(10);
        return "data:image/png;base64," + Convert.ToBase64String(png);
    }

    /// <summary>Steam Guard's questions, asked from SteamKit2's threads and answered in the window on the UI thread.</summary>
    sealed class Guard(DispatcherQueue ui, Func<bool, string?, bool, Task<string>> ask, Action waitForApp) : SteamAccount.IGuard
    {
        public Task<string> CodeAsync(bool email, string? hint, bool retry) => OnUi(() => ask(email, hint, retry));

        public Task<bool> ApproveInAppAsync() => OnUi(() =>
        {
            waitForApp();
            return Task.FromResult(true);
        });

        Task<T> OnUi<T>(Func<Task<T>> work)
        {
            var tcs = new TaskCompletionSource<T>();
            ui.TryEnqueue(async () =>
            {
                try { tcs.SetResult(await work()); }
                catch (Exception ex) { tcs.SetException(ex); }
            });
            return tcs.Task;
        }
    }

    // ---------- Epic, GOG and Xbox: their own sign-in page, in a browser window ----------

    /// <summary>A Microsoft account for Xbox achievements (Settings → Achievements); returns the gamertag, or null when cancelled.</summary>
    public static async Task<string?> XboxAsync()
    {
        try
        {
            var tag = await BrowserAsync("Xbox", GameStore.Xbox, HybridLauncher.Core.Achievements.XboxAccount.LoginUrl,
                web => Task.FromResult(HybridLauncher.Core.Achievements.XboxAccount.CodeFromUrl(web.Source)),
                HybridLauncher.Core.Achievements.XboxAccount.SignInAsync);
            if (tag is not null) Log.Info("Signed in to Xbox");
            return tag;
        }
        catch (OperationCanceledException) { return null; }
        catch (Exception ex)
        {
            Log.Warn($"Xbox sign-in: {ex.Message}");
            App.Window?.ShowError(L.F("Could not sign in to {0}", "Xbox"), ex.Message, ex);
            return null;
        }
    }

    /// <summary>
    /// The launcher's own sign-in page in a browser window above Hybrid Launcher; the app's window says what is going on and can
    /// cancel. When the page hands back its code (in its address or its text) the window closes and the code is traded for the
    /// account. Returns the account's name, or null when cancelled.
    /// </summary>
    static async Task<string?> BrowserAsync(string label, GameStore store, string url,
        Func<CoreWebView2, Task<string?>> codeOf, Func<string, CancellationToken, Task<string>> signIn)
    {
        if (!await WebDialogs.ReadyAsync()) return null;
        var done = new TaskCompletionSource<string?>(TaskCreationOptions.RunContinuationsAsynchronously);
        string status = L.F("Sign in on {0}'s own page: Hybrid Launcher never sees your password.", label);
        bool busy = false;
        JsonObject State() => new()
        {
            ["status"] = status,
            ["busy"] = busy,
            ["buttons"] = new JsonArray((JsonNode)WebDialogs.Button("cancel", L.T("Cancel")),
                (JsonNode)new JsonObject { ["id"] = "again", ["label"] = L.T("Open the page again"), ["keep"] = true, ["disabled"] = busy }),
        };
        var spec = State();
        spec["title"] = L.F("Sign in to {0}", label);
        spec["kind"] = "signin";
        spec["brand"] = store.ToString();
        spec["default"] = "again";
        var modal = WebDialogs.Open(spec);
        void Patch() => modal.Patch(State());
        PopupBrowser? popup = null;

        async Task OpenPageAsync()
        {
            popup?.Close();
            try { popup = await PopupBrowser.OpenAsync(L.F("Sign in to {0}", label), url, 620, 780); }
            catch (Exception ex)
            {
                status = L.F("The sign-in page could not open (Microsoft Edge WebView2 is needed): {0}", ex.Message);
                Patch();
                return;
            }
            var mine = popup;
            if (mine.Core is not { } core) return;
            core.NavigationCompleted += async (_, e) =>
            {
                if (!e.IsSuccess) Log.Warn($"{label} sign-in page: {e.WebErrorStatus} ({e.HttpStatusCode})");
                if (busy || done.Task.IsCompleted) return;
                string? code;
                try { code = await codeOf(core); } catch { code = null; }
                if (code is null) return;
                busy = true;
                status = L.T("Signing in…");
                Patch();
                mine.Close();
                try
                {
                    var name = await signIn(code, CancellationToken.None);
                    done.TrySetResult(name);
                    modal.Close();
                    modal.Answer(new JsonObject { ["button"] = "done" });
                }
                catch (Exception ex)
                {
                    Log.Warn($"{label} sign-in: {ex.Message}");
                    status = ex.Message;
                    busy = false;
                    Patch();
                }
            };
            // The user closed the page's window without signing in: the app's window says how to open it again.
            _ = mine.Closed.ContinueWith(_ => DispatcherQueue.Main.TryEnqueue(() =>
            {
                if (busy || done.Task.IsCompleted || !ReferenceEquals(popup, mine)) return;
                status = L.F("{0}'s page was closed. Open it again to sign in.", label);
                Patch();
            }), TaskScheduler.Default);
        }

        await OpenPageAsync();
        try
        {
            while (!done.Task.IsCompleted)
            {
                var r = await modal.NextAsync();
                var pressed = WebBridge.Str(r, "button");
                if (pressed == "done") break;
                if (pressed == "again") { if (!busy) await OpenPageAsync(); continue; }
                done.TrySetResult(null);
                break;
            }
        }
        finally
        {
            popup?.Close();
        }
        return await done.Task;
    }
}
