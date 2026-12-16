using System.Text.Json;
using System.Text.Json.Serialization;

namespace HybridLauncher.Web;

/// <summary>
/// The plain values the web pages' JSON carries (text, numbers, yes/no), source-generated: the trimmed build has no reflection
/// for System.Text.Json, and a JsonNode holding a string could not be written without this (2.4 pilot, first trimmed run).
/// Every message to the page is written with <see cref="Write"/>.
/// </summary>
[JsonSerializable(typeof(string))]
[JsonSerializable(typeof(int))]
[JsonSerializable(typeof(long))]
[JsonSerializable(typeof(double))]
[JsonSerializable(typeof(float))]
[JsonSerializable(typeof(bool))]
[JsonSerializable(typeof(System.Text.Json.Nodes.JsonNode))]
internal sealed partial class WebJson : JsonSerializerContext
{
    public static readonly JsonSerializerOptions Write = new() { TypeInfoResolver = Default };
}
