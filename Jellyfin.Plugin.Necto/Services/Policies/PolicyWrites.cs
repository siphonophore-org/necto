using System;
using System.Threading;
using System.Threading.Tasks;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Users;

namespace Jellyfin.Plugin.Necto.Services.Policies;

/// <summary>
/// Changes users' policies one at a time. Jellyfin takes a whole policy, so two changes made at once from the same
/// copy would undo each other.
/// </summary>
public static class PolicyWrites
{
    private static readonly SemaphoreSlim Writing = new(1, 1);

    /// <summary>
    /// Changes a user's policy as it is stored now.
    /// </summary>
    /// <param name="userManager">Reads and writes the policy.</param>
    /// <param name="userId">The user.</param>
    /// <param name="change">Changes the policy in place, and gives <c>false</c> when nothing needs to be written.</param>
    /// <param name="cancellationToken">Stops the wait for another change.</param>
    /// <returns><c>true</c> when the policy was written, <c>false</c> when it needed no change or the user is gone.</returns>
    public static Task<bool> ChangeAsync(IUserManager userManager, Guid userId, Func<UserPolicy, bool> change, CancellationToken cancellationToken = default)
        => ChangeAsync(userManager, userId, change, null, cancellationToken);

    /// <summary>
    /// Changes a user's policy as it is stored now, and records the change before any other is made.
    /// </summary>
    /// <param name="userManager">Reads and writes the policy.</param>
    /// <param name="userId">The user.</param>
    /// <param name="change">Changes the policy in place, and gives <c>false</c> when nothing needs to be written.</param>
    /// <param name="written">Runs once the policy is written, or <c>null</c>.</param>
    /// <param name="cancellationToken">Stops the wait for another change.</param>
    /// <returns><c>true</c> when the policy was written, <c>false</c> when it needed no change or the user is gone.</returns>
    public static async Task<bool> ChangeAsync(IUserManager userManager, Guid userId, Func<UserPolicy, bool> change, Action? written, CancellationToken cancellationToken)
    {
        ArgumentNullException.ThrowIfNull(userManager);
        ArgumentNullException.ThrowIfNull(change);
        await Writing.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            if (userManager.GetUserById(userId) is not { } user)
            {
                return false;
            }

            var policy = userManager.GetUserDto(user, string.Empty).Policy;
            if (!change(policy))
            {
                return false;
            }

            await userManager.UpdatePolicyAsync(userId, policy).ConfigureAwait(false);
            written?.Invoke();
            return true;
        }
        finally
        {
            Writing.Release();
        }
    }
}
