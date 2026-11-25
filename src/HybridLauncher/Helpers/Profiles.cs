using HybridLauncher.Core;

namespace HybridLauncher.Helpers;

/// <summary>
/// The local users of Hybrid Launcher (2.1): each a name and a picture the user picks, shown under the title and leading to
/// their dashboard (Views.ProfilePage). One is in use at a time; switching is a click in the profile's menu. The library, play
/// time and achievements are this PC's, so every profile's dashboard sums up the same games.
/// </summary>
public static class Profiles
{
    static AppSettings S => AppState.Settings;

    /// <summary>The profile in use, or null before the first one is made.</summary>
    public static UserProfile? Active => S.Profiles.FirstOrDefault(p => p.Id == S.ActiveProfile) ?? S.Profiles.FirstOrDefault();

    /// <summary>Raised on the UI thread when a profile is made, changed, switched or removed.</summary>
    public static event Action? Changed;

    /// <summary>Adds a profile and puts it in use.</summary>
    public static void Add(UserProfile p)
    {
        S.Profiles.Add(p);
        S.ActiveProfile = p.Id;
        SettingsStore.Save();
        Changed?.Invoke();
    }

    public static void Switch(UserProfile p)
    {
        S.ActiveProfile = p.Id;
        SettingsStore.Save();
        Log.Info("Profile switched");
        Changed?.Invoke();
    }

    public static void Remove(UserProfile p)
    {
        S.Profiles.Remove(p);
        if (S.ActiveProfile == p.Id) S.ActiveProfile = S.Profiles.FirstOrDefault()?.Id;
        SettingsStore.Save();
        DeletePicture(p.Picture);
        Changed?.Invoke();
    }

    static void DeletePicture(string? path)
    {
        if (path is null) return;
        try { if (File.Exists(path)) File.Delete(path); }
        catch (Exception ex) { Log.Warn($"Profile picture: {ex.Message}"); }
    }

    /// <summary>The first letters of up to two words of the name ("Alex Rivera" → "AR").</summary>
    public static string Initials(string name)
    {
        var words = name.Split(' ', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);
        var s = string.Concat(words.Take(2).Select(w => char.ToUpperInvariant(w[0])));
        return s.Length > 0 ? s : "?";
    }
}
