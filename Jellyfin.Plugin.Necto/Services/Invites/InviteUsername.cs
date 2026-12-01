using System;
using System.Collections.Frozen;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Text;

namespace Jellyfin.Plugin.Necto.Services.Invites;

/// <summary>
/// The rule for a user name chosen on the sign-up page. A name is normalized with NFKC, holds 3 to 32 characters of
/// letters, digits, spaces, and the marks Jellyfin allows, and may not match an existing name ignoring case or by look.
/// </summary>
public static class InviteUsername
{
    /// <summary>The fewest characters a name holds.</summary>
    public const int MinLength = 3;

    /// <summary>The most characters a name holds.</summary>
    public const int MaxLength = 32;

    // Look-alikes mapped to the Latin letter they pass for. Every letter that reads as a stroke, in either case,
    // maps to l, so the skeleton is the same whatever the case.
    private static readonly FrozenDictionary<char, char> LookAlikes = new Dictionary<char, char>
    {
        ['0'] = 'o', ['1'] = 'l', ['I'] = 'l', ['i'] = 'l', ['|'] = 'l', ['\u0430'] = 'a',
        ['\u0435'] = 'e', ['\u043E'] = 'o', ['\u0440'] = 'p', ['\u0441'] = 'c', ['\u0443'] = 'y', ['\u0445'] = 'x',
        ['\u0456'] = 'l', ['\u0458'] = 'j', ['\u0455'] = 's', ['\u0501'] = 'd', ['\u04BB'] = 'h', ['\u04CF'] = 'l',
        ['\u051B'] = 'q', ['\u051D'] = 'w', ['\u0410'] = 'a', ['\u0412'] = 'b', ['\u0415'] = 'e', ['\u041A'] = 'k',
        ['\u041C'] = 'm', ['\u041D'] = 'h', ['\u041E'] = 'o', ['\u0420'] = 'p', ['\u0421'] = 'c', ['\u0422'] = 't',
        ['\u0423'] = 'y', ['\u0425'] = 'x', ['\u0406'] = 'l', ['\u0408'] = 'j', ['\u0405'] = 's', ['\u04C0'] = 'l',
        ['\u03B1'] = 'a', ['\u03BF'] = 'o', ['\u03C1'] = 'p', ['\u03BD'] = 'v', ['\u03B9'] = 'l', ['\u03BA'] = 'k',
        ['\u03C5'] = 'u', ['\u03C7'] = 'x', ['\u0391'] = 'a', ['\u0392'] = 'b', ['\u0395'] = 'e', ['\u0396'] = 'z',
        ['\u0397'] = 'h', ['\u0399'] = 'l', ['\u039A'] = 'k', ['\u039C'] = 'm', ['\u039D'] = 'n', ['\u039F'] = 'o',
        ['\u03A1'] = 'p', ['\u03A4'] = 't', ['\u03A5'] = 'y', ['\u03A7'] = 'x'
    }.ToFrozenDictionary();

    /// <summary>
    /// Normalizes a typed name with NFKC and trims the spaces around it.
    /// </summary>
    /// <param name="name">The name as typed, or <c>null</c>.</param>
    /// <returns>The normalized name, or empty when none was typed.</returns>
    public static string Normalize(string? name)
    {
        var trimmed = name?.Trim() ?? string.Empty;
        return trimmed.Length == 0 ? string.Empty : trimmed.Normalize(NormalizationForm.FormKC).Trim();
    }

    /// <summary>
    /// Works out whether a normalized name keeps to the length and the characters a sign-up allows.
    /// </summary>
    /// <param name="name">The name, from <see cref="Normalize"/>.</param>
    /// <returns><c>true</c> when the name holds 3 to 32 allowed characters.</returns>
    public static bool IsAllowed(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        var runes = name.EnumerateRunes().ToList();
        if (runes.Count < MinLength || runes.Count > MaxLength || Rune.IsWhiteSpace(runes[0]) || Rune.IsWhiteSpace(runes[^1]))
        {
            return false;
        }

        return runes.All(IsAllowedRune);
    }

    /// <summary>
    /// Works out whether a normalized name is the same as an existing user's name ignoring case, or looks like one.
    /// </summary>
    /// <param name="name">The name, from <see cref="Normalize"/>.</param>
    /// <param name="existing">The names of every user.</param>
    /// <returns><c>true</c> when the name matches or looks like an existing one.</returns>
    public static bool Collides(string name, IEnumerable<string> existing)
    {
        ArgumentNullException.ThrowIfNull(name);
        ArgumentNullException.ThrowIfNull(existing);
        var skeleton = Skeleton(name);
        foreach (var other in existing)
        {
            if (string.IsNullOrEmpty(other))
            {
                continue;
            }

            var normalized = other.Normalize(NormalizationForm.FormKC);
            if (string.Equals(name, normalized, StringComparison.OrdinalIgnoreCase)
                || string.Equals(skeleton, Skeleton(normalized), StringComparison.Ordinal))
            {
                return true;
            }
        }

        return false;
    }

    /// <summary>
    /// Reduces a name to how it looks. Accents and invisible marks go, look-alikes become the Latin letter they pass for,
    /// the rest is lowercased, and runs of spaces become one.
    /// </summary>
    /// <param name="name">The name.</param>
    /// <returns>The skeleton, equal for two names that look alike.</returns>
    public static string Skeleton(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        var builder = new StringBuilder(name.Length);
        var lastWasSpace = false;
        foreach (var c in name.Normalize(NormalizationForm.FormKD))
        {
            var category = CharUnicodeInfo.GetUnicodeCategory(c);
            if (category is UnicodeCategory.NonSpacingMark or UnicodeCategory.EnclosingMark or UnicodeCategory.Format)
            {
                continue;
            }

            if (char.IsWhiteSpace(c))
            {
                if (!lastWasSpace)
                {
                    builder.Append(' ');
                }

                lastWasSpace = true;
                continue;
            }

            lastWasSpace = false;
            builder.Append(LookAlikes.TryGetValue(c, out var latin) ? latin : char.ToLowerInvariant(c));
        }

        return builder.ToString().Trim();
    }

    // Letters, the marks that build them, digits, a plain space, and the marks Jellyfin allows in a name.
    private static bool IsAllowedRune(Rune rune)
    {
        if (rune.Value is ' ' or '.' or '-' or '_' or '@' or '\'' or '+')
        {
            return true;
        }

        return Rune.GetUnicodeCategory(rune) is UnicodeCategory.UppercaseLetter or UnicodeCategory.LowercaseLetter
            or UnicodeCategory.TitlecaseLetter or UnicodeCategory.ModifierLetter or UnicodeCategory.OtherLetter
            or UnicodeCategory.NonSpacingMark or UnicodeCategory.SpacingCombiningMark or UnicodeCategory.DecimalDigitNumber;
    }
}
