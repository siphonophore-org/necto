using Jellyfin.Plugin.Necto.Api.CustomPages;
using Microsoft.AspNetCore.Http;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Api.CustomPages;

/// <summary>
/// The Pages routes and the page stores answer in one JSON shape, kept out of every cache.
/// </summary>
public class PageJsonTests
{
    /// <summary>
    /// An answer is camel cased JSON with empty values left out.
    /// True: a page author and the Pages tool read the same shape whatever the server's API options are.
    /// False: a server set to Pascal case would break every page that reads a store.
    /// </summary>
    [Fact]
    public void Content_WritesCamelCaseWithoutNulls()
    {
        var result = PageJson.Content(new { RecordCount = 3, Label = (string?)null });

        Assert.Equal("{\"recordCount\":3}", result.Content);
        Assert.Equal("application/json; charset=utf-8", result.ContentType);
    }

    /// <summary>
    /// An answer is marked no-store and nosniff.
    /// True: no shared cache holds a gated record, and no browser guesses its type.
    /// False: a cache in front of the server could hand one viewer's records to another.
    /// </summary>
    [Fact]
    public void NoStore_MarksTheResponse()
    {
        var context = new DefaultHttpContext();

        PageJson.NoStore(context.Response);

        Assert.Equal("no-store", context.Response.Headers.CacheControl.ToString());
        Assert.Equal("nosniff", context.Response.Headers.XContentTypeOptions.ToString());
    }
}
