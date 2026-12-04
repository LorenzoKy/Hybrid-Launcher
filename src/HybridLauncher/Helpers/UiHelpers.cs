using HybridLauncher.Core;
using Windows.UI;

namespace HybridLauncher.Helpers;

/// <summary>Runs something once after a delay on a UI thread.</summary>
public static class Later
{
    // Timers are held here until they fire: one nobody holds can be collected before it ticks (a page that allocates a lot
    // while loading triggers that), and its action then never runs.
    static readonly HashSet<DispatcherQueueTimer> Pending = [];

    public static void Run(DispatcherQueue queue, TimeSpan delay, Action action)
    {
        var timer = queue.CreateTimer();
        timer.Interval = delay;
        timer.IsRepeating = false;
        lock (Pending) Pending.Add(timer);
        timer.Tick += (t, _) =>
        {
            t.Stop();
            lock (Pending) Pending.Remove(t);
            // Once the window has closed nothing delayed starts any more.
            if (App.ShuttingDown) return;
            try { action(); }
            catch (Exception ex) { Log.Warn($"Delayed UI action: {ex.Message}"); }
        };
        timer.Start();
    }
}

/// <summary>Monochrome store logos (Steam, Epic and GOG paths from Simple Icons, CC0) that follow the text colour.</summary>
public static class StoreLogos
{
    const string Steam = "M 11.979 0 C 5.678 0 .511 4.86 .022 11.037 l 6.432 2.658 c .545 -.371 1.203 -.59 1.912 -.59 .063 0 .125 .004 .188 .006 l 2.861 -4.142 V 8.91 c 0 -2.495 2.028 -4.524 4.524 -4.524 2.494 0 4.524 2.031 4.524 4.527 s -2.03 4.525 -4.524 4.525 h -.105 l -4.076 2.911 c 0 .052 .004 .105 .004 .159 0 1.875 -1.515 3.396 -3.39 3.396 -1.635 0 -3.016 -1.173 -3.331 -2.727 L .436 15.27 C 1.862 20.307 6.486 24 11.979 24 c 6.627 0 11.999 -5.373 11.999 -12 S 18.605 0 11.979 0 z M 7.54 18.21 l -1.473 -.61 c .262 .543 .714 .999 1.314 1.25 1.297 .539 2.793 -.076 3.332 -1.375 .263 -.63 .264 -1.319 .005 -1.949 s -.75 -1.121 -1.377 -1.383 c -.624 -.26 -1.29 -.249 -1.878 -.03 l 1.523 .63 c .956 .4 1.409 1.5 1.009 2.455 -.397 .957 -1.497 1.41 -2.454 1.012 H 7.54 z m 11.415 -9.303 c 0 -1.662 -1.353 -3.015 -3.015 -3.015 -1.665 0 -3.015 1.353 -3.015 3.015 0 1.665 1.35 3.015 3.015 3.015 1.663 0 3.015 -1.35 3.015 -3.015 z m -5.273 -.005 c 0 -1.252 1.013 -2.266 2.265 -2.266 1.249 0 2.266 1.014 2.266 2.266 0 1.251 -1.017 2.265 -2.266 2.265 -1.253 0 -2.265 -1.014 -2.265 -2.265 z";

