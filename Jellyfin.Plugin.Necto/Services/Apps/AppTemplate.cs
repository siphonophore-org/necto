using System;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// Fills in the fields in braces that a call's texts hold, such as <c>{name ?? record.name | lower}</c>. The app's page
/// reads the same fields with <c>necto_app_template.js</c>, and one list of examples tests both.
/// </summary>
public static partial class AppTemplate
{
    /// <summary>
    /// Fills in a text.
    /// </summary>
    /// <param name="template">The text with its fields.</param>
    /// <param name="scope">What the fields are read from.</param>
    /// <param name="escape">What is done to each value before it goes in, or nothing.</param>
    /// <returns>The text. A field that is not there leaves nothing.</returns>
    public static string Fill(string? template, JsonNode? scope, Func<string, string>? escape = null)
        => FieldPattern().Replace(template ?? string.Empty, m => (escape ?? (static v => v))(Text(Evaluate(m.Groups[1].Value, scope))));

    /// <summary>
    /// Reads a text that is one field as the value itself, such as a number or a list. Any other text is filled in.
    /// </summary>
    /// <param name="template">The text with its fields.</param>
    /// <param name="scope">What the fields are read from.</param>
    /// <returns>The value, or <c>null</c> when the field is not there.</returns>
    public static JsonNode? Value(string? template, JsonNode? scope)
    {
        var whole = FieldPattern().Match(template ?? string.Empty);
        return whole.Success && whole.Length == template!.Length ? Evaluate(whole.Groups[1].Value, scope)?.DeepClone() : JsonValue.Create(Fill(template, scope));
    }

    /// <summary>
    /// Fills in every text inside a JSON body. A value can never leave its place in the body, and one that is not there
    /// takes its name with it.
    /// </summary>
    /// <param name="body">The body.</param>
    /// <param name="scope">What the fields are read from.</param>
    /// <returns>The body to send.</returns>
    public static JsonNode? Body(JsonNode? body, JsonNode? scope) => body switch
    {
        JsonObject from => new JsonObject(from.Select(p => KeyValuePair.Create(p.Key, (Had: p.Value is not null, Now: Body(p.Value, scope)))).Where(p => !p.Value.Had || p.Value.Now is not null).Select(p => KeyValuePair.Create(p.Key, p.Value.Now))),
        JsonArray list => new JsonArray(list.Select(i => Body(i, scope)).ToArray()),
        JsonValue value when value.GetValueKind() == JsonValueKind.String => Value(value.GetValue<string>(), scope),
        _ => body?.DeepClone()
    };

    /// <summary>
    /// Tells whether a condition holds, such as <c>{status} = 6 and {gone}</c>.
    /// </summary>
    /// <param name="condition">The condition. An empty one always holds.</param>
    /// <param name="scope">What the fields are read from.</param>
    /// <returns><c>true</c> when every part holds.</returns>
    public static bool Test(string? condition, JsonNode? scope)
        => string.IsNullOrWhiteSpace(condition) || condition.Split(" and ", StringSplitOptions.TrimEntries).All(part => Holds(part, scope));

    /// <summary>
    /// Finds a value inside another by its path.
    /// </summary>
    /// <param name="from">Where to start.</param>
    /// <param name="path">The names on the way, split by dots. A number is a place in a list.</param>
    /// <returns>The value, or <c>null</c> when there is none.</returns>
    public static JsonNode? At(JsonNode? from, string? path)
    {
        var at = from;
        foreach (var name in (path ?? string.Empty).Split('.', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries))
        {
            at = at switch
            {
                JsonObject inside => inside.TryGetPropertyValue(name, out var found) ? found : null,
                JsonArray list => int.TryParse(name, NumberStyles.None, CultureInfo.InvariantCulture, out var index) && index < list.Count ? list[index] : null,
                _ => null
            };
        }

        return at;
    }

    /// <summary>
    /// Writes a value as text.
    /// </summary>
    /// <param name="value">The value.</param>
    /// <returns>The text, which is empty for no value.</returns>
    public static string Text(JsonNode? value) => value switch
    {
        null => string.Empty,
        JsonArray list => string.Join(", ", list.Select(Text)),
        JsonValue one when one.GetValueKind() == JsonValueKind.String => one.GetValue<string>(),
        _ => value.ToJsonString()
    };

    private static bool Holds(string part, JsonNode? scope)
    {
        var match = ConditionPattern().Match(part);
        if (!match.Success)
        {
            return false;
        }

        var left = Value(match.Groups["left"].Value.Trim(), scope);
        if (!match.Groups["sign"].Success)
        {
            return IsSomething(left) != match.Groups["not"].Success;
        }

        var (one, other) = (Text(left), Fill(match.Groups["right"].Value.Trim(), scope));
        var numbers = Number(one) is { } a && Number(other) is { } b ? a.CompareTo(b) : (int?)null;
        return match.Groups["sign"].Value switch
        {
            "=" => numbers == 0 || string.Equals(one, other, StringComparison.OrdinalIgnoreCase),
            "!=" => numbers is null ? !string.Equals(one, other, StringComparison.OrdinalIgnoreCase) : numbers != 0,
            ">" => numbers > 0,
            "<" => numbers < 0,
            ">=" => numbers >= 0,
            _ => numbers <= 0
        };
    }

