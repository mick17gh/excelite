# ServGo thermal printing: installation and configuration guide

This guide is for the person setting up printing at a shop: the owner, a manager, or whoever
looks after the shop computers. It covers:

1. [Choosing a setup](#1-choose-your-setup)
2. [Preparing the printer](#2-prepare-the-printer)
3. [Adding the printer in ServGo](#3-add-the-printer-in-servgo)
4. [USB printers (no relay)](#4-usb-printers-no-install-needed)
5. [Installing the print relay on a till computer](#5-install-the-print-relay-on-a-till-computer)
6. [Setting up a print hub for phones and tablets](#6-set-up-a-print-hub-for-phones-and-tablets)
7. [Choosing how each device prints](#7-choose-how-each-device-prints)
8. [Printing day to day](#8-printing-day-to-day)
9. [Advanced options](#9-advanced-options)
10. [Updating, reinstalling and uninstalling](#10-update-reinstall-or-uninstall)
11. [Troubleshooting](#11-troubleshooting)
12. [Setup checklist](#12-setup-checklist)

---

## 1. Choose your setup

ServGo prints receipts, kitchen tickets and barcode labels on ESC/POS thermal printers (Epson,
Xprinter, Rongta, Star in ESC/POS mode and most generic 58/80 mm printers).

| How the printer is connected | Printing from | What you install |
| --- | --- | --- |
| **USB** cable to a computer | That computer, in Chrome or Edge | Nothing (use **Connect USB printer**) |
| **USB** cable to the **hub** computer | Phones and tablets | A **print hub**, plus the printer’s **hub USB device path** in ServGo (e.g. `COM3` or `/dev/usb/lp0`) |
| **Network** (Ethernet or Wi-Fi, has an IP address) | Till computers | The **print relay** on each till computer |
| **Network** | Phones and tablets | A **print hub**: the same relay, set up once per branch on an always-on computer |

- **Print relay:** a small background program. Web browsers aren't allowed to talk to a printer
  on the network directly, so ServGo hands the receipt to the relay on the same computer, and the
  relay sends it to the printer.
- **Print hub:** phones and tablets can't run the relay. Instead, they send the receipt to the
  ServGo server, and one always-on computer at the branch (the hub) collects it and prints it
  (over the LAN for network printers, or to a USB printer plugged into the hub PC).
  One hub serves every phone and tablet at that branch.

You can mix them: for example, a USB receipt printer on the hub PC used from phones, plus a
network label printer used from the back office.

> Without any of this, staff can still use the normal **Print** button (browser printing) on any
> device.

---

## 2. Prepare the printer

### Network printers

1. **Connect the printer** to the shop router or switch with a network cable (recommended), or to
   the Wi-Fi using the printer's own setup tool.
2. **Find its IP address.** Turn the printer off, hold the **FEED** button, and turn it on. It
   prints a self-test page showing the IP address, e.g. `192.168.1.50`.
3. **Give it a fixed address.** In the router, create a **DHCP reservation** (also called "static
   lease" or "address reservation") for the printer. Otherwise the address can change after a
   power cut and printing will stop.
4. **Check it's reachable** from a till computer. Open Command Prompt (Windows) or Terminal
   (macOS/Linux) and run `ping 192.168.1.50`. You should get replies.

The printer must be on the **same network** as the computers that print to it. Guest Wi-Fi and
separate VLANs usually block printers.

### USB printers

Connect the printer to the till computer and turn it on. On Windows, if the printer came with a
"virtual COM port" or USB-serial driver, install it. You don't need a Windows printer driver for
ServGo.

---

## 3. Add the printer in ServGo

You need permission to edit branches (Owner / Manager).

1. Go to **Branches**, open the branch, and find the **Thermal printers** card.
2. Click **Add printer** and fill in:

| Field | What to enter |
| --- | --- |
| **Name** | Something staff recognise, e.g. "Counter receipt", "Kitchen", "Label printer" |
| **Used for** | **Receipts**, **Kitchen**, **Receipts + kitchen**, or **Barcode labels** |
| **Paper width** | 58 mm, 76 mm or 80 mm. Check the paper roll; most counters use 80 mm |
| **Connection** | **Network (LAN / Wi-Fi)** or **USB** |
| **Copies** | How many copies per print (1–5) |
| **Printer IP** | Network only: the address from the self-test page, e.g. `192.168.1.50` |
| **Port** | Network only: almost always `9100` |
| **Default receipt printer** | Turn on for the main receipt printer at this branch |
| **Active** | Turn off to stop using a printer without deleting it |

3. Click **Save**.

Repeat for each printer at the branch.

---

## 4. USB printers

### On a computer (Chrome / Edge)

1. On the till computer, open ServGo in Chrome or Edge.
2. Go to **Branches → (branch) → Thermal printers**.
3. Click **Connect USB printer** and pick the printer's port in the list (often named "USB Serial",
   "CH340" or after the printer brand).
4. Click **Test print** on the printer. A sample receipt should print.

The browser remembers the printer, so you only do this once per computer. If you switch browsers
or clear site data, connect it again. Safari and phones cannot use this path.

### From phones and tablets (via print hub)

Plug the USB printer into the **hub computer** (section 6), then in ServGo edit the USB printer and
set **Hub USB device path** to the device on that hub PC:

| Hub OS | Typical path |
| --- | --- |
| Windows | `COM3` (check Device Manager → Ports). Many ESC/POS printers install as a virtual COM port. |
| Linux / Raspberry Pi | `/dev/usb/lp0` or `/dev/ttyUSB0` |
| macOS | Often `/dev/tty.usbserial-…` after installing the vendor’s USB-serial driver |

Without this path, phones will not be able to queue USB jobs to the hub. You can also set
`SERVGO_HUB_USB_PATH` on the hub install as a fallback for a single USB printer.

---

## 5. Install the print relay on a till computer

Do this on **every computer that prints to a network printer** (each till, the back-office PC
that prints labels, and so on).

### Before you start

- **Node.js 18 or newer.** Download the **LTS** version from [nodejs.org](https://nodejs.org) and
  install it with the default options. To check, run `node --version` in Command Prompt or
  Terminal; it should show `v18` or higher.
- **The relay files.** Get the `servgo-print-relay` folder (from your ServGo administrator, or the
  `tools/servgo-print-relay` folder of the ServGo project) and copy the **whole folder** to the
  computer, e.g. to the Desktop or `Documents`.
- **Browser:** use **Chrome or Edge** for ServGo on this computer. Safari blocks a secure website
  from talking to the relay.

### Windows

1. Open the `servgo-print-relay` folder, then `install`, then `windows`.
2. Double-click **`install.cmd`**.
3. A window opens and, after a few seconds, shows
   **"ServGo print relay … is running on http://127.0.0.1:9312"** in green.
4. Press any key to close the **installer** window — that is safe. The relay keeps running
   in the background with **no console window**.

The relay now starts by itself every time this Windows user logs in, and restarts if it stops.
You should **not** see a black Command Prompt left open after login; if you do, re-run this
installer (older installs started the relay in a visible console, and closing that console
stopped the relay).

- Installed to: `%LOCALAPPDATA%\ServGoPrintRelay`
- Log file: `%LOCALAPPDATA%\ServGoPrintRelay\relay.log`
- Shows in Task Scheduler as **"ServGo Print Relay"**

### macOS

1. Open **Terminal** (Applications → Utilities).
2. Go to the folder and run the installer. If the folder is on the Desktop:

   ```bash
   cd ~/Desktop/servgo-print-relay/install/macos
   chmod +x install.sh uninstall.sh
   ./install.sh
   ```

3. It should print **"ServGo print relay is running on http://127.0.0.1:9312"**.

The relay starts at login and restarts if it stops.

- Installed to: `~/Library/Application Support/ServGoPrintRelay`
- Log file: `~/Library/Logs/servgo-print-relay.log`

### Linux (including Raspberry Pi)

```bash
cd ~/servgo-print-relay/install/linux
chmod +x install.sh uninstall.sh
./install.sh
```

It should print **"ServGo print relay is running on http://127.0.0.1:9312"**. It runs as a
systemd user service, starts at boot (even without anyone logged in) and restarts if it stops.

- Installed to: `~/.local/share/servgo-print-relay`
- Logs: `journalctl --user -u servgo-print-relay -f`

### Check the relay

1. On the same computer, open <http://127.0.0.1:9312/health> in the browser. It should show
   something like `{"ok":true,"name":"servgo-print-relay","version":"1.2.0"}`.
2. In ServGo, go to **Branches → (branch) → Thermal printers**. Under **Print relay on this
   computer**, the badge should say **Relay connected**.
3. Next to the network printer, click **Check connection**, which should say the printer is
   reachable, then **Test print**.

---

## 6. Set up a print hub for phones and tablets

A print hub lets phones and tablets print to the branch's **network** printers and to a **USB**
printer plugged into the hub computer. You need **one hub per branch** (two is fine for backup).

### Requirements

- **Server:** the ServGo server must have the print queue (Upstash Redis) configured. If the
  Thermal printers card shows an amber notice saying print hubs need Upstash Redis, ask your
  ServGo administrator to set it up first.
- **Hub computer:** a computer at the branch that is **always on** during business hours and has
  internet: a till PC, back-office PC, mini PC or Raspberry Pi. For network printers it must be on
  the same LAN; for USB, plug the printer into this computer and set the hub USB device path.
- **Turn off sleep** on the hub computer. A sleeping computer can't print.
  - Windows: Settings → System → Power → Screen and sleep → "When plugged in, put my device to
    sleep after" → **Never**.
  - macOS: System Settings → Energy (or Battery → Options) → **Prevent automatic sleeping when the
    display is off**.
- Node.js 18+ and the relay folder, as in [section 5](#before-you-start).

### Step 1: create the hub in ServGo

1. Go to **Branches → (branch) → Thermal printers → Print hub**.
2. Click **Add print hub** and give it a name, e.g. "Back office PC".
3. A window shows the **hub token** (starts with `sgph_`) and ready-made install commands for
   Windows, macOS and Linux, with your ServGo address and token already filled in.
4. **Copy the command for the hub computer's system now.** The token is shown only once. If you
   lose it, remove the hub and add a new one.

Treat the token like a password: anyone with it can collect this branch's print jobs.

### Step 2: install on the hub computer

**Windows:** open **Command Prompt**, go to the relay folder, and paste the Windows command:

```bat
cd %USERPROFILE%\Desktop\servgo-print-relay
install\windows\install.cmd -ServerUrl https://your-servgo-address -HubToken sgph_xxxxxxxx
```

**macOS:** open **Terminal**:

```bash
cd ~/Desktop/servgo-print-relay
chmod +x install/macos/*.sh
SERVGO_URL=https://your-servgo-address SERVGO_HUB_TOKEN=sgph_xxxxxxxx ./install/macos/install.sh
```

**Linux / Raspberry Pi:**

```bash
cd ~/servgo-print-relay
chmod +x install/linux/*.sh
SERVGO_URL=https://your-servgo-address SERVGO_HUB_TOKEN=sgph_xxxxxxxx ./install/linux/install.sh
```

The installer should say the relay is running and **"Hub mode is on"**.

If this computer already had the relay installed as a till relay, running the hub command
replaces that installation. It keeps working as the till relay too.

### Step 3: check it

1. Within a few seconds, the hub shows **Online** in ServGo, with "last seen" and the relay version.
2. On a phone, open ServGo, go to **POS**, make a test sale and tap **Thermal print** on the
   receipt. The tooltip should say it prints **via the branch print hub**, and the receipt comes
   out on the branch printer.

---

## 7. Choose how each device prints

In **Branches → (branch) → Thermal printers**, the setting **"Network printers on this device
print through"** decides the route. It is saved **per browser**, so set it on each device if you
change it.

| Option | Behaviour |
| --- | --- |
| **Automatic** (default) | Phones and tablets use the print hub (network or USB-with-path). Computers use their own relay / Web Serial, and fall back to the hub if the relay is offline. |
| **Print relay on this computer** | Always the local relay (network) or Web Serial (USB on this computer). |
| **Branch print hub** | Always the hub, even on a computer. |

On phones, leave this on **Automatic** or **Branch print hub**.

If you installed the relay on a **different port** (see [section 9](#9-advanced-options)), enter
that address under **Print relay on this computer** (e.g. `http://127.0.0.1:9400`) and click
**Save** on that computer.

---

## 8. Printing day to day

- **Receipts:** after a sale, the receipt window has **Thermal print**. Turn on **Auto-print** there
  to print every receipt automatically on that device. Orders can be reprinted from **Orders →
  order details → receipt**.
- **Barcode labels:** in **Menu**, open a product's barcode label and choose **Thermal print**.
  Pick the branch and the number of copies.
- **From a phone (print hub):** jobs usually print within a few seconds.
  - Outside your business hours (set in Settings), the hub checks less often, so the first print
    can take up to a minute. After that it's fast again for a few minutes.
  - If a printer is briefly unavailable (paper change, cover open), the job is retried after
    5 seconds and again after 10 seconds.
  - Jobs that can't print within **5 minutes** are dropped, so receipts never print long after
    the sale. The phone shows an error if printing failed.
  - The phone says **"The branch print hub is offline"** if the hub hasn't checked in for
    90 seconds.

---

## 9. Advanced options

### Different port

The relay uses port **9312** by default. If something else on the computer uses it:

- Windows: `install\windows\install.cmd -Port 9400`
- macOS / Linux: `./install.sh 9400`

Then set **Print relay on this computer** to `http://127.0.0.1:9400` in ServGo on that computer.

### Allowed websites (recommended)

By default the relay accepts print requests from any website open in the browser. To allow only
your ServGo addresses, list them (comma separated, including any custom or branch subdomains):

- Windows: `install\windows\install.cmd -AllowedOrigins "https://excelite.app,https://shop.example.com"`
- macOS / Linux: `./install.sh 9312 "https://excelite.app,https://shop.example.com"`

### Combining options with hub mode

- Windows:

  ```bat
  install\windows\install.cmd -Port 9312 -AllowedOrigins "https://excelite.app" -ServerUrl https://excelite.app -HubToken sgph_xxxxxxxx
  ```

- macOS / Linux:

  ```bash
  SERVGO_URL=https://excelite.app SERVGO_HUB_TOKEN=sgph_xxxxxxxx ./install/macos/install.sh 9312 "https://excelite.app"
  ```

Each install **replaces** the previous settings, so always include every option you want, and
include the hub settings again if the computer is a hub.

### Security notes

- The relay only listens on the computer itself (`127.0.0.1`); other devices on the network
  can't use it.
- It only sends to **private network addresses** (such as `192.168.x.x`, `10.x.x.x`,
  `172.16–31.x.x`). Internet addresses are refused.
- A hub only prints to the printer addresses saved in ServGo, never to an address sent from a
  phone.
- On macOS and Linux the hub token is stored in a file only that user can read.

---

## 10. Update, reinstall or uninstall

**Update to a newer relay version:** copy the new `servgo-print-relay` folder to the computer
and run the installer again **with the same options** (for a hub, the same `-ServerUrl` /
`-HubToken` or `SERVGO_URL` / `SERVGO_HUB_TOKEN`). Without the hub settings, the computer goes
back to being a till relay only.

**Lost the hub token?** In ServGo, remove the hub and add a new one, then reinstall on the hub
computer with the new command.

**Uninstall:**

- Windows: double-click `install\windows\uninstall.cmd`
- macOS: `./install/macos/uninstall.sh`
- Linux: `./install/linux/uninstall.sh`

If the computer was a hub, also remove the hub in ServGo (**Thermal printers → Print hub →
Remove**). This revokes its token immediately.

---

## 11. Troubleshooting

Check the relay log first:
- Windows: `%LOCALAPPDATA%\ServGoPrintRelay\relay.log`
- macOS: `~/Library/Logs/servgo-print-relay.log`
- Linux: `journalctl --user -u servgo-print-relay -f`

| Problem | What to do |
| --- | --- |
| Installer says **"Node.js 18+ is required"** | Install the LTS from [nodejs.org](https://nodejs.org), close and reopen the window, and run the installer again. |
| **"Relay offline"** in ServGo / <http://127.0.0.1:9312/health> doesn't open | The relay isn't running on this computer. Run the installer again and check the log. On Windows, check Task Scheduler has "ServGo Print Relay" → Run. If a black console was open from an old install, re-run `install.cmd` so it starts hidden. |
| Hub / relay dies when you close a black console | Old Windows install. Re-run `install\windows\install.cmd` (hub command if used). The relay should run with no console. |
| **"Port 9312 is already in use"** in the log | The relay is already running, or another program uses the port. Install with another port (section 9) and update the relay address in ServGo. |
| Relay is connected but **"Relay offline"** in Safari | Use Chrome or Edge. Safari blocks the secure ServGo site from reaching the relay. |
| **"Cannot reach printer"** | Wrong IP, printer off, or on a different network. Print the self-test page, compare the IP with ServGo, and `ping` it. Set a DHCP reservation so the IP doesn't change. |
| **"Only local network printer addresses are allowed"** | The printer IP in ServGo is a public address. Use the printer's local address from the self-test page. |
| Receipt is cut off or too narrow | Set the correct **Paper width** on the printer in ServGo. |
| `GHC`, `N` or `EUR` instead of ₵, ₦ or € | Normal: most thermal printers don't have those symbols, so ServGo prints letters instead. |
| USB printer not in the **Connect USB printer** list | Use Chrome or Edge on a computer, check the cable, and install the printer's USB-serial (virtual COM) driver if it came with one. |
| Hub shows **Offline** | The hub computer is off, asleep, or has no internet. Check its log for `[hub] cannot reach ...`. Turn off sleep. |
| Hub log: **"token rejected"** | The hub was removed in ServGo or the token is wrong. Add a new hub and reinstall with the new command. |
| Hub log: **"organization is suspended"** | The ServGo account is suspended. The hub resumes on its own once it's active again. |
| Hub log: **"server print queue unavailable"** | The server's print queue (Upstash Redis) isn't set up. Ask your ServGo administrator; the hub reconnects on its own once it is. |
| Phone says **"Set up a branch print hub"** | The branch needs a print hub. Follow section 6. For USB-only, also set the hub USB device path. |
| Phone opens a blank **serial port** picker | The app tried local USB Web Serial. Use the hub route and set **Hub USB device path** on the printer. |
| Phone says printer **needs a hub USB device path** | Edit the USB printer and enter `COM3` or `/dev/usb/lp0` for the hub PC (section 4). |
| Hub log: **Cannot open USB printer** | Wrong path, printer unplugged, or missing USB-serial driver on the hub PC. |
| Phone says **"The branch print hub is offline"** | Check the hub computer is on, awake and online, and that the hub shows **Online** in ServGo. |
| Phone printing is slow outside business hours | Expected: the hub checks once a minute while the shop is closed. Check the business hours in Settings are correct. |
| Phone shows "sent to the branch print hub" but nothing prints | Check the hub log for the job and any printer error. The job is dropped after 5 minutes. |

---

## 12. Setup checklist

**For each printer**

- [ ] Self-test page printed; IP noted
- [ ] DHCP reservation set on the router
- [ ] `ping <printer-ip>` works from a till computer
- [ ] Added in **Branches → (branch) → Thermal printers** with the right role, paper width and IP

**For each till computer (network printers)**

- [ ] Node.js 18+ installed
- [ ] Relay installed; <http://127.0.0.1:9312/health> shows `ok: true`
- [ ] ServGo in Chrome or Edge shows **Relay connected**
- [ ] **Check connection** and **Test print** work
- [ ] A POS sale prints with **Thermal print**; auto-print tried
- [ ] Reprint from Orders works
- [ ] Restart the computer and confirm the relay starts on its own

**For USB printers**

- [ ] **Connect USB printer** done once in Chrome or Edge
- [ ] **Test print** works

**For phones and tablets (print hub)**

- [ ] Hub created in ServGo; token copied
- [ ] Relay installed on the hub computer with the hub command; sleep turned off
- [ ] Hub shows **Online**
- [ ] A receipt and a label print from a phone
- [ ] Switch the hub computer off: within 90 seconds the phone shows "The branch print hub is
      offline"; switch it back on and it shows Online again