    const string Epic = "M3.537,0 C2.165,0 1.66,0.506 1.66,1.879 L1.66,18.44 C1.659,18.585 1.666,18.729 1.68,18.873 C1.711,19.173 1.717,19.463 1.996,19.793 C2.023,19.826 2.307,20.038 2.307,20.038 C2.46,20.113 2.565,20.168 2.737,20.238 L11.072,23.729 C11.505,23.928 11.686,24.005 12,23.999 L12.002,23.999 C12.316,24.005 12.497,23.928 12.93,23.729 L21.265,20.237 C21.437,20.167 21.542,20.113 21.695,20.037 C21.695,20.037 21.979,19.826 22.006,19.794 C22.286,19.464 22.291,19.173 22.322,18.874 C22.336,18.73 22.343,18.585 22.342,18.44 L22.342,1.879 C22.342,0.506 21.836,-0.001 20.464,-0.001 L3.537,0 Z M16.903,3.11 L17.583,3.11 C18.721,3.11 19.271,3.663 19.271,4.806 L19.271,6.686 L17.897,6.686 L17.897,4.886 C17.897,4.517 17.727,4.346 17.374,4.346 L17.139,4.346 C16.772,4.346 16.602,4.516 16.602,4.885 L16.602,10.695 C16.602,11.064 16.772,11.235 17.139,11.235 L17.401,11.235 C17.754,11.235 17.924,11.064 17.924,10.695 L17.924,8.619 L19.297,8.619 L19.297,10.762 C19.297,11.906 18.735,12.472 17.597,12.472 L16.903,12.472 C15.765,12.472 15.203,11.906 15.203,10.762 L15.203,4.82 C15.203,3.676 15.765,3.111 16.903,3.111 L16.903,3.11 Z M4.717,3.19 L7.831,3.19 L7.831,4.464 L6.117,4.464 L6.117,7.067 L7.765,7.067 L7.765,8.342 L6.117,8.342 L6.117,11.116 L7.857,11.116 L7.857,12.391 L4.717,12.391 L4.717,3.19 Z M8.533,3.19 L10.731,3.19 C11.869,3.19 12.431,3.754 12.431,4.898 L12.431,7.343 C12.431,8.487 11.869,9.053 10.731,9.053 L9.932,9.053 L9.932,12.391 L8.532,12.391 L8.533,3.19 Z M13.063,3.19 L14.463,3.19 L14.463,12.391 L13.063,12.391 L13.063,3.19 Z M9.933,4.425 L9.933,7.817 L10.508,7.817 C10.862,7.817 11.031,7.646 11.031,7.277 L11.031,4.965 C11.031,4.597 10.861,4.425 10.508,4.425 L9.933,4.425 Z M6.193,14.572 C6.395,14.573 6.595,14.609 6.784,14.68 C6.963,14.752 7.128,14.853 7.274,14.979 L6.822,15.525 C6.729,15.445 6.626,15.38 6.514,15.33 C6.399,15.283 6.275,15.26 6.151,15.262 C6.054,15.261 5.959,15.282 5.871,15.322 C5.786,15.361 5.71,15.416 5.647,15.485 C5.582,15.556 5.531,15.638 5.496,15.728 C5.458,15.823 5.439,15.925 5.44,16.027 L5.44,16.035 C5.439,16.141 5.458,16.246 5.496,16.345 C5.531,16.437 5.584,16.52 5.653,16.59 C5.721,16.658 5.802,16.713 5.891,16.75 C5.987,16.789 6.09,16.809 6.194,16.808 C6.351,16.814 6.505,16.774 6.639,16.692 L6.639,16.353 L6.091,16.353 L6.091,15.788 L7.37,15.788 L7.37,17.043 C7.212,17.171 7.035,17.275 6.846,17.35 C6.629,17.435 6.397,17.477 6.163,17.473 C5.957,17.475 5.753,17.439 5.561,17.366 C5.384,17.298 5.221,17.196 5.083,17.066 C4.947,16.938 4.839,16.783 4.765,16.611 C4.687,16.428 4.648,16.23 4.65,16.031 L4.65,16.023 C4.648,15.827 4.687,15.633 4.763,15.453 C4.836,15.281 4.942,15.125 5.075,14.993 C5.211,14.859 5.372,14.754 5.549,14.684 C5.739,14.609 5.942,14.571 6.147,14.573 C6.162,14.573 6.177,14.573 6.192,14.573 L6.193,14.572 Z M18.156,14.58 C18.364,14.579 18.57,14.611 18.768,14.674 C18.952,14.735 19.124,14.829 19.275,14.951 L18.889,15.497 C18.769,15.411 18.638,15.342 18.499,15.292 C18.375,15.247 18.243,15.223 18.111,15.222 C18.038,15.217 17.965,15.235 17.903,15.274 C17.86,15.302 17.834,15.35 17.833,15.401 L17.833,15.409 C17.832,15.439 17.84,15.468 17.855,15.493 C17.874,15.521 17.9,15.544 17.931,15.559 C17.978,15.584 18.027,15.604 18.078,15.619 C18.14,15.639 18.218,15.659 18.314,15.68 C18.46,15.711 18.604,15.752 18.744,15.802 C18.861,15.843 18.971,15.9 19.072,15.972 C19.159,16.035 19.23,16.117 19.279,16.212 C19.329,16.317 19.353,16.433 19.35,16.549 L19.35,16.557 C19.352,16.689 19.325,16.82 19.269,16.939 C19.215,17.05 19.137,17.147 19.04,17.224 C18.935,17.306 18.815,17.367 18.687,17.404 C18.537,17.446 18.382,17.467 18.227,17.465 C17.986,17.466 17.746,17.427 17.517,17.349 C17.298,17.275 17.096,17.157 16.924,17.003 L17.354,16.489 C17.631,16.712 17.932,16.824 18.254,16.824 C18.336,16.829 18.417,16.812 18.49,16.774 C18.542,16.746 18.574,16.691 18.572,16.632 L18.572,16.624 C18.572,16.597 18.565,16.57 18.552,16.547 C18.533,16.519 18.508,16.497 18.479,16.481 C18.434,16.455 18.386,16.435 18.336,16.419 C18.259,16.395 18.182,16.374 18.103,16.357 C17.964,16.325 17.826,16.288 17.69,16.244 C17.572,16.207 17.461,16.153 17.359,16.084 C17.267,16.021 17.191,15.938 17.137,15.841 C17.079,15.73 17.051,15.606 17.055,15.481 L17.055,15.473 C17.054,15.349 17.079,15.227 17.129,15.114 C17.178,15.005 17.251,14.908 17.343,14.831 C17.443,14.748 17.559,14.685 17.683,14.646 C17.828,14.6 17.979,14.578 18.131,14.58 C18.139,14.58 18.148,14.58 18.156,14.58 L18.156,14.58 Z M8.798,14.605 L9.54,14.605 L10.723,17.415 L9.898,17.415 L9.695,16.916 L8.623,16.916 L8.425,17.414 L7.615,17.414 L8.798,14.605 Z M10.995,14.625 L11.809,14.625 L12.472,15.705 L13.135,14.625 L13.949,14.625 L13.949,17.415 L13.183,17.415 L13.183,15.813 L12.472,16.904 L12.456,16.904 L11.749,15.821 L11.749,17.414 L10.995,17.414 L10.995,14.625 Z M14.464,14.625 L16.699,14.625 L16.699,15.283 L15.226,15.283 L15.226,15.705 L16.56,15.705 L16.56,16.315 L15.226,16.315 L15.226,16.757 L16.719,16.757 L16.719,17.415 L14.464,17.415 L14.464,14.625 Z M9.164,15.522 L8.849,16.315 L9.473,16.315 L9.164,15.522 Z M8.019,20.712 L16.033,20.712 L11.943,22.06 L8.019,20.712 Z";

