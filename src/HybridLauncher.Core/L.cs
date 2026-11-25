using System.Globalization;

namespace HybridLauncher.Core;

/// <summary>
/// The UI language. The English text in the code is the key: <see cref="T"/> returns its translation for the chosen language,
/// or the English itself when there is none. Picked once at start (Settings → Appearance → Language, "auto" = Windows' language).
/// </summary>
public static class L
{
    static IReadOnlyDictionary<string, string>? _table;

    /// <summary>"en" or "it": the language the UI is shown in this session.</summary>
    public static string Language { get; private set; } = "en";

    public static bool Italian => Language == "it";

    /// <summary>The languages offered in Settings: (setting value, name in its own language).</summary>
    public static readonly (string Key, string Name)[] Choices = [("auto", "Automatic (Windows)"), ("en", "English"), ("it", "Italiano")];

    /// <summary>Windows' own culture (the regional format), as it was before <see cref="Init"/>.</summary>
    public static CultureInfo SystemCulture { get; private set; } = CultureInfo.CurrentCulture;

    /// <summary>Windows' display language, as it was before <see cref="Init"/>.</summary>
    public static CultureInfo SystemUICulture { get; private set; } = CultureInfo.CurrentUICulture;

    /// <summary>The language "auto" stands for: Italian on an Italian Windows, English otherwise.</summary>
    public static string AutoLanguage => SystemUICulture.TwoLetterISOLanguageName == "it" ? "it" : "en";

    /// <summary>The only formats the app runs with: the ones it is tested in.</summary>
    public static readonly string[] Formats = ["en-US", "en-GB", "it-IT"];

    public static void Init(string? setting)
    {
        // HL_SYSTEM_FORMAT pretends Windows' regional format is another one (tests: "hi-IN", "th-TH", "ar-SA"); the UI language stays.
        if (Environment.GetEnvironmentVariable("HL_SYSTEM_FORMAT") is { Length: > 0 } format)
            CultureInfo.CurrentCulture = CultureInfo.GetCultureInfo(format);
        SystemCulture = CultureInfo.CurrentCulture;
        SystemUICulture = CultureInfo.CurrentUICulture;
        Language = setting is "en" or "it" ? setting : AutoLanguage;
        _table = Language == "it" ? Localization.Italian.Table : null;
        // Dates and numbers follow the UI language: English on an Italian Windows showed "18 lug 2026" and "15,9 GB". And only in
        // a format the app is tested in, as Windows ships it: a format Windows has only in Unicode (Hindi, Georgian: no OEM code
        // page, issue #1), another calendar (Thai, Persian), other digits, or separators changed in Control Panel never reach the
        // app's own parsing. US English stays US English; any other English is British English; Italian is Italian.
        var culture = CultureInfo.GetCultureInfo(Language == "it" ? "it-IT" : SystemCulture.Name == "en-US" ? "en-US" : "en-GB");
        CultureInfo.DefaultThreadCurrentCulture = CultureInfo.DefaultThreadCurrentUICulture = culture;
        CultureInfo.CurrentCulture = CultureInfo.CurrentUICulture = culture;
    }

    /// <summary>The text in the UI language.</summary>
    public static string T(string english) => _table is not null && _table.TryGetValue(english, out var s) ? s : english;

    static Dictionary<string, string>? _reverse;

    /// <summary>
    /// The English text a translated one was made from, or "" when there is none (an English UI, or a text not in the table).
    /// Settings search finds a setting by its English name in any UI language.
    /// </summary>
    public static string English(string shown)
    {
        if (_table is null || string.IsNullOrEmpty(shown)) return "";
        if (_reverse is null)
        {
            var map = new Dictionary<string, string>(StringComparer.Ordinal);
            foreach (var (en, tr) in _table) map.TryAdd(tr, en);
            _reverse = map;
        }
        return _reverse.TryGetValue(shown, out var english) && english != shown ? english : "";
    }

    /// <summary>A format string in the UI language, filled with <paramref name="args"/>.</summary>
    public static string F(string english, params object?[] args) => string.Format(CultureInfo.CurrentCulture, T(english), args);

    /// <summary>Singular or plural ("{0} game" / "{0} games"), filled with the count.</summary>
    public static string N(long count, string one, string many) => F(count == 1 ? one : many, count);

    static readonly Dictionary<string, (string Trophy, string Progress)> AchByLang = new(StringComparer.OrdinalIgnoreCase)
    {
        ["es"] = ("¡Trofeo obtenido!", "Progreso: {0}"),
        ["fr"] = ("Trophée obtenu !", "Progression : {0}"),
        ["de"] = ("Trophäe verdient!", "Fortschritt: {0}"),
        ["pt"] = ("Troféu conquistado!", "Progresso: {0}"),
        ["pl"] = ("Zdobyto trofeum!", "Postęp: {0}"),
        ["nl"] = ("Trofee verdiend!", "Voortgang: {0}"),
        ["ru"] = ("Трофей получен!", "Прогресс: {0}"),
        ["ja"] = ("トロフィーを獲得しました！", "進捗: {0}"),
        ["ko"] = ("트로피를 획득했습니다!", "진행도: {0}"),
        ["zh-hans"] = ("已获得奖杯！", "进度: {0}"),
        ["zh-hant"] = ("已獲得獎盃！", "進度: {0}"),
    };

    /// <summary>
    /// Achievement pop-up phrases ("Trophy earned!", "Progress: {0}") in Windows' display language
    /// (<see cref="Achievements.AchievementLanguage.Culture"/>), matching the achievements' own language.
    /// </summary>
    public static string AchT(string english, CultureInfo? winCulture = null)
    {
        var c = winCulture ?? Achievements.AchievementLanguage.Culture;
        var two = c.TwoLetterISOLanguageName;
        if (two.Equals("en", StringComparison.OrdinalIgnoreCase)) return T(english);
        if (two.Equals("it", StringComparison.OrdinalIgnoreCase))
            return Localization.Italian.Table.TryGetValue(english, out var tr) ? tr : english;
        string key = two.Equals("zh", StringComparison.OrdinalIgnoreCase)
            ? (c.Name.Contains("Hant", StringComparison.OrdinalIgnoreCase) || c.Name is "zh-TW" or "zh-HK" or "zh-MO" ? "zh-hant" : "zh-hans")
            : two;
        if (AchByLang.TryGetValue(key, out var pair))
            return english == "Trophy earned!" ? pair.Trophy : english == "Progress: {0}" ? pair.Progress : T(english);
        return T(english);
    }

    public static string AchF(string english, CultureInfo? winCulture, params object?[] args) =>
        string.Format(winCulture ?? CultureInfo.CurrentCulture, AchT(english, winCulture), args);
}
