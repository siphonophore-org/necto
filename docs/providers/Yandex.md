# Yandex PDD

!!! warning "Retired API"
    Yandex retired the PDD (Pochta dlya domena) API this provider talks to, and `pddimp.yandex.ru`
    serves no valid TLS certificate for its own name, so updates are expected to fail. Move the domain's
    DNS to another supported provider.

Open a record on the **DDNS** page, or select **Add record**, set **Provider** to **Yandex PDD**, then fill in:

- **FQDN**: the fully qualified host to match.
- **Domain**: your Yandex domain. It is used to list the domain's records.
- **PDD token**: your Yandex PDD API token.
- **Server override**: leave blank to use Yandex PDD's own server.

_Ported from ddclient's `nic_yandex_update`._
