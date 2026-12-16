using System.Text.Json.Nodes;
using HybridLauncher.Core;

namespace HybridLauncher.Web;

/// <summary>
/// The welcome tour and the "welcome to the new version" window on the web pages (Tour.tsx, Modal.tsx). The steps and their
/// words stay MainWindow.Tour's; a step's target is named by a key the page finds on itself (data-tour).
/// </summary>
internal static class TourFeed
{
    public static void Register()
    {
        WebBridge.On("tour.move", a => App.Window?.TourMoveFromWeb((int)WebBridge.Num(a, "by")));
        WebBridge.On("tour.end", _ => App.Window?.TourEndFromWeb());
        WebBridge.On("support.kofi", a =>
        {
            Log.Info($"{WebBridge.Str(a, "where")}: Ko-fi opened");
            try { GameLauncher.OpenUri(MainWindow.KofiUrl); }
            catch (Exception ex) { App.Window?.ShowError(L.T("Action failed"), ex.Message, ex); }
        });
    }

    public static void Show(JsonObject? step) => WebHost.Post("tour", step);

    /// <summary>The words of the support card (Ko-fi), for the welcome step and the new-version window.</summary>
    public static JsonObject Support() => new()
    {
        ["title"] = L.T("Developed by LorenzoKy"),
        ["text"] = L.F("If {0} has earned a place on your PC, you can buy me a slice of pizza.", AppInfo.Name),
        ["button"] = L.T("Support on Ko-fi"),
    };
}
