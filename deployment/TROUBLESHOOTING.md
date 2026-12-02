# Troubleshooting Deployment Issues

## .NET SDK Installation Issues

### Issue: "Couldn't find any package by regex 'dotnet-sdk-9.0'"

This error occurs when the .NET SDK 9.0 package is not available in the Microsoft package repository for your Ubuntu version.

#### Solution 1: Use the Updated Installation Script

The `install-dependencies.sh` script has been updated to automatically fall back to the official `dotnet-install` script if the package is not available. Simply run:

```bash
sudo ./deployment/install-dependencies.sh
```

#### Solution 2: Manual Installation Using dotnet-install Script

If the automated script still fails, install manually:

```bash
# Install prerequisites
sudo apt-get update
sudo apt-get install -y wget curl libicu-dev libssl-dev

# Download and run dotnet-install script
curl -sSL https://dot.net/v1/dotnet-install.sh | bash /dev/stdin \
    --version latest \
    --channel 9.0 \
    --install-dir /usr/share/dotnet

# Add to PATH
export PATH="/usr/share/dotnet:$PATH"

# Create symlink for system-wide access
sudo ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet

# Verify installation
dotnet --version
```

#### Solution 3: Install Specific .NET Version

If you need a specific version:

```bash
# List available versions
curl -sSL https://dot.net/v1/dotnet-install.sh | bash /dev/stdin --list-versions

# Install specific version (e.g., 9.0.100)
curl -sSL https://dot.net/v1/dotnet-install.sh | bash /dev/stdin \
    --version 9.0.100 \
    --install-dir /usr/share/dotnet
```

#### Solution 4: Check Ubuntu Version Compatibility

Some older Ubuntu versions may not have .NET 9.0 in the repository. Check your Ubuntu version:

```bash
lsb_release -a
```

For Ubuntu 20.04 or earlier, you may need to use the dotnet-install script method.

#### Solution 5: Verify Microsoft Repository

Ensure the Microsoft repository is properly configured:

```bash
# Check if repository is added
cat /etc/apt/sources.list.d/microsoft-prod.list

# If missing, add it manually
wget https://packages.microsoft.com/config/ubuntu/$(lsb_release -rs)/packages-microsoft-prod.deb
sudo dpkg -i packages-microsoft-prod.deb
sudo apt-get update

# Check available packages
apt-cache search dotnet-sdk
```

### Issue: "dotnet: command not found" After Installation

This means dotnet is installed but not in your PATH.

#### Solution:

```bash
# Add to current session
export PATH="/usr/share/dotnet:$PATH"

# Add permanently to ~/.bashrc or ~/.profile
echo 'export PATH="/usr/share/dotnet:$PATH"' >> ~/.bashrc
source ~/.bashrc

# Or create system-wide symlink
sudo ln -s /usr/share/dotnet/dotnet /usr/local/bin/dotnet
```

### Issue: Wrong .NET Version Installed

If a different version was installed than expected:

#### Check Installed Versions:

```bash
dotnet --list-sdks
dotnet --version
```

#### Install Additional SDK Version:

```bash
# Using apt (if available)
sudo apt-get install -y dotnet-sdk-9.0

# Or using dotnet-install script
curl -sSL https://dot.net/v1/dotnet-install.sh | bash /dev/stdin \
    --version latest \
    --channel 9.0
```

## Nginx Issues

### Issue: Nginx Configuration Test Fails

```bash
# Test configuration
sudo nginx -t

# Check error logs
sudo tail -f /var/log/nginx/error.log
```

Common fixes:
- Check file paths in configuration
- Ensure deployment directory exists
- Verify port 80/443 are not in use by another service

### Issue: 502 Bad Gateway

This usually means the .NET backend isn't running:

```bash
# Check if service is running
sudo systemctl status adventy.service

# Check backend directly
curl http://localhost:5000/api/Adventures

# View service logs
sudo journalctl -u adventy.service -n 50
```

## Build Issues

### Issue: Frontend Build Fails

```bash
# Clear node_modules and reinstall
cd src/Api/ClientApp
rm -rf node_modules package-lock.json
npm install
npm run build
```

