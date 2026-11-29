# Installation

Necto needs Jellyfin 12.4. Remove the plugins it brings together before you install it. See [Moving From the Old Plugins](index.md#moving-from-the-old-plugins).

## Add the Plugin Repository

1. Open Jellyfin and go to **Dashboard > Plugins > Repositories**.
2. Select **Add Repository**.
3. Enter this repository URL and select **Save**:

```
https://repo.siphonophore.org/stable
```

## Install the Plugin

1. Open the **Catalog** page in the Plugins section.
2. Find **Necto** and select **Install**.
3. Wait for the installation to complete.

## Restart Jellyfin

Restart Jellyfin completely and wait for it to start.

## Check It Works

Open **Necto** from the dashboard menu, or go to **Dashboard > Plugins > Necto**. The Necto page opens on its **Dashboard** tool. A fresh install has every tool off. Turn each one on in **Settings**.

Next: [Getting Started](GettingStarted.md).
