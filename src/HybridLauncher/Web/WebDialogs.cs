using System.Text.Json.Nodes;
using HybridLauncher.Core;

namespace HybridLauncher.Web;

/// <summary>
/// One modal window drawn by the web pages (Modal.tsx): a title, text, a list of points, a link, one text box and buttons, for
/// the dialogs that only show something or ask one thing. C# opens it with <see cref="WebDialogs.Open"/> and waits for the
/// button pressed; a button marked "keep" leaves it open (the update's progress) and the caller patches it.
/// </summary>
internal sealed class WebModal
{
    internal readonly int Id;
    TaskCompletionSource<JsonObject> _next = new(TaskCreationOptions.RunContinuationsAsynchronously);

    internal WebModal(int id) => Id = id;

    /// <summary>The next button pressed (or Esc: "close").</summary>
    public Task<JsonObject> NextAsync()
    {
        if (_next.Task.IsCompleted) _next = new(TaskCreationOptions.RunContinuationsAsynchronously);
        return _next.Task;
    }

    internal void Answer(JsonObject result) => _next.TrySetResult(result);

    /// <summary>Changes what the open window shows (a status line, a progress, buttons).</summary>
    public void Patch(JsonObject patch)
    {
        patch["id"] = Id;
        WebHost.Post("modal.patch", patch);
    }

    public void Close() => WebHost.Post("modal.close", new JsonObject { ["id"] = Id });
}

internal static class WebDialogs
{
    static int _next;
    static readonly Dictionary<int, WebModal> Open_ = [];

    /// <summary>The web pages are up and can show a window.</summary>
    public static bool Available => WebHost.Showing && WebHost.Ready;

    /// <summary>Waits (ten seconds at most) for the pages to be up, for a question asked while the app starts.</summary>
    public static async Task<bool> ReadyAsync()
    {
        for (int i = 0; i < 200 && !Available && !App.ShuttingDown; i++) await Task.Delay(50);
        return Available;
    }

    public static void Register()
    {
        WebBridge.On("modal.result", a =>
        {
            int id = (int)WebBridge.Num(a, "id");
            if (Open_.TryGetValue(id, out var modal))
            {
                if (!WebBridge.Bool(a, "keep")) Open_.Remove(id);
                modal.Answer(a);
            }
        });
    }

    public static WebModal Open(JsonObject spec)
    {
        var modal = new WebModal(++_next);
        Open_[modal.Id] = modal;
        spec["id"] = modal.Id;
        WebHost.Post("modal", spec);
        return modal;
    }

    public static JsonObject Button(string id, string label, string style = "", bool keep = false)
    {
        var b = new JsonObject { ["id"] = id, ["label"] = label, ["style"] = style };
        if (keep) b["keep"] = true;
        return b;
    }

    /// <summary>A question with two buttons; true when the primary one was pressed.</summary>
    public static async Task<bool> ConfirmAsync(string title, string text, string primary, bool danger = false)
    {
        var modal = Open(new JsonObject
        {
            ["title"] = title,
            ["body"] = new JsonArray((JsonNode)text),
            ["buttons"] = new JsonArray((JsonNode)Button("cancel", L.T("Cancel")), (JsonNode)Button("ok", primary, danger ? "danger" : "accent")),
            ["default"] = "cancel",
        });
        return WebBridge.Str(await modal.NextAsync(), "button") == "ok";
    }

    /// <summary>A name asked for (NameDialog's words): the new name, "" when it was emptied, null when cancelled.</summary>
    public static async Task<string?> AskNameAsync(string title, string original, string current)
    {
        var modal = Open(new JsonObject
        {
            ["title"] = title,
            ["input"] = new JsonObject { ["value"] = current, ["placeholder"] = original, ["max"] = 80, ["hint"] = original.Length > 0 ? L.F("Leave it empty to go back to {0}.", original) : "" },
            ["buttons"] = new JsonArray((JsonNode)Button("cancel", L.T("Cancel")), (JsonNode)Button("ok", L.T("Save"), "accent")),
            ["default"] = "ok",
        });
        var r = await modal.NextAsync();
        return WebBridge.Str(r, "button") == "ok" ? WebBridge.Str(r, "text").Trim() : null;
    }

    /// <summary>A form field for <see cref="FormAsync"/> (ModalField in types.ts).</summary>
    public static JsonObject Field(string id, string kind, string? label = null, JsonNode? value = null, IEnumerable<string>? options = null, string? placeholder = null, string? hint = null, string? row = null)
    {
        var o = new JsonObject { ["id"] = id, ["kind"] = kind };
        if (label is not null) o["label"] = label;
        if (value is not null) o["value"] = value;
        if (options is not null) o["options"] = new JsonArray(options.Select(x => (JsonNode)x).ToArray());
        if (placeholder is not null) o["placeholder"] = placeholder;
        if (hint is not null) o["hint"] = hint;
        if (row is not null) o["row"] = row;
        return o;
    }

    /// <summary>
    /// A window with several boxes (the XAML ContentDialogs): the values by field id when the primary button was pressed and
    /// <paramref name="check"/> found nothing wrong (its message shows in the window, which stays open), null when cancelled.
    /// </summary>
    public static async Task<JsonObject?> FormAsync(string title, IEnumerable<JsonObject> fields, string primary,
        Func<JsonObject, string?>? check = null, IEnumerable<string>? body = null, bool wide = false, bool danger = false)
    {
        var spec = new JsonObject
        {
            ["title"] = title,
            ["fields"] = new JsonArray(fields.Select(x => (JsonNode)x).ToArray()),
            ["buttons"] = new JsonArray((JsonNode)Button("cancel", L.T("Cancel")), (JsonNode)new JsonObject { ["id"] = "ok", ["label"] = primary, ["style"] = danger ? "danger" : "accent", ["keep"] = true }),
            ["default"] = "ok",
            ["wide"] = wide,
        };
        if (body is not null) spec["body"] = new JsonArray(body.Select(x => (JsonNode)x).ToArray());
        var modal = Open(spec);
        while (true)
        {
            var r = await modal.NextAsync();
            if (WebBridge.Str(r, "button") != "ok") { modal.Close(); return null; }
            var values = r["values"] as JsonObject ?? [];
            if (check?.Invoke(values) is { } problem)
            {
                modal.Patch(new JsonObject { ["error"] = problem });
                continue;
            }
            modal.Close();
            Open_.Remove(modal.Id);
            return values;
        }
    }

    /// <summary>A form value as text ("" when missing).</summary>
    public static string Val(JsonObject values, string id) => values[id] is JsonValue v && v.TryGetValue<string>(out var s) ? s : "";

    /// <summary>A form switch's value.</summary>
    public static bool On(JsonObject values, string id) => values[id] is JsonValue v && v.TryGetValue<bool>(out var b) && b;
}