### Issue: Backend Build Fails

```bash
# Restore packages
dotnet restore

# Clean and rebuild
dotnet clean
dotnet build --configuration Release

# Check for specific errors
dotnet build --verbosity detailed
```

## Service Issues

### Issue: Service Won't Start

```bash
# Check service status
sudo systemctl status adventy.service

# View detailed logs
sudo journalctl -u adventy.service -n 100 --no-pager

# Check file permissions
ls -la /opt/adventy
sudo chown -R www-data:www-data /opt/adventy
```

### Issue: Port Already in Use

```bash
# Check what's using port 5000
sudo netstat -tlnp | grep 5000
sudo lsof -i :5000

# Change port in service file
sudo nano /etc/systemd/system/adventy.service
# Update: ASPNETCORE_URLS=http://localhost:NEW_PORT
sudo systemctl daemon-reload
sudo systemctl restart adventy.service
```

## Client Issues

### iPhone: page freezes halfway through loading

**Symptom.** On iPhones (Safari 26 and 27, seen on both home Wi-Fi and mobile data) the page opens partly and then hangs: background but no windows, or a blank screen. Windows and Android clients on the same networks load fine. It is intermittent, and reloading usually does not help for a few minutes.

**Cause.** Something on the network path between the phone and the server silently drops the phone's connections. A packet capture on the server (2 December 2026) showed:

- The phone's first two TCP connections worked and delivered the HTML, one script and one image.
- Every further connection died during the TLS handshake. Packets disappeared in both directions and neither side sent a reset.
- Retries over the next few minutes died the same way, then the path recovered by itself.

With HTTP/1.1 Safari opens several parallel connections per page, so React and the CSS were requested on connections that never completed. Nothing was wrong in Safari, the app or the server. What exactly triggers the drops was not established.

**Fix.** HTTP/2 is enabled in nginx (`http2 on;`), so the whole page loads over a single connection. After the change the same phone loaded the full page from an empty cache, on the same mobile network, several times in a row. Do not remove `http2 on;`. Assets under `/assets/` are also cached for a year, so repeat visits need only the HTML.

**How to check if it comes back.**

```bash
# 1. Is HTTP/2 still on? Expect "ALPN protocol: h2".
openssl s_client -connect adventy.ru:443 -servername adventy.ru -alpn h2,http/1.1 </dev/null 2>/dev/null | grep ALPN

# 2. Did the phone get past the HTML? Open https://adventy.ru/?check=mytest on the phone, then on the server:
grep -a "check=mytest" /var/log/nginx/access.log   # find the phone's IP
grep -a "^<phone-ip> " /var/log/nginx/access.log | tail -30
# A healthy load shows the HTML, index-*.js, react-vendor-*.js, the CSS, images and /api/clock.
# A frozen load shows the HTML and little else.

# 3. Capture the handshakes while the phone loads the page (headers only):
timeout 300 tcpdump -i eth0 -s 100 -n -w /root/cap.pcap "tcp port 443"
tcpdump -n -r /root/cap.pcap "host <phone-ip>"
# Dead connections show the client's TLS hello, the server's reply, then server retransmissions with no answer.
```

**If it comes back with HTTP/2 on.** iPhones were the only clients negotiating ECN with the server. Turning it off is the next thing to try. It is reversible and was not needed so far:

```bash
sysctl -w net.ipv4.tcp_ecn=0     # back: sysctl -w net.ipv4.tcp_ecn=2
```

### `www.adventy.ru` shows a certificate warning

The certificate covers only `adventy.ru`. See "Known gaps" in [PRODUCTION_STATE.md](./PRODUCTION_STATE.md).

## Getting Help

If you continue to experience issues:

1. Check the logs:
   - Service logs: `sudo journalctl -u adventy.service`
   - Nginx logs: `sudo tail -f /var/log/nginx/adventy_error.log`
   - Application logs: Check `/opt/adventy` for log files

2. Verify all prerequisites:
   ```bash
   dotnet --version
   node --version
   npm --version
   nginx -v
   ```

3. Review the deployment documentation:
   - [DEPLOYMENT.md](./DEPLOYMENT.md)
   - [README.md](./README.md)

