using System;
using System.Net.Mime;
using Jellyfin.Plugin.Necto.Configuration;
using Jellyfin.Plugin.Necto.Services.Configuration;
using Jellyfin.Plugin.Necto.Services.Groups;
using Jellyfin.Plugin.Necto.Services.Invites;
using MediaBrowser.Controller.Library;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.Mvc.Filters;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Api.Invites;

/// <summary>
/// The routes of a member's own invites, for any signed in user. What a member may do comes from their groups.
/// </summary>
[ApiController]
[Authorize]
[Route("Invites/Mine")]
[Produces(MediaTypeNames.Application.Json)]
public class MemberInvitesController : ControllerBase, IActionFilter
{
    private readonly InviteService _invites;
    private readonly PermissionService _permissions;
    private readonly IConfigurationStore _store;
    private readonly IUserManager _userManager;

    /// <summary>
    /// Initializes a new instance of the <see cref="MemberInvitesController"/> class.
    /// </summary>
    /// <param name="invites">Makes and deletes the member's invites.</param>
    /// <param name="permissions">Says what the member's groups allow.</param>
    /// <param name="store">Reads the invite settings.</param>
    /// <param name="userManager">Finds the caller.</param>
    public MemberInvitesController(InviteService invites, PermissionService permissions, IConfigurationStore store, IUserManager userManager)
    {
        _invites = invites ?? throw new ArgumentNullException(nameof(invites));
        _permissions = permissions ?? throw new ArgumentNullException(nameof(permissions));
        _store = store ?? throw new ArgumentNullException(nameof(store));
        _userManager = userManager ?? throw new ArgumentNullException(nameof(userManager));
    }

    /// <summary>Answers not found for every route while Invites is off.</summary>
    /// <param name="context">The action about to run.</param>
    [NonAction]
    public void OnActionExecuting(ActionExecutingContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        if (!ToolSwitches.IsOn(ToolSwitches.Invites))
        {
            context.Result = NotFound();
        }
    }

    /// <inheritdoc />
    [NonAction]
    public void OnActionExecuted(ActionExecutedContext context)
    {
    }

    /// <summary>
    /// Gives a signed in member their invites and what their groups let them do.
    /// </summary>
    /// <returns>The member's invites and limits.</returns>
    [HttpGet]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status403Forbidden)]
    public ActionResult<MemberInvitesView> Mine()
    {
        var userId = Caller.UserId(User);
        var user = _userManager.GetUserById(userId);
        if (user is null)
        {
            return Forbid();
        }

        var invites = _permissions.For(user).Invites;
        var linkBase = _store.Read(InvitesController.LinkBase);
        return Ok(new MemberInvitesView(invites.MayCreate, invites.MaxInvites, linkBase, _invites.SummariesOf(userId)));
    }

    /// <summary>
    /// Makes an invite for the signed in member, within what their groups allow. The invite always joins the group set
    /// for new users, and any group the request names is ignored.
    /// </summary>
    /// <param name="request">What it holds.</param>
    /// <returns>The invite, or 400 with the reason.</returns>
    [HttpPost]
    [ProducesResponseType(StatusCodes.Status200OK)]
    [ProducesResponseType(StatusCodes.Status400BadRequest)]
    public ActionResult<InviteSummary> CreateMine([FromBody] InviteRequest request)
    {
        if (request is null)
        {
            return BadRequest();
        }

        var (invite, error) = _invites.CreateForMember(Caller.UserId(User), request, StolonTranslations.RequestLanguage(Request));
        return error is null ? Ok(invite) : BadRequest(new ApiError(error));
    }

    /// <summary>
    /// Deletes one of the signed in member's invites.
    /// </summary>
    /// <param name="id">The invite.</param>
    /// <returns>204, or 404 when the member has no such invite.</returns>
    [HttpDelete("{id:guid}")]
    [ProducesResponseType(StatusCodes.Status204NoContent)]
    [ProducesResponseType(StatusCodes.Status404NotFound)]
    public ActionResult DeleteMine([FromRoute] Guid id)
    {
        var userId = Caller.UserId(User);
        return userId != Guid.Empty && _invites.Delete(id, userId) ? NoContent() : NotFound();
    }
}