    const string Gog = "M 7.15 15.24 H 4.36 a .4 .4 0 0 0 -.4 .4 v 2 c 0 .21 .18 .4 .4 .4 h 2.8 v 1.32 h -3.5 c -.56 0 -1.02 -.46 -1.02 -1.03 v -3.39 c 0 -.56 .46 -1.02 1.03 -1.02 h 3.48 v 1.32 z M 8.16 11.54 c 0 .58 -.47 1.05 -1.05 1.05 H 2.63 v -1.35 h 3.78 a .4 .4 0 0 0 .4 -.4 V 6.39 a .4 .4 0 0 0 -.4 -.4 H 4.39 a .4 .4 0 0 0 -.41 .4 v 2.02 c 0 .23 .18 .4 .4 .4 H 6 v 1.35 H 3.68 c -.58 0 -1.05 -.46 -1.05 -1.04 V 5.68 c 0 -.57 .47 -1.04 1.05 -1.04 H 7.1 c .58 0 1.05 .47 1.05 1.04 v 5.86 z M 21.36 19.36 h -1.32 v -4.12 h -.93 a .4 .4 0 0 0 -.4 .4 v 3.72 h -1.33 v -4.12 h -.93 a .4 .4 0 0 0 -.4 .4 v 3.72 h -1.33 v -4.42 c 0 -.56 .46 -1.02 1.03 -1.02 h 5.61 v 5.44 z M 21.37 11.54 c 0 .58 -.47 1.05 -1.05 1.05 h -4.48 v -1.35 h 3.78 a .4 .4 0 0 0 .4 -.4 V 6.39 a .4 .4 0 0 0 -.4 -.4 h -2.03 a .4 .4 0 0 0 -.4 .4 v 2.02 c 0 .23 .18 .4 .4 .4 h 1.62 v 1.35 H 16.9 c -.58 0 -1.05 -.46 -1.05 -1.04 V 5.68 c 0 -.57 .47 -1.04 1.05 -1.04 h 3.43 c .58 0 1.05 .47 1.05 1.04 v 5.86 z M 13.72 4.64 h -3.44 c -.58 0 -1.04 .47 -1.04 1.04 v 3.44 c 0 .58 .46 1.04 1.04 1.04 h 3.44 c .57 0 1.04 -.46 1.04 -1.04 V 5.68 c 0 -.57 -.47 -1.04 -1.04 -1.04 m -.3 1.75 v 2.02 a .4 .4 0 0 1 -.4 .4 h -2.03 a .4 .4 0 0 1 -.4 -.4 V 6.4 c 0 -.22 .17 -.4 .4 -.4 H 13 c .23 0 .4 .18 .4 .4 z M 12.63 13.92 H 9.24 c -.57 0 -1.03 .46 -1.03 1.02 v 3.39 c 0 .57 .46 1.03 1.03 1.03 h 3.39 c .57 0 1.03 -.46 1.03 -1.03 v -3.39 c 0 -.56 -.46 -1.02 -1.03 -1.02 m -.3 1.72 v 2 a .4 .4 0 0 1 -.4 .4 v -.01 H 9.94 a .4 .4 0 0 1 -.4 -.4 v -1.99 c 0 -.22 .18 -.4 .4 -.4 h 2 c .22 0 .4 .18 .4 .4 z M 23.49 1.1 a 1.74 1.74 0 0 0 -1.24 -.52 H 1.75 A 1.74 1.74 0 0 0 0 2.33 v 19.34 a 1.74 1.74 0 0 0 1.75 1.75 h 20.5 A 1.74 1.74 0 0 0 24 21.67 V 2.33 c 0 -.48 -.2 -.92 -.51 -1.24 m 0 20.58 a 1.23 1.23 0 0 1 -1.24 1.24 H 1.75 A 1.23 1.23 0 0 1 .5 21.67 V 2.33 a 1.23 1.23 0 0 1 1.24 -1.24 h 20.5 a 1.24 1.24 0 0 1 1.24 1.24 v 19.34 z";

    // Xbox: the official sphere (back in Simple Icons since 2025; Hybrid Launcher drew a ring with an X before).
    const string Xbox = "M 4.102 21.033 C 6.211 22.881 8.977 24 12 24 c 3.026 0 5.789 -1.119 7.902 -2.967 1.877 -1.912 -4.316 -8.709 -7.902 -11.417 -3.582 2.708 -9.779 9.505 -7.898 11.417 z m 11.16 -14.406 c 2.5 2.961 7.484 10.313 6.076 12.912 C 23.002 17.48 24 14.861 24 12.004 c 0 -3.34 -1.365 -6.362 -3.57 -8.536 0 0 -.027 -.022 -.082 -.042 -.063 -.022 -.152 -.045 -.281 -.045 -.592 0 -1.985 .434 -4.805 3.246 z M 3.654 3.426 c -.057 .02 -.082 .041 -.086 .042 C 1.365 5.642 0 8.664 0 12.004 c 0 2.854 .998 5.473 2.661 7.533 -1.401 -2.605 3.579 -9.951 6.08 -12.91 -2.82 -2.813 -4.216 -3.245 -4.806 -3.245 -.131 0 -.223 .021 -.281 .046 v -.002 z M 12 3.551 S 9.055 1.828 6.755 1.746 c -.903 -.033 -1.454 .295 -1.521 .339 C 7.379 .646 9.659 0 11.984 0 H 12 c 2.334 0 4.605 .646 6.766 2.085 -.068 -.046 -.615 -.372 -1.52 -.339 C 14.946 1.828 12 3.545 12 3.545 v .006 z";

