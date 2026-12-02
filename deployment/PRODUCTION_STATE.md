# Production State

What actually runs in production, as read from the server on 2 December 2026. The other guides in this folder describe the scripted deployment; the live server was set up by hand and differs from them in the ways listed under [Differences from the repo](#differences-from-the-repo).

## Server

| | |
|---|---|
| URL | https://adventy.ru/ |
| IP | `72.56.12.63` (Timeweb Cloud, Moscow). The old address `81.17.154.37` is dead. |
| DNS | `adventy.ru` and `www.adventy.ru` both point to `72.56.12.63`. No IPv6 record. Nameservers are Timeweb's. |
| OS | Ubuntu 26.04 LTS, 4 GB RAM |
| SSH | `root@72.56.12.63`, key or password |
| Firewall | none (`ufw` inactive, empty iptables) |

## Application

- Deployed to `/opt/adventy-net10` from a manually uploaded build. The server has no git checkout and nothing deploys automatically.
- Runs on the .NET 10 runtime (`Microsoft.AspNetCore.App 10.0.15`), although the project files in this repo target `net9.0`.
- systemd unit `adventy.service`: runs as `www-data`, `dotnet /opt/adventy-net10/Api.dll --urls http://127.0.0.1:5000`, `ASPNETCORE_ENVIRONMENT=Production`, restarts on failure.
- Kestrel serves both the API and the static frontend from `/opt/adventy-net10/wwwroot`.

```bash
systemctl status adventy
journalctl -u adventy --since "1 hour ago"
```

## nginx

nginx 1.28 terminates TLS and proxies everything to Kestrel. The site file is `/etc/nginx/sites-available/adventy`:

```nginx
server {
    server_name adventy.ru www.adventy.ru 72.56.12.63;

    http2 on;

    location /assets/ {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        add_header Cache-Control "public, max-age=31536000, immutable";
    }

    location / {
        proxy_pass http://127.0.0.1:5000;
        proxy_set_header Host $host;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }

    listen 443 ssl; # managed by Certbot
    ssl_certificate /etc/letsencrypt/live/adventy.ru/fullchain.pem; # managed by Certbot
    ssl_certificate_key /etc/letsencrypt/live/adventy.ru/privkey.pem; # managed by Certbot
    include /etc/letsencrypt/options-ssl-nginx.conf; # managed by Certbot
    ssl_dhparam /etc/letsencrypt/ssl-dhparams.pem; # managed by Certbot
}
server {
    if ($host = adventy.ru) {
        return 301 https://$host$request_uri;
    } # managed by Certbot

    listen 80;
    server_name adventy.ru www.adventy.ru 72.56.12.63;
    return 404; # managed by Certbot
}
```

**Keep `http2 on;`.** Without it iPhones on some networks cannot load the page; see [TROUBLESHOOTING.md](TROUBLESHOOTING.md#iphone-page-freezes-halfway-through-loading).

The `/assets/` cache header is safe because Vite puts a content hash in every asset filename. `index.html` is served with `Cache-Control: no-store`, so a new build is picked up immediately.

Logs are in `/var/log/nginx/` (`access.log`, `error.log`, default combined format, rotated daily).

## Certificate

Let's Encrypt via certbot, renewed by `certbot.timer`. The certificate covers **`adventy.ru` only**.

## Known gaps

- **`www.adventy.ru` does not work.** HTTPS fails with a certificate mismatch and HTTP returns 404. Fix: `certbot --nginx --expand -d adventy.ru -d www.adventy.ru`, then check that the port 80 block redirects `www` too.
- **Assets are not compressed.** `gzip on` is set without `gzip_types`, so only HTML is gzipped. JS and CSS go out at full size.
- **No touch icons.** `/apple-touch-icon.png`, `/apple-touch-icon-precomposed.png` and `/favicon.ico` return 404.
- **ECN is still negotiated** (`net.ipv4.tcp_ecn = 2`). iPhones are the only clients that request it. Untested lead for the iPhone freeze; see the troubleshooting entry.
- **Day numbers on closed shutters are not drawn in WebKit** (Safari), while Chrome shows them. Cause not isolated yet.

## Differences from the repo

| Repo | Production |
|---|---|
| [nginx/adventy.conf](../nginx/adventy.conf) serves static files from `/opt/adventy/wwwroot` | nginx proxies everything, Kestrel serves static files |
| Scripts and unit file use `/opt/adventy` | App lives in `/opt/adventy-net10` |
| Projects target `net9.0` | Runtime is .NET 10 |
| `deploy-app.sh` builds on the server | Build is uploaded by hand |

The deployed frontend bundle also contains changes that are not in this repository (the server-time meta tag in `index.html` and the trimming of fractional seconds before `Date.parse` in the clock hook).

## Rollback of the 2 December nginx change

The config from before HTTP/2 and asset caching were enabled is kept on the server:

```bash
cp /root/adventy.nginx.bak-20261202-124742 /etc/nginx/sites-available/adventy
nginx -t && systemctl reload nginx
```
