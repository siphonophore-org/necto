using System;
using Jellyfin.Plugin.Necto.Services.Apps;
using Siphonophore.Stolon;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// Tests for <see cref="AppSecrets"/>.
/// </summary>
public class AppSecretsTests
{
    private static readonly AppDefinition _kept = AppRulesTests.App() with { Services = [new AppService { Id = Guid.NewGuid(), Name = "S", Url = "http://a.test:1/x", Secret = "old" }] };

    private static AppDefinition With(string url, string secret) => _kept with { Services = [_kept.Services[0] with { Url = url, Secret = secret }] };

    /// <summary>
    /// What: Sends an app to the builder.
    /// True: The secret is only marked as there.
    /// False: A password leaves the server.
    /// </summary>
    [Fact]
    public void TheBuilderNeverGetsASecret() => Assert.Equal(SecretProtector.KeptSentinel, AppSecrets.Hide(_kept).Services[0].Secret);

    /// <summary>
    /// What: Saves a kept secret with the same address, a new path, and another server.
    /// True: Only another server asks for the password again.
    /// False: Changing the address could send a password somewhere else.
    /// </summary>
    [Fact]
    public void AKeptSecretStaysWithItsAddress()
    {
        Assert.Equal("old", AppSecrets.Restore(With("http://a.test:1/y", SecretProtector.KeptSentinel), _kept, null, out var none).Services[0].Secret);
        Assert.Null(none);
        Assert.Empty(AppSecrets.Restore(With("http://b.test:1/x", SecretProtector.KeptSentinel), _kept, null, out var moved).Services[0].Secret);
        Assert.Equal(TranslationKeys.AppsErrorServiceSecret, moved);
        AppSecrets.Restore(With("http://a.test:1/x", SecretProtector.KeptSentinel), null, null, out var unknown);
        Assert.NotNull(unknown);
        Assert.Equal("new", AppSecrets.Restore(With("http://b.test:1/x", "new"), _kept, null, out _).Services[0].Secret);
    }
}