    // Ubisoft Connect, EA app and Rockstar Games Launcher: the publishers' marks (Simple Icons 16.0, CC0).
    const string Ubisoft = "M23.561 11.988C23.301-.304 6.954-4.89.656 6.634c.282.206.661.477.943.672a11.747 11.747 0 00-.976 3.067 11.885 11.885 0 00-.184 2.071C.439 18.818 5.621 24 12.005 24c6.385 0 11.556-5.17 11.556-11.556v-.455zm-20.27 2.06c-.152 1.246-.054 1.636-.054 1.788l-.282.098c-.108-.206-.37-.932-.488-1.908C2.163 10.308 4.7 6.96 8.57 6.33c3.544-.52 6.937 1.68 7.728 4.758l-.282.098c-.087-.087-.228-.336-.77-.878-4.281-4.281-11.002-2.32-11.956 3.74zm11.002 2.081a3.145 3.145 0 01-2.59 1.355 3.15 3.15 0 01-3.155-3.155 3.159 3.159 0 012.927-3.144c1.018-.043 1.972.51 2.416 1.398a2.580 2.580 0 01-.455 2.950c.293.205.575.4.856.595zm6.58.12c-1.669 3.782-5.106 5.766-8.77 5.712-7.034-.347-9.083-8.466-4.38-11.393l.207.206c-.076.108-.358.325-.791 1.182-.51 1.041-.672 2.081-.607 2.732.369 5.67 8.314 6.83 11.045 1.214C21.057 8.217 11.822.401 3.626 6.374l-.184-.184C5.599 2.808 9.816 1.3 13.837 2.309c6.147 1.55 9.453 7.956 7.035 13.94z";
    const string Ea = "M16.635 6.162l-5.928 9.377H4.24l1.508-2.3h4.024l1.474-2.335H2.264L.79 13.239h2.156L0 17.84h12.072l4.563-7.259 1.652 2.66h-1.401l-1.473 2.299h4.347l1.473 2.3H24zm-11.461.107L3.7 8.604l9.52-.035 1.474-2.3z";
    const string Rockstar = "M5.971 6.816h3.241c1.469 0 2.741-.448 2.741-2.084 0-1.3-1.117-1.576-2.19-1.576H6.748l-.777 3.66Zm12.834 8.753h5.168l-4.664 3.228.755 5.087-4.041-3.07L10.599 24l2.536-5.392s-2.95-3.075-2.947-3.075c-.198-.262-.265-.936-.265-1.226 0-.367.024-.739.049-1.134.028-.451.058-.933.058-1.476 0-1.338-.59-2.038-2.036-2.038H5.283l-1.18 5.525H.026L3.269 0h7.672c2.852 0 5.027.702 5.027 3.936 0 2.276-1.12 3.894-3.592 4.233v.045c1.162.276 1.598 1.062 1.598 2.527 0 .585-.018 1.098-.034 1.581-.015.428-.03.834-.03 1.243 0 .525.137 1.382.48 1.968h.567l3.028-5.060.82 5.096Zm-1.233-2.948-2.187 3.654h-3.457l2.103 2.189-1.73 3.672 3.777-2.218 2.976 2.263-.553-3.731 3.093-2.139h-3.430l-.592-3.690Z";

    // PlayStation: the PS mark (Simple Icons), for the Controllers card's PlayStation rows.
    internal const string PlayStation = "M8.984 2.596v17.547l3.915 1.261V6.688c0-.69.304-1.151.794-.991.636.18.76.814.76 1.505v5.875c2.441 1.193 4.362-.002 4.362-3.152 0-3.237-1.126-4.675-4.438-5.827-1.307-.448-3.728-1.186-5.39-1.502zm4.656 16.241l6.296-2.275c.715-.258.826-.625.246-.818-.586-.192-1.637-.139-2.357.123l-4.205 1.5V14.98l.24-.085s1.201-.42 2.913-.615c1.696-.18 3.785.03 5.437.661 1.848.601 2.04 1.472 1.576 2.072-.465.6-1.622 1.036-1.622 1.036l-8.544 3.107V18.86zM1.807 18.6c-1.9-.545-2.214-1.668-1.352-2.32.801-.586 2.16-1.052 2.16-1.052l5.615-2.013v2.313L4.205 17c-.705.271-.825.632-.239.826.586.195 1.637.15 2.343-.12L8.247 17v2.074c-.12.03-.256.044-.39.073-1.939.331-3.996.196-6.038-.479z";

    /// <summary>The launcher's mark as SVG path data (24 x 24), for the web pages; null for games added by hand.</summary>
    public static string? PathData(GameStore store) => store switch
    {
        GameStore.Steam => Steam,
        GameStore.Epic => Epic,
        GameStore.Gog => Gog,
        GameStore.Xbox => Xbox,
        GameStore.Ubisoft => Ubisoft,
        GameStore.Ea => Ea,
        GameStore.Rockstar => Rockstar,
        _ => null,
    };

    public static string Label(GameStore store) => store switch
    {
        GameStore.Steam => "Steam",
        GameStore.Epic => "Epic Games",
        GameStore.Gog => "GOG",
        GameStore.Xbox => "Xbox / Game Pass",
        GameStore.Ubisoft => "Ubisoft Connect",
        GameStore.Ea => "EA app",
        GameStore.Rockstar => "Rockstar Games",
        _ => L.T("Added by you"),
    };

    /// <summary>
    /// The list / grid group a game belongs to: its store, or for games found in a games folder that folder (named after it,
    /// one group per folder), after the stores; single exes added by hand come last.
    /// </summary>
    public static (int Order, string Key, string Label, string? Folder) GroupOf(Game game)
    {
        if (game.Store == GameStore.Custom && game.LibraryRoot is { } root)
        {
            var trimmed = Path.TrimEndingDirectorySeparator(root);
            var name = Path.GetFileName(trimmed);
            return ((int)GameStore.Custom, "lib:" + trimmed.ToLowerInvariant(), name.Length > 0 ? name : trimmed, root);
        }
        return ((int)game.Store + (game.Store == GameStore.Custom ? 1 : 0), "store:" + game.Store, Label(game.Store), null);
    }

}

