using System;
using System.Diagnostics.CodeAnalysis;
using System.IO;
using System.Linq;
using System.Threading;
using System.Threading.Tasks;
using Jellyfin.Data;
using Jellyfin.Database.Implementations.Entities;
using Jellyfin.Database.Implementations.Enums;
using Jellyfin.Plugin.Necto.Configuration.Scripts;
using MediaBrowser.Controller.Entities;
using MediaBrowser.Controller.Library;
using MediaBrowser.Model.Entities;
using MediaBrowser.Model.Session;
using Siphonophore.Stolon;

namespace Jellyfin.Plugin.Necto.Services.Scripts;

/// <summary>
/// The steps that act on the server itself: sessions, the event's item and user, collections, and libraries.
/// </summary>
public partial class OperationExecutor
{
    private static readonly SemaphoreSlim AppendLock = new(1, 1);

    private async Task<OperationResult> PausePlaybackAsync(RunState state, CancellationToken cancellationToken)
    {
        if (string.IsNullOrEmpty(state.Context.SessionId))
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoSessionToPause));
        }

        var request = new PlaystateRequest { Command = PlaystateCommand.Pause };
        await _sessionManager.SendPlaystateCommand(null, state.Context.SessionId, request, cancellationToken).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepPaused, Describe(state)));
    }

    private OperationResult SetPlayed(RunState state, bool played)
    {
        if (!TryUserAndItem(state, out var user, out var item, out var skipped))
        {
            return skipped;
        }

        if (played)
        {
            item.MarkPlayed(user, DateTime.UtcNow, resetPosition: true);
        }
        else
        {
            item.MarkUnplayed(user);
        }

        return Result(OperationStatus.Succeeded, played ? Text(TranslationKeys.ScriptsStepMarkedPlayed, item.Name, user.Username) : Text(TranslationKeys.ScriptsStepMarkedUnplayed, item.Name, user.Username));
    }

    private OperationResult SetFavorite(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        if (!TryUserAndItem(state, out var user, out var item, out var skipped))
        {
            return skipped;
        }

        var data = _userDataManager.GetUserData(user, item);
        if (data is null)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepUserDataUnreadable, user.Username, item.Name));
        }

        if (data.IsFavorite == op.Favorite)
        {
            return Result(OperationStatus.Succeeded, op.Favorite ? Text(TranslationKeys.ScriptsStepAlreadyFavorite, item.Name, user.Username) : Text(TranslationKeys.ScriptsStepAlreadyNotFavorite, item.Name, user.Username));
        }

        data.IsFavorite = op.Favorite;
        _userDataManager.SaveUserData(user, item, data, UserDataSaveReason.UpdateUserRating, cancellationToken);
        return Result(OperationStatus.Succeeded, op.Favorite ? Text(TranslationKeys.ScriptsStepFavoriteAdded, item.Name, user.Username) : Text(TranslationKeys.ScriptsStepFavoriteRemoved, item.Name, user.Username));
    }

    private async Task<OperationResult> ChangeTagAsync(ScriptOperation op, RunState state, bool add, CancellationToken cancellationToken)
    {
        if (!TryItem(state, out var item, out var skipped))
        {
            return skipped;
        }

        var tag = Placeholders.Fill(op.Tag, state.Variables).Trim();
        if (tag.Length == 0)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepTagEmpty));
        }

        var tags = item.Tags ?? Array.Empty<string>();
        var has = tags.Contains(tag, StringComparer.OrdinalIgnoreCase);

        // Saving an unchanged item would still raise Item updated, so a no-op is not saved.
        if (has == add)
        {
            return Result(OperationStatus.Succeeded, add ? Text(TranslationKeys.ScriptsStepTagAlreadyThere, item.Name, tag) : Text(TranslationKeys.ScriptsStepTagAlreadyGone, item.Name, tag));
        }

        item.Tags = add ? tags.Append(tag).ToArray() : tags.Where(t => !string.Equals(t, tag, StringComparison.OrdinalIgnoreCase)).ToArray();
        await _libraryManager.UpdateItemAsync(item, item.GetParent(), ItemUpdateType.MetadataEdit, cancellationToken).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, add ? Text(TranslationKeys.ScriptsStepTagAdded, tag, item.Name) : Text(TranslationKeys.ScriptsStepTagRemoved, tag, item.Name));
    }

    private async Task<OperationResult> ChangeCollectionAsync(ScriptOperation op, RunState state, bool add)
    {
        if (!TryItem(state, out var item, out var skipped))
        {
            return skipped;
        }

        if (!Guid.TryParse(op.CollectionId, out var collectionId) || _libraryManager.GetItemById(collectionId) is not { } collection)
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepCollectionMissing));
        }

        if (add)
        {
            await _collectionManager.AddToCollectionAsync(collectionId, new[] { item.Id }).ConfigureAwait(false);
        }
        else
        {
            await _collectionManager.RemoveFromCollectionAsync(collectionId, new[] { item.Id }).ConfigureAwait(false);
        }

        return Result(OperationStatus.Succeeded, add ? Text(TranslationKeys.ScriptsStepCollectionAdded, item.Name, collection.Name) : Text(TranslationKeys.ScriptsStepCollectionRemoved, item.Name, collection.Name));
    }

    private async Task<OperationResult> SetUserDisabledAsync(ScriptOperation op, RunState state)
    {
        if (!TryUser(state, out var user, out var skipped))
        {
            return skipped;
        }

        // A script must never be able to lock every administrator out of the server.
        if (op.Disable && user.HasPermission(PermissionKind.IsAdministrator))
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepAdminNotDisabled, user.Username));
        }

        if (user.HasPermission(PermissionKind.IsDisabled) == op.Disable)
        {
            return Result(OperationStatus.Succeeded, op.Disable ? Text(TranslationKeys.ScriptsStepAlreadyDisabled, user.Username) : Text(TranslationKeys.ScriptsStepAlreadyEnabled, user.Username));
        }

        user.SetPermission(PermissionKind.IsDisabled, op.Disable);
        await _userManager.UpdateUserAsync(user).ConfigureAwait(false);

        // A disabled user's devices stay signed in until their sign-ins are revoked.
        if (op.Disable)
        {
            await _sessionManager.RevokeUserTokens(user.Id, null).ConfigureAwait(false);
        }

        return Result(OperationStatus.Succeeded, op.Disable ? Text(TranslationKeys.ScriptsStepUserDisabled, user.Username) : Text(TranslationKeys.ScriptsStepUserEnabled, user.Username));
    }

    private async Task<OperationResult> SignOutUserAsync(RunState state)
    {
        if (!TryUser(state, out var user, out var skipped))
        {
            return skipped;
        }

        if (user.HasPermission(PermissionKind.IsAdministrator))
        {
            return Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepAdminNotSignedOut, user.Username));
        }

        await _sessionManager.RevokeUserTokens(user.Id, null).ConfigureAwait(false);
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepSignedOut, user.Username));
    }

    private OperationResult ScanLibraries()
    {
        _libraryManager.QueueLibraryScan();
        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepScanQueued));
    }

    [SuppressMessage("Security", "CA3003:Review code for file path injection vulnerabilities", Justification = "The path is one an administrator configured; event values never reach it.")]
    private async Task<OperationResult> AppendToFileAsync(ScriptOperation op, RunState state, CancellationToken cancellationToken)
    {
        var path = (op.FilePath ?? string.Empty).Trim();
        var folder = Path.GetDirectoryName(path);
        if (!Path.IsPathRooted(path) || string.IsNullOrEmpty(folder) || !Directory.Exists(folder))
        {
            return Result(OperationStatus.Failed, Text(TranslationKeys.ScriptsStepFolderMissing, path));
        }

        // Runs at once may append to the same file, which Windows refuses while another write holds it open.
        var line = Placeholders.Fill(op.Text, state.Variables);
        await AppendLock.WaitAsync(cancellationToken).ConfigureAwait(false);
        try
        {
            await File.AppendAllTextAsync(path, line + Environment.NewLine, cancellationToken).ConfigureAwait(false);
        }
        finally
        {
            AppendLock.Release();
        }

        return Result(OperationStatus.Succeeded, Text(TranslationKeys.ScriptsStepAppended, path));
    }

    private bool IsAdministrator(Guid userId)
        => userId != Guid.Empty && _userManager.GetUserById(userId) is { } user && user.HasPermission(PermissionKind.IsAdministrator);

    private bool TryItem(RunState state, out BaseItem item, out OperationResult skipped)
    {
        item = null!;
        skipped = null!;
        if (state.Context.ItemId is not { } itemId)
        {
            skipped = Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoItem));
            return false;
        }

        if (_libraryManager.GetItemById(itemId) is not { } found)
        {
            skipped = Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepItemGone));
            return false;
        }

        item = found;
        return true;
    }

    private bool TryUser(RunState state, out User user, out OperationResult skipped)
    {
        user = null!;
        skipped = null!;
        var found = state.Context.UserIds.Select(_userManager.GetUserById).FirstOrDefault(u => u is not null);
        if (found is null)
        {
            skipped = Result(OperationStatus.Skipped, Text(TranslationKeys.ScriptsStepNoUser));
            return false;
        }

        user = found;
        return true;
    }

    private bool TryUserAndItem(RunState state, out User user, out BaseItem item, out OperationResult skipped)
    {
        item = null!;
        return TryUser(state, out user, out skipped) && TryItem(state, out item, out skipped);
    }
}
