# TRACE Boardviewer MCP

TRACE starts an authenticated Model Context Protocol server when its desktop window starts. The server uses the official `@modelcontextprotocol/sdk`, listens only on `127.0.0.1:43871`, and exposes the board and documents already open in that window. It does not accept file paths.

## Connect Codex

1. Open TRACE Boardviewer and go to **Settings → Connect Codex to TRACE**.
2. Copy the displayed command and run it in a terminal:

   ```sh
   codex mcp add trace-boardviewer --url 'http://127.0.0.1:43871/mcp?key=…'
   ```

3. Restart the Codex session. Check the connection with `codex mcp list` or `/mcp` in the Codex TUI.

The app profile stores a random 256-bit token in `mcp-token` with owner-only permissions on macOS and Linux; Windows inherits the profile directory ACL. The copied URL carries this secret so the Codex CLI command works as shown. The server checks the token, loopback peer address, loopback Host, and any Origin header on every request. It never binds to a LAN interface.

## Tools

- `trace_get_workspace`: open board summary and attached documents.
- `trace_find_component`: exact or unambiguous case-insensitive lookup by reference.
- `trace_go_to_component`: select and center a unique board part, then show its uniquely matched schematic in split view.
- `trace_get_view` and `trace_set_board_view`: read or change board center, zoom, and side.
- `trace_set_document_view`: choose an attached document and change PDF page or zoom.
- `trace_screenshot`: return a PNG of the window, board, document panel, PDF, or schematic.

## Synthetic end-to-end check

The Electron QA flow generates a GenCAD board, a two-page PDF, a PNG, and a KiCad schematic; it starts the real desktop app, attaches the documents, and connects to the running MCP endpoint with an MCP client. It checks component lookup and navigation, board view changes, PDF page/zoom changes, a live PNG screenshot, and the settings command.

```sh
pnpm build
node scripts/qa-workspace-e2e.cjs
```

The run needs a graphical desktop session. On Linux without a display, run it under `xvfb-run -a`.
