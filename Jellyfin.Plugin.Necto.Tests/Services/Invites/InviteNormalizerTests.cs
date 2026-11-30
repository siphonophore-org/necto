using System;
using Jellyfin.Plugin.Necto.Configuration.Invites;
using Jellyfin.Plugin.Necto.Services.Invites;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Invites;

/// <summary>
/// The invites and presets keep to what Necto relies on, with an id each and no preset naming a deleted group.
/// </summary>
public class InviteNormalizerTests
{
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
