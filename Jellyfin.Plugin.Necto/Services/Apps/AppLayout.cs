using System.Collections.Generic;

namespace Jellyfin.Plugin.Necto.Services.Apps;

/// <summary>
/// What an app's page reads to draw itself.
/// </summary>
/// <param name="Name">The app's name.</param>
/// <param name="Color">Its accent color.</param>
/// <param name="Screens">Its screens.</param>
/// <param name="Components">The components its screens show.</param>
/// <param name="Buttons">How the buttons on an item's page look.</param>
/// <param name="PlayerArt">The shape the player shows a cover in.</param>
/// <param name="Player">What its players offer.</param>
/// <param name="Style">How it looks.</param>
/// <param name="Symbols">The paths of the Material icons on its tabs and in its components, by name.</param>
public sealed record AppLayout(string Name, string Color, IReadOnlyList<AppScreen> Screens, IReadOnlyList<AppComponent> Components, IReadOnlyList<AppButton> Buttons, CardShape PlayerArt, AppPlayer Player, AppStyle Style, IReadOnlyDictionary<string, string> Symbols);
