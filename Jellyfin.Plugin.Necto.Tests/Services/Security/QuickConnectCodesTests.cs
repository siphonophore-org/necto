using System;
using Jellyfin.Plugin.Necto.Services.Security;
using Jellyfin.Plugin.Necto.Tests.Fakes;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Security;

/// <summary>
/// Covers finding the device behind a Quick Connect code, and what a device may say about itself.
/// </summary>
public class QuickConnectCodesTests
{
    /// <summary>
    /// A code finds its device until Jellyfin's code ends.
    /// True: a person sees which device they let in.
    /// False: an old code could name a device it no longer signs in.
    /// </summary>
    [Fact]
    public void Find_UntilTheCodeEnds()
    {
        var time = new FixedTime(new DateTimeOffset(2026, 12, 23, 9, 0, 0, TimeSpan.Zero));
        var codes = new QuickConnectCodes(time);
        codes.Remember("123456", SecurityHarness.Phone());

        Assert.Equal("phone", codes.Find("123456")!.Value.Device.Id);
        Assert.Null(codes.Find("654321"));
        Assert.Null(codes.Find(null));

        time.Now = time.Now.AddMinutes(10);
        Assert.Null(codes.Find("123456"));
    }

    /// <summary>
    /// A device's texts are cut and lose control characters, and its id is kept as sent.
    /// True: a stranger's app cannot fill the notification or break its lines.
    /// False: it could write its own message to the owner.
    /// </summary>
    [Fact]
    public void AskingDevice_CleansItsTexts()
    {
        var device = new AskingDevice("id\n1", new string('x', 500), " App\r\nApproved ", null);

        Assert.Equal("id\n1", device.Id);
        Assert.Equal(80, device.Name.Length);
        Assert.Equal("AppApproved", device.App);
        Assert.Equal(string.Empty, device.Address);
    }
}
