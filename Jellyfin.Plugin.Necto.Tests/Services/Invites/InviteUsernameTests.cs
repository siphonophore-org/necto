using Jellyfin.Plugin.Necto.Services.Invites;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Invites;

/// <summary>
/// A sign-up name is normalized with NFKC, holds 3 to 32 letters, digits, spaces, and the marks Jellyfin allows, and
/// never matches an existing name ignoring case or by look.
/// </summary>
public class InviteUsernameTests
{
    /// <summary>
    /// A name is trimmed and normalized with NFKC, so full width letters become plain ones.
    /// True: the name stored is the one everyone reads.
    /// False: two names that read the same could both be made.
    /// </summary>
    /// <param name="typed">The name as typed.</param>
    /// <param name="expected">The normalized name.</param>
    [Theory]
    [InlineData(null, "")]
    [InlineData("   ", "")]
    [InlineData("  viewer ", "viewer")]
    [InlineData("\uFF56\uFF49\uFF45\uFF57\uFF45\uFF52", "viewer")]
    [InlineData("e\u0301mile", "\u00E9mile")]
    public void Normalize_TrimsAndAppliesNfkc(string? typed, string expected)
    {
        Assert.Equal(expected, InviteUsername.Normalize(typed));
    }

    /// <summary>
    /// A name holds 3 to 32 characters of letters, digits, spaces, and . - _ @ ' +, with no space at either end.
    /// True: a name is long enough to read and short enough to show, in characters Jellyfin allows.
    /// False: a one letter, a very long, or an invisible character name could be made.
    /// </summary>
    /// <param name="name">The normalized name.</param>
    /// <param name="allowed">Whether it is allowed.</param>
    [Theory]
    [InlineData("abc", true)]
    [InlineData("ab", false)]
    [InlineData("", false)]
    [InlineData("abcdefghijklmnopqrstuvwxyz012345", true)]
    [InlineData("abcdefghijklmnopqrstuvwxyz0123456", false)]
    [InlineData("jo.doe-1_x@home", true)]
    [InlineData("O'Brien+1", true)]
    [InlineData("Jon Doe", true)]
    [InlineData("Zo\u00EB", true)]
    [InlineData("\u7530\u4E2D\u592A", true)]
    [InlineData("view<er", false)]
    [InlineData("view/er", false)]
    [InlineData("view\u200Ber", false)]
    [InlineData("view\ter", false)]
    [InlineData("\u2163\u2163\u2163", false)]
    public void IsAllowed_FollowsTheLengthAndCharacterRule(string name, bool allowed)
    {
        Assert.Equal(allowed, InviteUsername.IsAllowed(name));
    }

    /// <summary>
    /// A name collides with an existing one that is the same ignoring case, or that looks the same through a Cyrillic or
    /// Greek look-alike, a digit, an accent, or a doubled space, and not with a name that reads differently.
    /// True: no one can make an account that passes for another user.
    /// False: admin spelled with a Cyrillic a could sit beside admin.
    /// </summary>
    /// <param name="name">The new name.</param>
    /// <param name="existing">The existing name.</param>
    /// <param name="collides">Whether they collide.</param>
    [Theory]
    [InlineData("ADMIN", "admin", true)]
    [InlineData("\u0430dmin", "admin", true)]
    [InlineData("\u0410DMIN", "admin", true)]
    [InlineData("\u03BFscar", "oscar", true)]
    [InlineData("0scar", "Oscar", true)]
    [InlineData("pau1", "paul", true)]
    [InlineData("Ian", "lan", true)]
    [InlineData("Ren\u00E9", "rene", true)]
    [InlineData("jon  doe", "jon doe", true)]
    [InlineData("v\u0456ewer", "viewer", true)]
    [InlineData("viewer2", "viewer", false)]
    [InlineData("paula", "paul", false)]
    public void Collides_MatchesCaseAndLookAlikes(string name, string existing, bool collides)
    {
        Assert.Equal(collides, InviteUsername.Collides(name, new[] { existing }));
    }

    /// <summary>
    /// A user with no name never collides.
    /// True: a broken account cannot block every sign-up.
    /// False: one empty name would refuse every new name.
    /// </summary>
    [Fact]
    public void Collides_EmptyExistingName_IsSkipped()
    {
        Assert.False(InviteUsername.Collides("viewer", new[] { string.Empty }));
    }
}
