using System;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;

namespace Jellyfin.Plugin.Necto.Api.CustomPages;

/// <summary>
/// Writes the answers of the Pages routes and the page stores, in camel case whatever the server's own API options
/// are, so a page author and the Pages tool see the same shape on every server.
/// </summary>
internal static class PageJson
{
    private static readonly JsonSerializerOptions Options = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    /// <summary>
    /// Serializes an answer in camel case, leaving out empty values.
    /// </summary>
    /// <param name="value">The answer.</param>
    /// <returns>The JSON response.</returns>
    public static ContentResult Content(object value)
        => new() { Content = JsonSerializer.Serialize(value, Options), ContentType = "application/json; charset=utf-8" };

    /// <summary>
    /// Keeps an answer out of every cache, since store records change often and are often gated, and stops the
    /// browser guessing its type.
    /// </summary>
    /// <param name="response">The response to mark.</param>
    public static void NoStore(HttpResponse response)
    {
        ArgumentNullException.ThrowIfNull(response);
        response.Headers.CacheControl = "no-store";
        response.Headers.XContentTypeOptions = "nosniff";
    }
}
