# File Transfer Tool

A secure HTTPS file transfer tool that lets you send files/folders from any device to your PC over the local network. Features an upfront duplicate check at the exact receiver save location (same path + exact byte size), folder browsing, and a changeable save destination.

## Quick Start

```bash
cd file-transfer
npm install
node server.js
```

The server starts on:
- **HTTPS:** `https://192.168.137.1:8443` (recommended)
- **HTTP:** `http://192.168.137.1:8001` (fallback)

Open the HTTPS URL on any device on the same network. Accept the self-signed certificate warning on first visit.

**Status dashboard:** `https://192.168.137.1:8443/status`

## Usage

### Browser (any device)
1. Open the HTTPS URL on your phone/laptop
2. Tap **Change** to pick a save destination (browse all drives)
3. Drop files or tap **Folder** / **Files** — nothing uploads yet
4. Review the **Check before sending** panel: exact save destination, total selected, duplicate count & size, and how many files will actually be sent
5. Toggle **Skip duplicates** (on by default) if you want to send everything and overwrite
6. Tap **Start sending** — upload begins only after this explicit step

### CLI sender (same network)
```bash
node send.js http://192.168.137.1:8001 D:\my-folder
```
Scans the folder, checks exact duplicates (same path + byte size) at the destination, and sends only missing files. Add `--all` to overwrite duplicates.

## Features

- **Drag & drop** files or entire folders
- **Browse folders** on the sender device (uses FileSystem Access API or webkitdirectory fallback)
- **Change save destination** - browse all drives, pick any folder, or set a new root
- **Upfront duplicate check** - receiver checks the exact save destination before upload starts; a duplicate requires the same relative path AND exact byte size (MB/bytes), never just the name. Same name with a different size is sent (overwrite).
- **Explicit start** - review how many duplicates will be skipped and how many files will be sent, choose Skip duplicates ON/OFF, then press **Start sending**.
- **Server-side skip guard** - `/upload?skipDuplicates=1` re-checks the exact destination path and size so a race can't silently overwrite an exact duplicate.
- **Folder-level skip** - `/check-folder` detects whole folders that match by size and file count
- **Progress tracking** - per-file and overall progress, speed display
- **Retry failed** - retries any files that failed during transfer
- **Log tabs** - filter by All / Saved / Skipped / Failed with byte summaries
- **Self-signed HTTPS** - secure over local network, auto-generated certificate
- **No dependencies** - just Node.js (selfsigned is the only npm package)

## Configuration

Edit the top of `server.js`:

| Variable | Default | Description |
|----------|---------|-------------|
| `HTTP_PORT` | `8001` | HTTP fallback port |
| `HTTPS_PORT` | `8443` | HTTPS port (recommended) |
| `HOST_IP` | `192.168.137.1` | Server bind IP / certificate CN |
| `saveDir` | `~/File Transfer` | Initial save directory (changeable at runtime) |

## File Structure

```
file-transfer/
  server.js      - Main server (HTTPS + HTTP + all endpoints)
  send.js        - CLI sender script
  check.js       - Check if server is running
  findfix.js     - Find and fix port conflicts
  fix.js         - Fix common issues
  live.js        - Live reload dev helper
  .cert/         - Auto-generated TLS certificates (gitignored)
```

## Endpoints

| Method | Path | Description |
|--------|------|-------------|
| GET | `/` | Sender UI (main page) |
| GET | `/status` | Receiver status dashboard |
| GET | `/log-events?since=N` | Fetch log events since index N |
| GET | `/stats` | Get saved/skipped/failed counts |
| GET | `/failed` | List failed files |
| GET | `/drives` | List system drives (for dest browser) |
| GET | `/dest-root` | Get current save directory |
| GET | `/dir-tree?path=X` | List subfolders in saveDir/X |
| GET | `/dir-tree?abs=X` | List subfolders at absolute path X |
| POST | `/preflight` | Upfront duplicate check at receiver save destination (`{ files: [{name,size}], targetDeviceId? }`) |
| POST | `/upload?name=X&size=N&skipDuplicates=1` | Upload a file (optional exact-duplicate guard) |
| POST | `/diff` | Diff check (legacy; returns missing + duplicate details) |
| POST | `/set-dest` | Change save directory at runtime |
| POST | `/check` | Check if a single file exists |
| POST | `/check-folder` | Check if a folder exists on server |

## Requirements

- Node.js 14+
- Network connectivity between sender device and PC