/// <summary>
/// Short tags for the upscalers and frame generation a game supports, in the maker's colour: Nvidia green (DLSS),
/// AMD red (FSR), Intel blue (XeSS). Frame generation tags blend that colour into a second shade, so they stand apart.
/// </summary>
public static class TechTags
{
    // Darker than the brand colours so white text stays readable on them.
    static readonly Color Nvidia = Color.FromArgb(0xFF, 0x4A, 0x8C, 0x00), NvidiaFg = Color.FromArgb(0xFF, 0x00, 0x86, 0x74);
    static readonly Color Amd = Color.FromArgb(0xFF, 0xC4, 0x12, 0x2E), AmdFg = Color.FromArgb(0xFF, 0xD8, 0x5A, 0x14);
    static readonly Color Intel = Color.FromArgb(0xFF, 0x00, 0x66, 0xB8), IntelFg = Color.FromArgb(0xFF, 0x5E, 0x3C, 0xD0);
    static readonly Color Epic = Color.FromArgb(0xFF, 0x4A, 0x50, 0x5C), Sony = Color.FromArgb(0xFF, 0x1F, 0x3F, 0x9A);
    static readonly Color Neutral = Color.FromArgb(0xFF, 0x3A, 0x36, 0x48);

    /// <summary>The maker's colour for a tag ("DLSS 4", "FSR FG"...), and the second shade frame generation blends into.</summary>
    public static (Color Main, Color Blend) VendorColors(string text)
    {
        var t = text.Trim().ToUpperInvariant();
        if (t.Contains("DLSS") || t.Contains("NVIDIA")) return (Nvidia, NvidiaFg);
        if (t.Contains("FSR") || t.Contains("AMD") || t.Contains("FIDELITYFX")) return (Amd, AmdFg);
        if (t.Contains("XESS") || t.Contains("XEFG") || t.Contains("INTEL")) return (Intel, IntelFg);
        if (t.Contains("TSR")) return (Epic, Epic);
        if (t.Contains("PSSR")) return (Sony, Sony);
        return (Neutral, Neutral);
    }

    /// <summary>True for frame generation tags ("DLSS FG", "DLSS MFG", "FSR FG", "XeSS FG").</summary>
    public static bool IsFrameGen(string text) => text.Contains(" FG", StringComparison.OrdinalIgnoreCase) || text.Contains("MFG", StringComparison.OrdinalIgnoreCase);

}

/// <summary>
/// Text on a coloured surface: white on deep colours, near-black on bright light ones (yellow, cyan, lime, amber, lavender),
/// where white would fade into the fill. Decided by the colour's relative luminance (WCAG), not by its hue.
/// </summary>
public static class Contrast
{
    static readonly Color Dark = Color.FromArgb(0xFF, 0x12, 0x12, 0x16);

    static double Linear(byte v)
    {
        double c = v / 255.0;
        return c <= 0.04045 ? c / 12.92 : Math.Pow((c + 0.055) / 1.055, 2.4);
    }

    /// <summary>Relative luminance, 0 (black) to 1 (white).</summary>
    public static double Luminance(Color c) => 0.2126 * Linear(c.R) + 0.7152 * Linear(c.G) + 0.0722 * Linear(c.B);

    /// <summary>White text would read below ~4:1 on it (about where it starts to look washed out).</summary>
    public static bool IsLight(Color c) => Luminance(c) > 0.24;

    /// <summary>The text colour that reads on <paramref name="background"/>.</summary>
    public static Color On(Color background) => IsLight(background) ? Dark : Colors.White;
}

/// <summary>
/// A colour palette layered on the light / dark theme: accent colours plus a faint tint behind the window.
/// A palette with a <see cref="Backdrop"/> is a full scene: always dark, an opaque gradient instead of Mica.
/// A palette with <see cref="Text"/> tints the text too (dark theme), and <see cref="Harmonize"/> folds the app's fixed colours
/// (card badges, status tones, coloured tags) into its own softer family, so nothing bright breaks the mood.
/// </summary>
public sealed record Palette(string Key, string Name, string Description, Color? Accent, Color? Tint, (Color Top, Color Bottom)? Backdrop = null,
    Color? Text = null, bool Harmonize = false)
{
    public bool ForcesDark => Backdrop is not null;
}

public static class Palettes
{
    /// <summary>
    /// The looks since 2.1. Windows (the default since 2.1-rc.11) takes the accent colour set in Windows and keeps a trace of
    /// Mica, so the wallpaper's tone shows faintly through a dark window; its colours are read from Windows when applied (see
    /// <see cref="Get"/>), the entry here is only its name. The others paint their own opaque background: Total Dark is pure
    /// black (OLED), Dark a soft near-black, Gray a graphite grey, Hybrid the brand's night crimson.
    /// </summary>
    public static readonly Palette[] All =
    [
        new("Windows", "Windows", "Your Windows accent colour on a dark window, your wallpaper's tone faintly behind it", null, null),
        new("TotalDark", "Total Dark", "Pure black background, white accent. Best on OLED screens", C(0xEC, 0xEC, 0xF0), C(0x2A, 0x2A, 0x30), (C(0x00, 0x00, 0x00), C(0x00, 0x00, 0x00))),
        new("Dark", "Dark", "Soft near-black background, silver accent", C(0xC9, 0xCE, 0xD6), C(0x5A, 0x60, 0x6A), (C(0x14, 0x14, 0x18), C(0x07, 0x07, 0x09))),
        new("Gray", "Gray", "Graphite grey background, steel blue accent", C(0x8F, 0xB4, 0xE6), C(0x6A, 0x7C, 0x96), (C(0x2B, 0x2D, 0x32), C(0x1B, 0x1C, 0x20))),
        new("Hybrid", "Hybrid", "Dark background, the logo's red accent", C(0xDE, 0x31, 0x52), C(0xA6, 0x1E, 0x39), (C(0x23, 0x18, 0x1C), C(0x17, 0x11, 0x14))),
        new("Custom", "My colours", "Your own accent, glow, background and text colours (Settings, Look)", C(0x9A, 0x5C, 0xFF), C(0x8A, 0x4D, 0xFF)),
    ];

