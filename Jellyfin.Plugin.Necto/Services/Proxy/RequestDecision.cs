namespace Jellyfin.Plugin.Necto.Services.Proxy;

/// <summary>
/// The outcome of <see cref="RequestPolicy.Decide"/>.
/// </summary>
/// <param name="Action">What to do.</param>
/// <param name="Value">The redirect URL or challenge answer.</param>
/// <param name="Route">The route a forwarded request goes to, or <c>null</c>.</param>
public readonly record struct RequestDecision(RequestAction Action, string Value = "", RuntimeRoute? Route = null);
