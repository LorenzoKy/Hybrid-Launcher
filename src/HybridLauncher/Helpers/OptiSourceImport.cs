using HybridLauncher.Core;
using HybridLauncher.Core.Opti;

namespace HybridLauncher.Helpers;

/// <summary>
/// Adding OptiScaler builds (2.0.0-rc.18): a build imported from a folder or an archive (one shared on Discord, a test build),
/// or a fork added by its GitHub address. Shared by the OptiScaler tab and the Auto tab, so both import the same way, with the
/// same checks and the same messages.
/// </summary>
public static class OptiSourceImport
{
    /// <summary>A build folder picked by the user, imported into the custom builds folder; null when cancelled or it failed (said).</summary>
    public static async Task<CustomBuild?> ImportFolderAsync() => await ImportAsync(await Pickers.PickFolderAsync(App.Window!));

    /// <summary>A .zip / .7z / .rar picked by the user, extracted into the custom builds folder; null when cancelled or it failed (said).</summary>
    public static async Task<CustomBuild?> ImportArchiveAsync() => await ImportAsync(await Pickers.PickFileAsync(App.Window!, ".zip", ".7z", ".rar"));

    /// <summary>Imports a build folder or archive; the result is said in a toast. Null when <paramref name="source"/> is null or it failed.</summary>
    public static async Task<CustomBuild?> ImportAsync(string? source)
    {
        if (source is null) return null;
        try
        {
            var build = await Task.Run(() => CustomBuilds.ImportAsync(AppState.Settings, source));
            App.Window?.ShowSuccess(L.F("Imported \"{0}\": OptiScaler {1}.", build.Name, build.PrettyVersion));
            return build;
        }
        catch (Exception ex)
        {
            Log.Warn($"Import of {source} failed: {ex.Message}");
            App.Window?.ShowError(L.T("Could not import the build"), ex.Message, ex);
            return null;
        }
    }

}
