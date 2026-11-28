using System;
using Jellyfin.Plugin.Necto.Configuration.Invites;
using Jellyfin.Plugin.Necto.Services.Invites;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Invites;

/// <summary>
/// A whole configuration save keeps each invite's stored PIN, whatever it sends.
/// </summary>
public class InviteNormalizerTests
{
    /// <summary>
    /// The kept marker, or any other value a save sends, gives way to the stored PIN, and a new invite gets none.
    /// True: a page that read every PIN as the marker never wipes or replaces one.
    /// False: saving any page would turn every PIN into the marker, and no invitee could sign up.
    /// </summary>
    [Fact]
    public void KeepPins_PutsEachStoredPinBack()
    {
        var kept = new Invite { Id = Guid.NewGuid(), PinHash = "$PBKDF2$stored" };
        var stored = new[] { kept };
        var incoming = new[]
        {
            new Invite { Id = kept.Id, PinHash = SecretProtector.KeptSentinel },
            new Invite { Id = Guid.NewGuid(), PinHash = "$PBKDF2$sent" }
        };

        InviteNormalizer.KeepPins(incoming, stored);

        Assert.Equal("$PBKDF2$stored", incoming[0].PinHash);
        Assert.Empty(incoming[1].PinHash);
    }

    /// <summary>
    /// Each preset gets an id of its own, and a preset whose group is gone names none, while Everyone stays.
    /// True: Add invite fills a new invite from a preset the server accepts.
    /// False: two presets could share an id, or a preset could name a deleted group and every invite from it fail.
    /// </summary>
    [Fact]
    public void Normalize_FixesPresets()
    {
        var config = new Jellyfin.Plugin.Necto.Configuration.PluginConfiguration();
        var id = Guid.NewGuid();
        config.InvitePresets.Add(new InvitePreset { Id = id, Name = "Gone", GroupId = Guid.NewGuid(), MaxUses = -1 });
        config.InvitePresets.Add(new InvitePreset { Id = id, Name = "Everyone", GroupId = Jellyfin.Plugin.Necto.Configuration.Groups.Group.EveryoneId });

        InviteNormalizer.Normalize(config);

        Assert.NotEqual(config.InvitePresets[0].Id, config.InvitePresets[1].Id);
        Assert.Null(config.InvitePresets[0].GroupId);
        Assert.Equal(0, config.InvitePresets[0].MaxUses);
        Assert.Equal(Jellyfin.Plugin.Necto.Configuration.Groups.Group.EveryoneId, config.InvitePresets[1].GroupId);
    }
}
