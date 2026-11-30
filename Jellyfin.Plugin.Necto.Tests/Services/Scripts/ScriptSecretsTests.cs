using System;
using System.Collections.Generic;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Siphonophore.Stolon;
using Microsoft.Extensions.Logging.Abstractions;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

public class ScriptSecretsTests
{
    // Without a Data Protection provider the protector stores plaintext, which is enough to test which value
    // each incoming secret resolves to and where it ends up.
    private static readonly SecretProtector Protector = new("test", NullLogger.Instance);

    private static readonly Guid ScriptId = Guid.NewGuid();

    private static ScriptDefinition With(params (string Name, string Value)[] secrets)
    {
        var script = new ScriptDefinition { Id = ScriptId, Name = "Test" };
        foreach (var (name, value) in secrets)
        {
            script.Secrets.Add(new ScriptSecret { Name = name, Value = value });
        }

        return script;
    }

    private static ScriptSettings Config(ScriptDefinition script)
    {
        var config = new ScriptSettings();
        config.Scripts.Add(script);
        return config;
    }

    private static SecretVaultState Vault(params (string Name, string Value)[] secrets)
    {
        var vault = new SecretVaultState();
        var values = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var (name, value) in secrets)
        {
            values[name] = value;
        }

        vault.Values[ScriptId] = values;
        return vault;
    }

    [Fact]
    public void StoreMovesValuesIntoTheVault()
    {
        var incoming = Config(With(("TOKEN", "new"), ("EMPTY", string.Empty)));
        var vault = ScriptSecrets.Store(incoming, new ScriptSettings(), new SecretVaultState(), Protector);

        Assert.Equal("new", vault.Values[ScriptId]["TOKEN"]);
        Assert.False(vault.Values[ScriptId].ContainsKey("EMPTY"));
        Assert.Equal(SecretProtector.KeptSentinel, incoming.Scripts[0].Secrets[0].Value);
        Assert.Equal(string.Empty, incoming.Scripts[0].Secrets[1].Value);
    }

    [Fact]
    public void KeptSecretsKeepTheVaultedValue()
    {
        var incoming = Config(With(("TOKEN", SecretProtector.KeptSentinel)));
        var vault = ScriptSecrets.Store(incoming, Config(With(("TOKEN", SecretProtector.KeptSentinel))), Vault(("TOKEN", "stored")), Protector);
        Assert.Equal("stored", vault.Values[ScriptId]["TOKEN"]);
    }

    [Fact]
    public void RenamedSecretsKeepTheirValue()
    {
        var script = With(("API_TOKEN", SecretProtector.KeptSentinel));
        script.Secrets[0].PreviousName = "TOKEN";
        var vault = ScriptSecrets.Store(Config(script), Config(With(("TOKEN", SecretProtector.KeptSentinel))), Vault(("TOKEN", "stored")), Protector);

        Assert.Equal("stored", vault.Values[ScriptId]["API_TOKEN"]);
        Assert.False(vault.Values[ScriptId].ContainsKey("TOKEN"));
        Assert.Equal(string.Empty, script.Secrets[0].PreviousName);
    }

    [Fact]
    public void ValuesKeptInTheOldConfigurationMoveToTheVault()
    {
        var legacy = Config(With(("TOKEN", "enc-value")));
        var vault = ScriptSecrets.Store(legacy, legacy, new SecretVaultState(), Protector);
        Assert.Equal("enc-value", vault.Values[ScriptId]["TOKEN"]);
        Assert.Equal(SecretProtector.KeptSentinel, legacy.Scripts[0].Secrets[0].Value);
    }

    [Fact]
    public void DeletedScriptsLeaveTheVault()
    {
        var vault = ScriptSecrets.Store(new ScriptSettings(), Config(With(("TOKEN", SecretProtector.KeptSentinel))), Vault(("TOKEN", "stored")), Protector);
        Assert.Empty(vault.Values);
    }

    [Fact]
    public void RevealReadsTheVaultForKeptSecrets()
    {
        var revealed = ScriptSecrets.Reveal(With(("TOKEN", SecretProtector.KeptSentinel), ("TESTED", "inline")), Vault(("TOKEN", "stored")), Protector);
        Assert.Equal("stored", revealed["TOKEN"]);
        Assert.Equal("inline", revealed["TESTED"]);
    }

    [Fact]
    public void ResolveUsesTheVaultForATestRun()
    {
        var script = With(("TOKEN", SecretProtector.KeptSentinel), ("NEW", "typed"));
        ScriptSecrets.Resolve(script, null, Vault(("TOKEN", "stored")), Protector);
        Assert.Equal("stored", script.Secrets[0].Value);
        Assert.Equal("typed", script.Secrets[1].Value);
    }

    [Fact]
    public void MaskHidesSecretValues()
    {
        var secrets = new Dictionary<string, string> { ["TOKEN"] = "abc123", ["SHORT"] = "x" };
        Assert.Equal("POST https://h/[SECRET_TOKEN] x", ScriptSecrets.Mask("POST https://h/abc123 x", secrets));
    }

    /// <summary>
    /// A secret is masked in the forms a step writes it, URL escaped in an address and JSON escaped in a body.
    /// True: a run's history never shows the value, however the step encoded it.
    /// False: a secret with a space, quote, or ampersand leaks in a request line or a JSON body.
    /// </summary>
    [Fact]
    public void Mask_EscapedForms_AreMasked()
    {
        var secrets = new Dictionary<string, string> { ["TOKEN"] = "a b&\"c<d" };

        Assert.Equal("GET https://h/?t=[SECRET_TOKEN]", ScriptSecrets.Mask("GET https://h/?t=a%20b%26%22c%3Cd", secrets));
        Assert.Equal("{\"t\":\"[SECRET_TOKEN]\"}", ScriptSecrets.Mask("{\"t\":\"a b\\u0026\\u0022c\\u003Cd\"}", secrets));
        Assert.Equal("{\"t\":\"[SECRET_TOKEN]\"}", ScriptSecrets.Mask("{\"t\":\"a b&\\\"c<d\"}", secrets));
        Assert.Equal("[SECRET_TOKEN]", ScriptSecrets.Mask("a b&\"c<d", secrets));
    }
}
