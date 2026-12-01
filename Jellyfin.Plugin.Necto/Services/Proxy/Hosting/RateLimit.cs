using System;

namespace Jellyfin.Plugin.Necto.Services.Proxy.Hosting;

/// <summary>
/// One bucket a request is counted in by <see cref="RequestRateLimiter"/>.
/// </summary>
/// <param name="Key">The bucket's key, such as the kind of request and an address group.</param>
/// <param name="Capacity">How many requests the bucket holds.</param>
/// <param name="Period">How long an empty bucket takes to fill again.</param>
public readonly record struct RateLimit(string Key, int Capacity, TimeSpan Period);