    /// <summary>
    /// "My colours" (back in 2.3, removed in 2.1): the accent, the glow behind the window, an own background and an own text
    /// colour picked in Settings. Kept readable whatever is picked: the background stays dark (lightness at most 0.20), the text
    /// light (at least 0.72), so no pick can make the app unreadable.
    /// </summary>
    public static Palette Custom()
    {
        var s = AppState.Settings;
        var accent = ParseHex(s.CustomAccent) ?? C(0x9A, 0x5C, 0xFF);
        var tint = ParseHex(s.CustomTint) ?? accent;
        (Color, Color)? backdrop = null;
        if (s.CustomBackdrop && ParseHex(s.CustomBackground) is { } bg)
        {
            bg = KeepDark(bg);
            backdrop = (bg, Mix(bg, Colors.Black, 0.6));
        }
        Color? text = s.CustomTextOn && ParseHex(s.CustomText) is { } t ? KeepLight(t) : null;
        return All.First(p => p.Key == "Custom") with { Accent = accent, Tint = tint, Backdrop = backdrop, Text = text };
    }

    /// <summary>A background colour as "My colours" uses it: never lighter than 0.20 lightness.</summary>
    public static Color KeepDark(Color c)
    {
        RgbToHsl(c, out var h, out var sat, out var l);
        return l <= 0.20 ? c : HslToRgb(h, sat, 0.20, 255);
    }

    /// <summary>A text colour as "My colours" uses it: readable lightness (>= 0.76) with tamed extreme saturation.</summary>
    public static Color KeepLight(Color c)
    {
        RgbToHsl(c, out var h, out var sat, out var l);
        return HslToRgb(h, Math.Min(sat, 0.72), Math.Max(l, 0.76), 255);
    }

    /// <summary>The look of a new install.</summary>
    public const string DefaultKey = "Hybrid";

    public static Palette Get(string? key)
    {
        // 2.1: every earlier theme was dropped. The dark plain ones carry on as Dark.
        if (key is "Graphite" or "Cozy") key = "Dark";
        var p = All.FirstOrDefault(p => p.Key == key) ?? All.First(p => p.Key == DefaultKey);
        return p.Key switch { "Windows" => WindowsLook(), "Custom" => Custom(), _ => p };
    }

    static Palette? _windows;

    /// <summary>Forgets the Windows colours read last (Windows' accent changed): the next <see cref="Get"/> reads them again.</summary>
    public static void ForgetWindowsColours() => _windows = null;

    /// <summary>
    /// The Windows theme: the accent set in Windows (Personalisation, Colours), calibrated for a dark window. Windows lets any
    /// colour be the accent, from near-black navy to pale yellow, so the accent is brought into a band that reads on dark
    /// surfaces (lightness 0.50-0.68, the loudest saturation tamed); the glow behind the window is a deeper shade of it. Read
    /// once and kept until Windows says the colours changed.
    /// </summary>
    static Palette WindowsLook()
    {
        if (_windows is { } known) return known;
        var accent = C(0x4C, 0xC2, 0xFF);
        try
        {
            var ui = new Windows.UI.ViewManagement.UISettings();
            // Light1 is what Windows itself uses for the accent on dark surfaces; the base accent is the fallback.
            var light = ui.GetColorValue(Windows.UI.ViewManagement.UIColorType.AccentLight1);
            accent = light.A > 0 ? light : ui.GetColorValue(Windows.UI.ViewManagement.UIColorType.Accent);
        }
        catch { }
        RgbToHsl(accent, out var h, out var sat, out var l);
        // A grey accent stays grey (silver), a coloured one keeps its hue.
        if (sat > 0.85) sat = 0.85;
        l = Math.Clamp(l, 0.50, 0.68);
        var readable = HslToRgb(h, sat, l, 255);
        var glow = HslToRgb(h, Math.Min(sat, 0.75), 0.36, 255);
        _windows = All[0] with { Accent = readable, Tint = glow };
        return _windows;
    }

    /// <summary>The key a saved theme maps to now (an old one becomes one of the four).</summary>
    public static string Normalize(string? key) => Get(key).Key;

    public static Color? ParseHex(string? hex)
    {
        hex = hex?.Trim().TrimStart('#');
        if (hex is not { Length: 6 } || !uint.TryParse(hex, System.Globalization.NumberStyles.HexNumber, null, out var v)) return null;
        return Color.FromArgb(255, (byte)(v >> 16), (byte)(v >> 8), (byte)v);
    }

    public static string ToHex(Color c) => $"#{c.R:X2}{c.G:X2}{c.B:X2}";

    static Color C(byte r, byte g, byte b) => Color.FromArgb(255, r, g, b);

    /// <summary>The palette applied last (null before the first one).</summary>
    public static Palette? Current { get; private set; }

