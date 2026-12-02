using System;
using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Notifications;

/// <summary>
/// One send of an event to one channel, as the send log in Troubleshooting lists it.
/// </summary>
/// <param name="Time">When it was sent, in UTC.</param>
/// <param name="EventKey">The event's key.</param>
/// <param name="Title">The event's title.</param>
/// <param name="Channel">The channel's name.</param>
/// <param name="Ok"><c>true</c> when it did not fail.</param>
/// <param name="Message">What happened, in a sentence.</param>
/// <param name="Test"><c>true</c> for a test from the Notifications page.</param>
/// <param name="Status">What became of it, or <c>null</c> in an entry that holds only <paramref name="Ok"/>.</param>
/// <param name="Held">The ids of its messages that were held for an app to come online, or <c>null</c> for none.</param>
public sealed record NotificationLogEntry(DateTime Time, string EventKey, string Title, string Channel, bool Ok, string Message, bool Test = false, NotificationSendStatus? Status = null, IReadOnlyList<Guid>? Held = null);
