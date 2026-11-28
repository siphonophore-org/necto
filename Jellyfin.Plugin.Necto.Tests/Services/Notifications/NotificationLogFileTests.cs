using System;
using System.IO;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Notifications;

public sealed class NotificationLogFileTests : IDisposable
{
    private readonly string _folder = Path.Combine(Path.GetTempPath(), "necto-log-" + Guid.NewGuid().ToString("N"));

    public NotificationLogFileTests() => Directory.CreateDirectory(_folder);

    public void Dispose() => Directory.Delete(_folder, true);

    [Fact]
    public void Sends_LastAcrossRestarts()
    {
        var path = Path.Combine(_folder, NotificationLog.FileName);
        new NotificationLog(path, () => 30, null).Add(new NotificationLogEntry(DateTime.UtcNow, "e", "Title", "Admins", true, string.Empty));

        var again = new NotificationLog(path, () => 30, null);

        Assert.Single(again.List());
        Assert.Equal("Title", again.List()[0].Title);
    }

    [Fact]
    public void Sends_OlderThanTheKeptDays_AreDropped()
    {
        var log = new NotificationLog(Path.Combine(_folder, NotificationLog.FileName), () => 7, null);
        log.Add(new NotificationLogEntry(DateTime.UtcNow.AddDays(-10), "old", "Old", "Admins", true, string.Empty));
        log.Add(new NotificationLogEntry(DateTime.UtcNow.AddDays(-1), "new", "New", "Admins", true, string.Empty));

        Assert.Equal(new[] { "New" }, Array.ConvertAll(System.Linq.Enumerable.ToArray(log.List()), e => e.Title));
    }
}