    /// <summary>
    /// A fixed colour of the app (a card badge, a status tone, a coloured tag) as the current palette wants it: unchanged,
    /// or for a palette that harmonises, toned down (less saturated, lightness pulled to the middle) and warmed toward its text
    /// colour, so a teal heading or a blue tag sits in the same family as everything else.
    /// </summary>
    public static Color Adapt(Color c)
    {
        // Every palette: the tints are pulled toward one band of lightness and their loudest saturation is tamed, so a gold, a
        // blue and a green icon side by side read as one family (greys stay grey: saturation only ever comes down). A palette
        // that harmonises (Cozy) pulls harder and warms them toward its text colour.
        bool cozy = Current is { Harmonize: true };
        RgbToHsl(c, out var h, out var sat, out var l);
        double maxSat = cozy ? 0.40 : 0.70, band = cozy ? 0.64 : 0.62, pull = cozy ? 0.7 : 0.45;
        if (sat > maxSat) sat -= (sat - maxSat) * (cozy ? 0.85 : 0.6);
        l += (band - l) * pull;
        var soft = HslToRgb(h, sat, l, c.A);
        if (!cozy) return soft;
        var warm = Current!.Text ?? Current.Accent ?? soft;
        var mixed = Mix(soft, warm, 0.15);
        return Color.FromArgb(c.A, mixed.R, mixed.G, mixed.B);
    }

    /// <summary>The fixed tints XAML reads by name (Styles.xaml: Tint&lt;Name&gt;Brush and its faint Wash), refreshed per palette.</summary>
    static readonly (string Name, Color Color)[] XamlTints =
    [
        ("Gold", C(0xF2, 0xB8, 0x2E)), ("Amber", C(0xFF, 0xC8, 0x57)), ("Orange", C(0xF0, 0x7F, 0x2A)), ("Violet", C(0xB9, 0xA3, 0xFF)),
        ("Slate", C(0x8B, 0x94, 0xA8)), ("Blue", C(0x5F, 0xA8, 0xFF)), ("Cyan", C(0x4F, 0xC3, 0xF7)), ("Pink", C(0xE0, 0x5C, 0xB8)), ("Green", C(0x3F, 0xC2, 0x6A)),
    ];

    static void RgbToHsl(Color c, out double h, out double s, out double l)
    {
        double r = c.R / 255.0, g = c.G / 255.0, b = c.B / 255.0;
        double max = Math.Max(r, Math.Max(g, b)), min = Math.Min(r, Math.Min(g, b));
        l = (max + min) / 2;
        if (max == min) { h = s = 0; return; }
        double d = max - min;
        s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
        h = max == r ? (g - b) / d + (g < b ? 6 : 0) : max == g ? (b - r) / d + 2 : (r - g) / d + 4;
        h /= 6;
    }

    static Color HslToRgb(double h, double s, double l, byte a)
    {
        if (s == 0) { byte v = (byte)Math.Round(l * 255); return Color.FromArgb(a, v, v, v); }
        double q = l < 0.5 ? l * (1 + s) : l + s - l * s, p = 2 * l - q;
        static double Hue(double p, double q, double t)
        {
            if (t < 0) t += 1;
            if (t > 1) t -= 1;
            return t < 1 / 6.0 ? p + (q - p) * 6 * t : t < 0.5 ? q : t < 2 / 3.0 ? p + (q - p) * (2 / 3.0 - t) * 6 : p;
        }
        return Color.FromArgb(a, (byte)Math.Round(Hue(p, q, h + 1 / 3.0) * 255), (byte)Math.Round(Hue(p, q, h) * 255), (byte)Math.Round(Hue(p, q, h - 1 / 3.0) * 255));
    }

