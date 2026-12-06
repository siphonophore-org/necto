using System;
using System.Collections.Generic;
using System.Linq;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Services.Scripts;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Scripts;

public class ConfigurationValidatorTests
{
    private static ScriptSettings With(ScriptDefinition script) => new() { Scripts = new List<ScriptDefinition> { script } };

    private static ScriptDefinition Valid() => new()
    {
        Name = "Notify",
        Triggers = new List<ScriptTrigger> { ScriptTrigger.PlaybackStart },
        Operations = new List<ScriptOperation> { new() { Type = OperationType.RunCommand, Command = "/scripts/notify.sh" } }
    };

    [Fact]
    public void AcceptsAValidScript()
    {
        var config = With(Valid());
        ConfigurationValidator.Normalize(config);
        ConfigurationValidator.Validate(config);
    }

    /// <summary>
    /// A refusal reads from the strings, naming the script and the step, with numbers from the rule.
    /// True: the page shows a translated sentence that says which step to fix.
    /// False: the page shows English whatever the administrator's language.
    /// </summary>
    [Fact]
    public void Validate_Refusal_ReadsFromTheStrings()
    {
        var url = Valid();
        url.Operations.Add(new ScriptOperation { Type = OperationType.HttpRequest, Url = "ftp://example.com", Method = "GET" });
        var timeout = Valid();
        timeout.Operations[0].TimeoutSeconds = -1;
        var settings = With(Valid());
        settings.MaxConcurrentRuns = 0;

        Assert.Equal("Step 2 of the script Notify needs an address that starts with http:// or https://.", Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(url, "en-us")).Message);
        Assert.Equal("Step 1 of the script Notify needs a timeout in seconds from 0 to 3600.", Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(timeout, "en-us")).Message);
        Assert.Equal("Runs at once must be from 1 to 32.", Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(settings, "en-us")).Message);
    }

    [Fact]
    public void NormalizeAssignsIdsAndTidies()
    {
        var script = Valid();
        script.Name = "  Notify  ";
        script.Triggers.Add(ScriptTrigger.PlaybackStart);
        script.Conditions.Add(new ScriptCondition { Values = new List<string> { " a ", "", "A" } });

        ConfigurationValidator.Normalize(script);

        Assert.NotEqual(Guid.Empty, script.Id);
        Assert.Equal("Notify", script.Name);
        Assert.Single(script.Triggers);
        Assert.Equal(new[] { "a" }, script.Conditions[0].Values);
    }

    [Fact]
    public void RejectsAMissingName()
    {
        var script = Valid();
        script.Name = string.Empty;
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void RejectsAnInvalidRegex()
    {
        var script = Valid();
        script.Conditions.Add(new ScriptCondition { Field = ConditionField.ItemName, Operator = ConditionOperator.MatchesRegex, Values = new List<string> { "(" } });
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Theory]
    [InlineData(OperationType.RunCommand)]
    [InlineData(OperationType.HttpRequest)]
    [InlineData(OperationType.SendMessage)]
    [InlineData(OperationType.SendNotification)]
    [InlineData(OperationType.RunScheduledTask)]
    [InlineData(OperationType.Wait)]
    public void RejectsAStepMissingWhatItNeeds(OperationType type)
    {
        var script = Valid();
        script.Operations = new List<ScriptOperation> { new() { Type = type } };
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void RejectsANonHttpUrl()
    {
        var script = Valid();
        script.Operations = new List<ScriptOperation> { new() { Type = OperationType.HttpRequest, Url = "file:///etc/passwd" } };
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Theory]
    [InlineData("application/json; charset=utf-8", true)]
    [InlineData("text/plain", true)]
    [InlineData("not a type", false)]
    public void ChecksTheContentType(string contentType, bool valid)
    {
        var script = Valid();
        script.Operations = new List<ScriptOperation> { new() { Type = OperationType.HttpRequest, Url = "https://example.com", ContentType = contentType } };
        var error = Record.Exception(() => ConfigurationValidator.Validate(script));
        Assert.Equal(valid, error is null);
    }

    [Theory]
    [InlineData("HA_TOKEN", true)]
    [InlineData("token", false)]
    [InlineData("HA-TOKEN", false)]
    public void ChecksSecretNames(string name, bool valid)
    {
        var script = Valid();
        script.Secrets.Add(new ScriptSecret { Name = name, Value = "x" });
        var error = Record.Exception(() => ConfigurationValidator.Validate(script));
        Assert.Equal(valid, error is null);
    }

    [Fact]
    public void NormalizeUppercasesSecretNames()
    {
        var script = Valid();
        script.Secrets.Add(new ScriptSecret { Name = " ha_token ", Value = "x" });
        ConfigurationValidator.Normalize(script);
        Assert.Equal("HA_TOKEN", script.Secrets[0].Name);
    }

    [Fact]
    public void RejectsABadScheduleTime()
    {
        var script = Valid();
        script.Triggers = new List<ScriptTrigger> { ScriptTrigger.Schedule };
        script.ScheduleMode = ScheduleMode.Daily;
        script.ScheduleTime = "25:00";
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void AcceptsNoScheduleWithoutATime()
    {
        var script = Valid();
        script.Triggers = new List<ScriptTrigger> { ScriptTrigger.Schedule };
        script.ScheduleMode = ScheduleMode.None;
        script.ScheduleTime = string.Empty;
        ConfigurationValidator.Validate(script);
    }

    [Theory]
    [InlineData(new[] { ScriptTrigger.Webhook, ScriptTrigger.Schedule, ScriptTrigger.PlaybackStart }, new[] { ScriptTrigger.Webhook })]
    [InlineData(new[] { ScriptTrigger.PlaybackStart, ScriptTrigger.Webhook }, new[] { ScriptTrigger.Webhook })]
    [InlineData(new[] { ScriptTrigger.Schedule, ScriptTrigger.Manual }, new[] { ScriptTrigger.Schedule })]
    [InlineData(new[] { ScriptTrigger.Schedule, ScriptTrigger.PlaybackStart, ScriptTrigger.ItemAdded }, new[] { ScriptTrigger.PlaybackStart, ScriptTrigger.ItemAdded })]
    [InlineData(new ScriptTrigger[0], new ScriptTrigger[0])]
    public void NormalizeKeepsOneKindOfTrigger(ScriptTrigger[] stored, ScriptTrigger[] kept)
    {
        var script = Valid();
        script.Triggers = stored.ToList();
        ConfigurationValidator.Normalize(script);
        Assert.Equal(kept, script.Triggers);
        ConfigurationValidator.Validate(script);
    }

    [Theory]
    [InlineData(new[] { ScriptTrigger.Webhook }, TriggerKind.Webhook)]
    [InlineData(new[] { ScriptTrigger.Schedule }, TriggerKind.Schedule)]
    [InlineData(new[] { ScriptTrigger.Schedule, ScriptTrigger.PlaybackStart }, TriggerKind.Events)]
    [InlineData(new[] { ScriptTrigger.PlaybackStart }, TriggerKind.Events)]
    [InlineData(new ScriptTrigger[0], TriggerKind.Events)]
    public void KindOfNamesTheScriptsOneKind(ScriptTrigger[] triggers, TriggerKind kind)
    {
        Assert.Equal(kind, TriggerKinds.KindOf(triggers));
    }

    [Fact]
    public void RejectsAMixOfTriggerKinds()
    {
        var script = Valid();
        script.Triggers.Add(ScriptTrigger.Schedule);
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void RejectsAScriptThatRunsItself()
    {
        var script = Valid();
        script.Id = Guid.NewGuid();
        script.Operations = new List<ScriptOperation> { new() { Type = OperationType.RunScript, ScriptId = script.Id.ToString() } };
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void RejectsANonNumericValueForANumericOperator()
    {
        var script = Valid();
        script.Conditions.Add(new ScriptCondition { Field = ConditionField.ActiveTranscodes, Operator = ConditionOperator.AtLeast, Values = new List<string> { "three" } });
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(script));
    }

    [Fact]
    public void RejectsOutOfRangeSettings()
    {
        var config = new ScriptSettings { MaxConcurrentRuns = 0 };
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(config));
    }

    [Fact]
    public void RejectsDuplicateIds()
    {
        var a = Valid();
        a.Id = Guid.NewGuid();
        var b = Valid();
        b.Id = a.Id;
        var config = new ScriptSettings { Scripts = new List<ScriptDefinition> { a, b } };
        Assert.Throws<ArgumentException>(() => ConfigurationValidator.Validate(config));
    }
}