    private static bool IsSomething(JsonNode? value) => value switch
    {
        null => false,
        JsonArray list => list.Count > 0,
        JsonObject => true,
        _ => Text(value) is not ("" or "0" or "false")
    };

    private static double? Number(string text) => double.TryParse(text, NumberStyles.Float, CultureInfo.InvariantCulture, out var number) && double.IsFinite(number) ? number : null;

    private static JsonNode? Evaluate(string expression, JsonNode? scope)
    {
        var steps = Split(expression, "|");
        var value = Split(steps[0], "??").Select(choice => choice.Trim()).Select(choice => choice.StartsWith('\'') ? JsonValue.Create(Unquote(choice)) : choice.Length == 0 ? null : At(scope, choice)).FirstOrDefault(IsThere);
        foreach (var step in steps.Skip(1))
        {
            var words = Split(step, ":").Select(Unquote).ToList();
            value = Apply(words[0], words.Skip(1).ToList(), value);
        }

        return value;
    }

    private static bool IsThere(JsonNode? value) => value is not null && (value is not JsonValue || Text(value).Length > 0);

    // A filter that only changes how the page shows a value leaves it as it is here.
    private static JsonNode? Apply(string name, List<string> words, JsonNode? value)
    {
        if (value is null && name is not "count")
        {
            return null;
        }

        string Word(int at) => at < words.Count ? words[at] : string.Empty;
        switch (name)
        {
            case "lower": return JsonValue.Create(Text(value).ToLowerInvariant());
            case "upper": return JsonValue.Create(Text(value).ToUpperInvariant());
            case "trim": return JsonValue.Create(Text(value).Trim());
            case "text": return JsonValue.Create(Text(value));
            case "number": return Number(Text(value)) is { } number ? JsonNode.Parse(number.ToString("R", CultureInfo.InvariantCulture)) : null;
            case "replace": return Word(0).Length == 0 ? value : JsonValue.Create(Text(value).Replace(Word(0), Word(1), StringComparison.Ordinal));
            case "lines": return new JsonArray(Text(value).Split('\n', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries).Select(l => (JsonNode?)JsonValue.Create(l)).ToArray());
            case "join": return JsonValue.Create(value is JsonArray list ? string.Join(Word(0), list.Select(Text)) : Text(value));
            case "first": return value is JsonArray some ? some.FirstOrDefault() : value;
            case "count": return JsonValue.Create(value switch { JsonArray all => all.Count, JsonObject inside => inside.Count, null => 0, _ => 1 });
            case "split":
                var parts = Text(value).Split(Word(0).Length == 0 ? " " : Word(0), StringSplitOptions.TrimEntries);
                if (words.Count < 2)
                {
                    return new JsonArray(parts.Where(p => p.Length > 0).Select(p => (JsonNode?)JsonValue.Create(p)).ToArray());
                }

                return int.TryParse(Word(1), NumberStyles.AllowLeadingSign, CultureInfo.InvariantCulture, out var index) && (index < 0 ? index += parts.Length : index) >= 0 && index < parts.Length ? JsonValue.Create(parts[index]) : null;
            case "param": return Param(Text(value), Word(0));
            case "data": return JsonValue.Create(DataPattern().Replace(Text(value), string.Empty));
            default: return value;
        }
    }

    // Reads one value out of the question mark part of an address, such as the name in a magnet link.
    private static JsonValue? Param(string address, string name)
    {
        var found = address[(address.IndexOf('?', StringComparison.Ordinal) + 1)..].Split('&').Select(p => p.Split('=', 2)).FirstOrDefault(p => p.Length == 2 && p[0] == name);
        return found is null ? null : JsonValue.Create(Uri.UnescapeDataString(found[1].Replace('+', ' ')));
    }

    private static string Unquote(string word)
    {
        var text = word.Trim();
        return text.Length > 1 && text[0] == '\'' && text[^1] == '\'' ? text[1..^1] : text;
    }

    // Splits a text, but never inside single quotes.
    private static List<string> Split(string text, string mark)
    {
        var parts = new List<string>();
        var part = new StringBuilder();
        var quoted = false;
        for (var i = 0; i < text.Length; i++)
        {
            quoted ^= text[i] == '\'';
            if (!quoted && string.CompareOrdinal(text, i, mark, 0, mark.Length) == 0)
            {
                parts.Add(part.ToString());
                part.Clear();
                i += mark.Length - 1;
            }
            else
            {
                part.Append(text[i]);
            }
        }

        parts.Add(part.ToString());
        return parts;
    }

    [GeneratedRegex("\\{([^{}]+)\\}")]
    private static partial Regex FieldPattern();

    [GeneratedRegex("^(?<not>!)?(?<left>(?:\\{[^{}]*\\}|[^{}=<>!])*)(?:(?<sign>!=|>=|<=|=|>|<)(?<right>.*))?$", RegexOptions.Singleline)]
    private static partial Regex ConditionPattern();

    [GeneratedRegex("^data:[^,]*,")]
    private static partial Regex DataPattern();
}