    /// <summary>
    /// The theme's colours for this palette, as WinUI's dark theme names them (3.0: the app has no XAML resources any more; the
    /// web pages read these through <see cref="ThemeRes"/> and <see cref="Web.WebTheme"/>). WinUI's own dark values, then the
    /// palette's accent, its trace on cards and rows (Material colours), the light from above (Shading) and its text colour.
    /// </summary>
    public static void Apply(Palette palette)
    {
        Current = palette;
        var t = new Dictionary<string, Color?>(StringComparer.Ordinal)
        {
            ["TextFillColorPrimaryBrush"] = A(0xFF, Colors.White),
            ["TextFillColorSecondaryBrush"] = A(0xD9, Colors.White),
            ["TextFillColorTertiaryBrush"] = A(0xAD, Colors.White),
            ["CardBackgroundFillColorDefaultBrush"] = A(0x0E, Colors.White),
            ["CardStrokeColorDefaultBrush"] = A(0x00, Colors.White),
            ["ControlFillColorDefaultBrush"] = A(0x0F, Colors.White),
            ["ControlFillColorSecondaryBrush"] = A(0x15, Colors.White),
            ["ControlStrokeColorDefaultBrush"] = A(0x00, Colors.White),
            ["SubtleFillColorSecondaryBrush"] = A(0x0F, Colors.White),
            ["SubtleFillColorTertiaryBrush"] = A(0x0A, Colors.White),
            ["LayerOnAcrylicFillColorDefaultBrush"] = A(0x13, Colors.White),
            ["DividerStrokeColorDefaultBrush"] = A(0x15, Colors.White),
            ["SystemFillColorSuccessBrush"] = C(0x6C, 0xCB, 0x5F),
            ["SolidBackgroundFillColorBaseBrush"] = C(0x20, 0x20, 0x20),
            // Acrylic in the app: its tint at the opacity the web pages show it with.
            ["AcrylicInAppFillColorDefaultBrush"] = Color.FromArgb(0x99, 0x2C, 0x2C, 0x2C),
        };
        foreach (var (name, color) in XamlTints)
        {
            var a = Adapt(color);
            t[$"Tint{name}Brush"] = a;
            t[$"Tint{name}WashBrush"] = Color.FromArgb(0x26, a.R, a.G, a.B);
        }
        var tone = palette.Accent ?? palette.Tint;
        // Material colours: cards and their outlines take a trace of the theme's colour, so every surface belongs to the theme.
        bool material = AppState.Settings.Material;
        bool shading = AppState.Settings.Shading;
        if (material && tone is { } cardTone)
        {
            var wash = Mix(Colors.White, cardTone, 0.28);
            // Subtle glass tint over the backdrop so cards blend naturally into the ambient Mica/backdrop instead of turning opaque pastel.
            t["CardBackgroundFillColorDefaultBrush"] = shading ? A(0x13, wash) : A(0x10, wash);
            t["LayerOnAcrylicFillColorDefaultBrush"] = shading ? A(0x18, wash) : A(0x14, wash);
            t["CardStrokeColorDefaultBrush"] = A(0x12, Colors.White);
        }
        else if (shading)
        {
            t["CardBackgroundFillColorDefaultBrush"] = A(0x0E, Colors.White);
            t["LayerOnAcrylicFillColorDefaultBrush"] = A(0x13, Colors.White);
        }
        // WinUI's own accent when the palette has none.
        var accent = palette.Accent ?? C(0x4C, 0xC2, 0xFF);
        RgbToHsl(accent, out var ah, out var asat, out var al);
        // Preserve the true hue (do not wash crimson red into pink with raw white mixing) while keeping button red slightly calmer (~5-10% less saturated).
        var c1 = HslToRgb(ah, Math.Min(asat, 0.74), Math.Clamp(al, 0.44, 0.62), 255);
        var c3 = HslToRgb(ah, Math.Min(asat, 0.78), Math.Clamp(al + 0.14, 0.62, 0.74), 255);
        t["SystemAccentColor"] = accent;
        t["AccentFillColorDefaultBrush"] = c1;
        t["AccentTextFillColorPrimaryBrush"] = c3;
        t["TextOnAccentFillColorPrimaryBrush"] = Contrast.On(c1);
        // A palette with its own text colour: every level of text takes it, at WinUI's own opacities.
        if (palette.Text is { } text)
        {
            t["TextFillColorPrimaryBrush"] = text;
            t["TextFillColorSecondaryBrush"] = A(0xD9, text);
            t["TextFillColorTertiaryBrush"] = A(0xAD, text);
        }
        ThemeRes.Set(t);
    }

    /// <summary>The accent the Play button and the accent fills take (the palette's, as WinUI's SystemAccentColor).</summary>
    public static Color AccentColor() => ThemeRes.Current.Color("SystemAccentColor") ?? C(0x9A, 0x5C, 0xFF);

    static Color A(int alpha, Color c) => Color.FromArgb((byte)alpha, c.R, c.G, c.B);

    static Color Mix(Color a, Color b, double t) => Color.FromArgb(255,
        (byte)(a.R + (b.R - a.R) * t), (byte)(a.G + (b.G - a.G) * t), (byte)(a.B + (b.B - a.B) * t));
}

/// <summary>Icons the icon font does not have, drawn as paths so they look the same everywhere.</summary>
public static class Icons
{
    /// <summary>Whether icons are drawn in that place (Settings → Appearance → Icons; see <see cref="IconSpots"/>).</summary>
    public static bool Show(string spot) => IconSpots.Shown(AppState.Settings, spot);

    /// <summary>
    /// Hybrid Launcher's trophy on a 16 x 16 grid, in the PlayStation trophy's spirit: a solid cup with a flat rim and a rounded bowl, two
    /// loop handles, a short stem flaring into a foot, and a wide plinth under it. One filled silhouette (no cut-outs), so it
    /// reads at 12 px. The one achievements icon: play bar, Achievements tab, game overview, pop-ups and library covers alike.
    /// </summary>
    public const string TrophyPath =
        // Non-zero fill: the handles touch the cup without punching holes where they meet.
        "F1 " +
        // The cup: rim, bowl narrowing to the stem, the stem flaring into its foot.
        "M3.3,1.4 H12.7 V4.2 C12.7,7.4 10.8,9.4 8.85,9.8 V11.3 C8.85,11.7 9.4,12 10.4,12.2 L10.9,12.9 H5.1 L5.6,12.2 C6.6,12 7.15,11.7 7.15,11.3 V9.8 C5.2,9.4 3.3,7.4 3.3,4.2 Z " +
        // The plinth.
        "M3.6,13.4 H12.4 C12.75,13.4 13,13.65 13,14 V15 H3 V14 C3,13.65 3.25,13.4 3.6,13.4 Z " +
        // The handles: open loops from the rim down to the bowl's side.
        "M3.4,2.4 H1.9 C1.6,2.4 1.4,2.6 1.4,2.9 V4.3 C1.4,6.1 2.6,7.5 4.4,7.8 L4.05,6.6 C3.15,6.3 2.6,5.4 2.6,4.4 V3.6 H3.4 Z " +
        "M12.6,2.4 H14.1 C14.4,2.4 14.6,2.6 14.6,2.9 V4.3 C14.6,6.1 13.4,7.5 11.6,7.8 L11.95,6.6 C12.85,6.3 13.4,5.4 13.4,4.4 V3.6 H12.6 Z";

    /// <summary>Put in a tab's or a heading's glyph to draw the trophy there instead of a font glyph (see <see cref="Make"/>).</summary>
    public const string TrophyGlyph = "trophy";

    /// <summary>The gold of the trophies (the pop-ups' and the Achievements tab's).</summary>
    public static readonly Color Gold = Color.FromArgb(0xFF, 0xFF, 0xD3, 0x4D);
}
