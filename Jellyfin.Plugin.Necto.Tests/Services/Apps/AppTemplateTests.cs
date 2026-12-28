using System.IO;
using System.Linq;
using System.Runtime.CompilerServices;
using System.Text.Json.Nodes;
using Jellyfin.Plugin.Necto.Services.Apps;
using Xunit;

namespace Jellyfin.Plugin.Necto.Tests.Services.Apps;

/// <summary>
/// Tests for <see cref="AppTemplate"/>, with the examples the page's own reader is tested with too.
/// </summary>
public class AppTemplateTests
{
    private static readonly JsonNode _examples = Examples();

    private static JsonNode Examples([CallerFilePath] string here = "")
        => JsonNode.Parse(File.ReadAllText(Path.Combine(Path.GetDirectoryName(here)!, "..", "..", "app-templates.json")))!;

    /// <summary>
    /// What: Fills in each example text.
    /// True: Every text comes out as the shared list says.
    /// False: The server reads a field in another way than the page.
    /// </summary>
    [Fact]
    public void EveryExampleTextIsFilledIn()
        => Assert.All(_examples["fills"]!.AsArray(), e => Assert.Equal((e![0]!.GetValue<string>(), e[1]!.GetValue<string>()), (e[0]!.GetValue<string>(), AppTemplate.Fill(e[0]!.GetValue<string>(), _examples["scope"]))));

    /// <summary>
    /// What: Reads each example value.
    /// True: Numbers, lists, and switches keep their kind.
    /// False: A service gets a text where it needs a number.
    /// </summary>
    [Fact]
    public void AValueKeepsItsKind()
        => Assert.All(_examples["values"]!.AsArray(), e => Assert.Equal(e![1]?.ToJsonString(), AppTemplate.Value(e[0]!.GetValue<string>(), _examples["scope"])?.ToJsonString()));

    /// <summary>
    /// What: Tests each example condition.
    /// True: Each holds or not as the shared list says.
    /// False: A button shows for a row it does not belong on.
    /// </summary>
    [Fact]
    public void EveryExampleConditionHoldsOrNot()
        => Assert.All(_examples["tests"]!.AsArray(), e => Assert.Equal((e![0]!.GetValue<string>(), e[1]!.GetValue<bool>()), (e[0]!.GetValue<string>(), AppTemplate.Test(e[0]!.GetValue<string>(), _examples["scope"]))));

    /// <summary>
    /// What: Fills in a JSON body with a value that looks like JSON.
    /// True: The value stays one text, a missing one takes its name along, and a fixed null stays.
    /// False: What a viewer enters could change the rest of the body.
    /// </summary>
    [Fact]
    public void AValueNeverLeavesItsPlaceInABody()
    {
        var body = JsonNode.Parse("""{"method":"add","args":{"link":"{link}","dir":"/a","ids":["{id}"],"gone":"{gone}","fixed":null}}""");
        var scope = new JsonObject { ["link"] = "\",\"method\":\"remove", ["id"] = 3 };
        Assert.Equal("""{"method":"add","args":{"link":"\u0022,\u0022method\u0022:\u0022remove","dir":"/a","ids":[3],"fixed":null}}""", AppTemplate.Body(body, scope)!.ToJsonString());
    }
}
