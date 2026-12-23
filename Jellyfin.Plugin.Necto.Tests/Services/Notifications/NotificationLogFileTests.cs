using System;
using System.IO;
using System.Linq;
using Jellyfin.Plugin.Necto.Services.Notifications;
using Siphonophore.Stolon;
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
        using (var log = new NotificationLog(path, () => 30, null))
        {
            log.Add(new NotificationLogEntry(DateTime.UtcNow, "e", "Title", "Admins", true, string.Empty));
        }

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

    /// <summary>
    /// An entry that holds only whether it went gets its status from that and from the messages still waiting.
    /// True: a log written by an earlier release shows its waiting messages.
    /// False: those rows would have no status, or a post of the same event would show as waiting.
    /// </summary>
    [Fact]
    public void EntriesWithNoStatus_AreResolved()
    {
        var now = DateTime.UtcNow;
        var log = new NotificationLog(null, () => 30, null);
        log.Add(new NotificationLogEntry(now, "e", "Disk full", "Administrators", true, string.Empty));
        log.Add(new NotificationLogEntry(now, "e", "Disk full", "Discord", true, string.Empty));
        log.Add(new NotificationLogEntry(now.AddHours(-2), "e", "Disk full", "Administrators", true, string.Empty));
        log.Add(new NotificationLogEntry(now, "e", "Disk full", "Mail", false, string.Empty));

        var entries = log.List(new[] { new NotifyHeldMessage(Guid.NewGuid(), Guid.NewGuid(), "Disk full", "text", now.AddSeconds(-1)) });

        Assert.Equal(NotificationSendStatus.Waiting, Assert.Single(entries, e => e.Channel == "Administrators" && e.Time == now).Status);
        Assert.Equal(NotificationSendStatus.Sent, Assert.Single(entries, e => e.Channel == "Administrators" && e.Time != now).Status);
        Assert.Equal(NotificationSendStatus.Sent, Assert.Single(entries, e => e.Channel == "Discord").Status);
        Assert.Equal(NotificationSendStatus.Failed, Assert.Single(entries, e => e.Channel == "Mail").Status);
    }

    /// <summary>
    /// A send that reached someone while its message to another waits shows as waiting, and says how many wait.
    /// True: an administrator sees that someone has not seen the event yet.
    /// False: the waiting message would hide behind Sent, or read as if no one had it.
    /// </summary>
    [Theory]
    [InlineData(1, "Shown on 1 device. 1 message waits for an app.")]
    [InlineData(2, "Shown on 1 device. 2 messages wait for an app.")]
    public void PartlyShownSend_SaysHowManyWait(int count, string expected)
    {
        var messages = Enumerable.Range(0, count).Select(_ => new NotifyHeldMessage(Guid.NewGuid(), Guid.NewGuid(), "Disk full", "text", DateTime.UtcNow)).ToList();
        var log = new NotificationLog(null, () => 30, null);
        log.Add(new NotificationLogEntry(DateTime.UtcNow, "e", "Disk full", "Admins", true, "Shown on 1 device.", false, NotificationSendStatus.Sent, messages.Select(m => m.Id).ToList()));

        var entry = Assert.Single(log.List(messages));
        Assert.Equal(NotificationSendStatus.Waiting, entry.Status);
        Assert.Equal(expected, entry.Message);
        Assert.Equal("Shown on 1 device.", Assert.Single(log.List(Array.Empty<NotifyHeldMessage>())).Message);
    }

    /// <summary>
    /// A send's status and held messages last across restarts.
    /// True: a message shown after a restart still marks its send as sent.
    /// False: every waiting send would show as skipped after a restart.
    /// </summary>
    [Fact]
    public void WaitingSends_LastAcrossRestarts()
    {
        var path = Path.Combine(_folder, NotificationLog.FileName);
        var id = Guid.NewGuid();
        using (var log = new NotificationLog(path, () => 30, null))
        {
            log.Add(new NotificationLogEntry(DateTime.UtcNow, "e", "Title", "Admins", true, string.Empty, false, NotificationSendStatus.Waiting, new[] { id }));
        }

        var again = new NotificationLog(path, () => 30, null);
        again.MarkShown(new System.Collections.Generic.HashSet<Guid> { id });
        again.Flush();

        Assert.Equal(NotificationSendStatus.Sent, Assert.Single(new NotificationLog(path, () => 30, null).List(Array.Empty<NotifyHeldMessage>())).Status);
    }
}
