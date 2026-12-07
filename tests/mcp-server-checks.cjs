'use strict';

const assert = require('node:assert/strict');
const { Client } = require('@modelcontextprotocol/sdk/client/index.js');
const { StreamableHTTPClientTransport } = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const { startMcpServer } = require('../electron/mcp-server.cjs');

const TOKEN = 'a'.repeat(64);

async function main() {
  const calls = [];
  const service = await startMcpServer({
    token: TOKEN,
    invoke: async (operation, args) => {
      calls.push({ operation, args });
      if (operation === 'get_workspace') return { board: { name: 'synthetic.brd' }, documents: [{ id: 'pdf-1', kind: 'pdf', name: 'manual.pdf' }] };
      if (operation === 'find_component') return { found: args.ref === 'R123', component: args.ref === 'R123' ? { id: 'r123', ref: 'R123', x: 8, y: 12 } : null };
      if (operation === 'screenshot') return { mimeType: 'image/png', data: Buffer.from('synthetic image').toString('base64') };
      return { ok: true, view: { zoom: 2, x: 8, y: 12, side: 'bottom' } };
    },
  });
  try {
    const client = new Client({ name: 'mcp-check', version: '1.0.0' });
    const transport = new StreamableHTTPClientTransport(new URL(service.url), {
      requestInit: { headers: { authorization: `Bearer ${TOKEN}` } },
    });
    await client.connect(transport);
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map(tool => tool.name).sort(), [
      'trace_find_component', 'trace_get_view', 'trace_get_workspace', 'trace_go_to_component',
      'trace_screenshot', 'trace_set_board_view', 'trace_set_document_view',
    ]);
    const workspace = await client.callTool({ name: 'trace_get_workspace', arguments: {} });
    assert.match(workspace.content[0].text, /synthetic\.brd/);
    const found = await client.callTool({ name: 'trace_find_component', arguments: { ref: 'R123' } });
    assert.match(found.content[0].text, /"found":true/);
    await client.callTool({ name: 'trace_go_to_component', arguments: { ref: 'R123' } });
    await client.callTool({ name: 'trace_set_board_view', arguments: { x: 8, y: 12, zoom: 2, side: 'bottom' } });
    const screenshot = await client.callTool({ name: 'trace_screenshot', arguments: { target: 'board' } });
    assert.equal(screenshot.content[0].type, 'image');
    assert.ok(calls.some(call => call.operation === 'go_to_component' && call.args.ref === 'R123'));
    assert.ok(calls.some(call => call.operation === 'set_board_view' && call.args.zoom === 2));
    assert.ok(calls.some(call => call.operation === 'screenshot' && call.args.target === 'board'));
    await client.close();

    const unauthenticatedUrl = new URL(service.url); unauthenticatedUrl.search = '';
    const denied = await fetch(unauthenticatedUrl, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' });
    assert.equal(denied.status, 401);
    const remoteOrigin = await fetch(unauthenticatedUrl, { method: 'POST', headers: { authorization: `Bearer ${TOKEN}`, origin: 'http://evil.example', 'content-type': 'application/json' }, body: '{}' });
    assert.equal(remoteOrigin.status, 403);
  } finally {
    await service.close();
  }
}

main().catch(error => { console.error(error); process.exitCode = 1; });
