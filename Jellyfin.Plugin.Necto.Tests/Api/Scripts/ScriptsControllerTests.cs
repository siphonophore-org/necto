using System;
using System.Collections.Generic;
using System.Globalization;
using Jellyfin.Plugin.Necto.Api;
using Jellyfin.Plugin.Necto.Api.Scripts;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Jellyfin.Plugin.Necto.Tests.Services.Scripts;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.Scripts;

/// <summary>
/// The Scripts routes answer with a reason the page can show, find a webhook's script by its token in any case, and
/// count the history's days by the clock they are given. It loads the plugin, so it runs on its own.
/// </summary>
[Collection(ServicesCollection.Name)]
public sealed class ScriptsControllerTests : IDisposable
{
    private const string Token = "0123456789abcdef0123456789abcdef0123456789abcdef";

    private readonly TestServices _services = new();

    private readonly FixedTime _time = new(new DateTimeOffset(2026, 11, 30, 12, 0, 0, TimeSpan.Zero));

    public void Dispose() => _services.Dispose();

    /// <summary>
    /// Run now with Scripts off answers with the reason as an error body.
    /// True: the page shows why the run did not start.
    /// False: the page shows only a generic failure.
    /// </summary>
    [Fact]
    public void RunNow_ScriptsOff_AnswersWithTheReason()
    {
        var plugin = TestPlugin.CreateWithSettings();
        plugin.Configuration.Scripts.Enabled = false;

        var result = Assert.IsType<BadRequestObjectResult>(Controller().RunNow(Guid.NewGuid()));

        Assert.Equal("Scripts is off. Turn it on in Settings to run scripts.", Assert.IsType<ApiError>(result.Value).Error);
    }

    /// <summary>
    /// A webhook token finds its script in any case, and a wrong or empty token finds none.
    /// True: a service that sends the address in capitals still runs the script, and a guess runs nothing.
    /// False: a webhook stops working with an upper case token, or an empty token matches a script.
    /// </summary>
    /// <param name="sent">The token the caller sent.</param>
    /// <param name="found">Whether it finds the script.</param>
    [Theory]
    [InlineData(Token, true)]
    [InlineData("0123456789ABCDEF0123456789ABCDEF0123456789ABCDEF", true)]
    [InlineData("0123456789abcdef0123456789abcdef0123456789abcde0", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void FindByWebhookToken_ComparesTheToken(string? sent, bool found)
    {
        var plugin = TestPlugin.CreateWithSettings();
        plugin.Configuration.Scripts = new ScriptSettings
        {
            Enabled = true,
            Scripts = new List<ScriptDefinition> { new() { Id = Guid.NewGuid(), Name = "Hook", Enabled = true, Triggers = new List<ScriptTrigger> { ScriptTrigger.Webhook }, WebhookToken = Token } }
        };

        Assert.Equal(found, ScriptsController.FindByWebhookToken(sent) is not null);
    }

    /// <summary>
    /// The history chart ends on today as the controller's clock reads it.
    /// True: the chart's last day is today in the server's time zone.
    /// False: the chart would follow the machine clock, which a test cannot move.
    /// </summary>
    [Fact]
    public void GetHistoryDays_EndsOnTodayByTheClock()
    {
        var days = Controller().GetHistoryDays().Value!;

        var today = TimeZoneInfo.ConvertTime(_time.Now, TimeZoneInfo.Local).ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
        Assert.Equal(14, days.Days.Count);
        Assert.Equal(today, days.Days[^1]);
    }

    private ScriptsController Controller()
        => new(null!, _services.UserManager, null!, _services.Builder, _services.Runner, _services.History, null!, null!, null!, _time)
        {
            ControllerContext = new ControllerContext { HttpContext = new DefaultHttpContext() }
        };
}
