# ServGo print relay

A tiny local service that lets the ServGo web app print to **network (LAN) thermal printers**.
Browsers cannot open raw TCP connections, so the app sends the ESC/POS bytes to this relay on
`http://127.0.0.1:9312`, which forwards them to the printer on port 9100.

USB printers on a **desktop** can print straight from Chrome or Edge through Web Serial (no relay).
To print a USB printer from **phones/tablets**, plug it into the hub PC, set the printer’s hub USB
device path in ServGo (or `SERVGO_HUB_USB_PATH` on the hub), and run the relay in hub mode.

## When you need it

| Printer connection (Settings → Branches → Printers) | Relay needed?          |
| --------------------------------------------------- | ---------------------- |
| USB                                                 | No (Chrome/Edge only)  |
| Network (IP address)                                | Yes, on every till PC  |
| Network, printing from phones / tablets             | One **print hub** per branch |

Install it on **each computer that prints** to a network printer (each till, the back-office PC
that prints labels, and so on). Phones and tablets can't run the relay; they need a print hub
(see [Print hub mode](#print-hub-mode-phones-and-tablets)).

## Requirements

- Node.js 18 or newer ([download the LTS](https://nodejs.org)).
- The printer has a fixed IP address on the same network (set a DHCP reservation on the router).
- Chrome or Edge is recommended. Safari blocks requests from an HTTPS site to `127.0.0.1`.

## Install

Copy the whole `servgo-print-relay` folder to the computer, then:

**Windows**: double-click `install\windows\install.cmd`. It registers a scheduled task named
"ServGo Print Relay" that starts at logon **with no console window** (closing the installer
window does not stop the relay) and restarts if it stops. Logs:
`%LOCALAPPDATA%\ServGoPrintRelay\relay.log`.

**macOS**:

```bash
cd servgo-print-relay/install/macos
chmod +x install.sh uninstall.sh
./install.sh
```

Runs as a launchd agent (`app.servgo.print-relay`). Logs: `~/Library/Logs/servgo-print-relay.log`.

**Linux** (systemd):

```bash
cd servgo-print-relay/install/linux
chmod +x install.sh uninstall.sh
./install.sh
```

Runs as a systemd user service. Logs: `journalctl --user -u servgo-print-relay -f`.

Each installer prints "ServGo print relay is running" when it works. Check by opening
<http://127.0.0.1:9312/health> in the browser; it should show `{"ok":true,...}`.

### Options

All installers accept a port and an origin allowlist:

- Windows: `install.cmd -Port 9400 -AllowedOrigins "https://excelite.app,https://shop.example.com"`
- macOS / Linux: `./install.sh 9400 "https://excelite.app,https://shop.example.com"`

If you change the port, set the same relay URL on that computer in
**Settings → Branches → (branch) → Printers → Relay URL** (stored per browser).

Setting allowed origins is recommended in production. It limits which websites can use the relay.
Include every domain staff use to open ServGo (root domain and tenant subdomains or custom domains).

## Print hub mode (phones and tablets)

Hub mode prints **network** jobs over TCP and **USB** jobs to a local device path on this machine
(`COM3`, `/dev/usb/lp0`, …). Optional env: `SERVGO_HUB_USB_PATH` as a fallback when the job has no
`usbPath`.

A print hub is the same relay, installed on one always-on computer at the branch (a till PC, a
back-office PC, a mini PC or a Raspberry Pi). Phones and tablets send print jobs to the ServGo
server; the hub fetches them every few seconds and prints them on the branch's network printers.

The server keeps the print queue in Upstash Redis, so hub polling never wakes the database. Print
hubs are only available when the server has `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` (or the Vercel Marketplace `KV_REST_API_URL` / `KV_REST_API_TOKEN`) set.
Without them, the Print hub section says so and the hub logs "server print queue unavailable".

```
Phone / tablet  →  ServGo server (print queue)  →  print hub  →  LAN printer :9100
```

Setup:

1. In ServGo: **Branches → (branch) → Thermal printers → Print hub → Add print hub**. Name it,
   then copy the token. It is shown only once.
2. On the hub computer, install with the server URL and token (the dialog shows these commands
   already filled in):
   - Windows: `install\windows\install.cmd -ServerUrl https://excelite.app -HubToken sgph_...`
   - macOS: `SERVGO_URL=https://excelite.app SERVGO_HUB_TOKEN=sgph_... ./install/macos/install.sh`
   - Linux / Raspberry Pi: `SERVGO_URL=https://excelite.app SERVGO_HUB_TOKEN=sgph_... ./install/linux/install.sh`
3. Within a few seconds the hub shows **Online** in ServGo.
4. On a phone, open a receipt and tap **Thermal print**. The tooltip says "via the branch print hub".

How devices choose (setting **Network printers on this device print through**, saved per browser):

- **Automatic** (default): phones and tablets use the hub; computers use their own relay and fall
  back to the hub if the relay is offline.
- **Print relay on this computer** / **Branch print hub**: force one path.

Behaviour:

- How often the hub checks for jobs: every 0.5 s while printing, every 1.5 s for 2 minutes after a
  job, every 5 s while the business is open, and every 60 s outside the business hours set in
  ServGo. A job sent while the business is closed can take up to a minute to print.
- The hub must be on and online. Printing from a phone shows an error if no hub has checked in for
  90 seconds.
- Jobs print in order. A job that fails (printer off, paper jam) is retried after 5 s and again
  after 10 s (3 attempts in total), and jobs not printed within 5 minutes are dropped so receipts
  never print long after the sale.
- Two hubs at one branch are fine: each job is printed by exactly one of them.
- The hub only prints to the IP address saved for the printer in ServGo, and only to private
  network addresses.
- Removing the hub in ServGo revokes its token immediately; the hub logs "token rejected".
- Suspending the organization pauses the hub; it logs "organization is suspended" and checks again
  every 5 minutes.
- Hub mode needs internet on the hub computer. The local relay on `127.0.0.1:9312` keeps working
  for that computer as before.

Hub logs show lines like `[hub] connected as "Back office PC"` and one line per printed job.

## Uninstall

- Windows: `install\windows\uninstall.cmd`
- macOS: `install/macos/uninstall.sh`
- Linux: `install/linux/uninstall.sh`

## Run manually (testing)

```bash
node server.mjs
# PRINT_RELAY_PORT=9312 PRINT_RELAY_HOST=127.0.0.1 PRINT_RELAY_ALLOWED_ORIGINS=https://excelite.app
# Hub mode: SERVGO_URL=https://excelite.app SERVGO_HUB_TOKEN=sgph_... node server.mjs
```

## API

| Method | Path                         | Purpose                                                  |
| ------ | ---------------------------- | -------------------------------------------------------- |
| GET    | `/health`                    | `{ ok, name, version }`                                  |
| GET    | `/probe?host=IP&port=9100`   | TCP reachability check (3 s timeout)                     |
| POST   | `/print`                     | Body `{ host, port, dataBase64 }`; sends bytes (8 s timeout) |

Errors return a JSON `{ ok: false, error }` with status 502.

## Security

- Listens on `127.0.0.1` only, so other machines cannot use it.
- Only forwards to private network addresses (10.x, 172.16–31.x, 192.168.x, link-local) or
  hostnames such as `printer.local` that resolve to one. Public internet addresses are refused.
- Answers browser private-network preflights (`Access-Control-Allow-Private-Network: true`).
- Job size is capped at 2 MB.

## Hardware test checklist

1. Print the printer's self-test page (hold FEED while powering on) and note its IP address.
2. From the till PC, `ping <printer-ip>` succeeds.
3. <http://127.0.0.1:9312/health> shows `ok: true`.
4. In ServGo, add the printer under **Settings → Branches → (branch) → Printers**:
   connection Network, IP, port 9100, the right paper width (58 / 76 / 80 mm) and role.
5. Click **Check connection**; it should report the printer is reachable.
6. Click **Test print**: the sample receipt has the right width, no garbled characters, and cuts.
7. Make a POS sale and click **Thermal print** on the receipt. Try the auto-print switch.
8. Reprint from Orders → order details → receipt.
9. For label printers, print a product label from Menu with 2 copies. The barcode scans with
   the POS scanner.
10. Unplug the printer's network cable and print: ServGo shows an error instead of hanging.
11. Reboot the PC and confirm the relay starts on its own (step 3).
12. Print hub: add a hub, install it, and confirm it shows Online. On a phone on any network,
    print a receipt and a label. Then switch the hub computer off: within 90 seconds the phone shows
    "The branch print hub is offline".

For USB printers, skip the relay steps: click **Connect USB printer** once in Chrome/Edge,
choose the printer's serial port, then run steps 6 to 9.

## Troubleshooting

- **"Print relay is offline"**: the relay is not running on this computer. Re-run the installer or
  check the log. On Windows, if an old install left a black console and closing it killed the
  relay, re-run `install.cmd` so it uses the hidden launcher.
- **"Cannot reach printer"**: wrong IP, printer off, or a different network/VLAN. Run
  `ping` and check the printer's self-test page.
- **"Port 9312 is already in use"**: the relay is already running, or another program uses the
  port. Install with a different port and update the Relay URL.
- **Hub shows Offline**: the hub computer is off, asleep, or has no internet. Check its log for
  `[hub] cannot reach ...`. Disable sleep on the hub computer.
- **Hub log says "token rejected"**: the hub was removed in ServGo. Add a new hub and reinstall with
  the new token.
- **Phone says "Set up a branch print hub"**: the branch has network printers but no hub yet.
- **Hub log says "server print queue unavailable"**: the server has no Upstash Redis configured.
  Add it (see Print hub mode) and redeploy; the hub reconnects on its own.
- **Currency shows as `GHC` / `N` / `EUR`**: expected. Most thermal fonts lack ₵, ₦ and €, so
  ServGo prints ASCII equivalents.
