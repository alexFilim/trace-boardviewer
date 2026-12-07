'use strict';

const http = require('node:http');
const { randomUUID, timingSafeEqual } = require('node:crypto');
const { Readable } = require('node:stream');

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
const isLoopback = (address) => LOOPBACK.has(address);
const equalSecret = (candidate, token) => {
  if (typeof candidate !== 'string' || Buffer.byteLength(candidate) !== Buffer.byteLength(token)) return false;
  return timingSafeEqual(Buffer.from(candidate), Buffer.from(token));
};

async function startMcpServer({ token, invoke, port = 0 }) {
  if (!/^[a-f0-9]{64}$/i.test(token) || typeof invoke !== 'function') throw new TypeError('An MCP token and renderer bridge are required.');
  const [{ McpServer }, { WebStandardStreamableHTTPServerTransport }, { z }] = await Promise.all([
    import('@modelcontextprotocol/sdk/server/mcp.js'),
    import('@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'),
    import('zod'),
  ]);
  const sessions = new Map();
  const server = http.createServer(async (req, res) => {
    const address = req.socket.remoteAddress;
    const host = req.headers.host;
    const sessionId = req.headers['mcp-session-id'];
    const parsedUrl = new URL(req.url || '/', `http://${host || '127.0.0.1'}`);
    const supplied = /^Bearer ([a-f0-9]{64})$/i.exec(req.headers.authorization || '')?.[1] || parsedUrl.searchParams.get('key');
    const origin = req.headers.origin;
    const localOrigin = !origin || /^https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d+)?$/.test(origin);
    if (!isLoopback(address) || !/^127\.0\.0\.1(?::\d+)?$/.test(host || '') || !localOrigin) {
      res.writeHead(403, { 'content-type': 'text/plain; charset=utf-8' }).end('Forbidden'); return;
    }
    if (!equalSecret(supplied, token)) {
      res.writeHead(401, { 'www-authenticate': 'Bearer', 'content-type': 'text/plain; charset=utf-8' }).end('Unauthorized'); return;
    }
    if (parsedUrl.pathname !== '/mcp') { res.writeHead(404).end(); return; }
    let entry = sessionId ? sessions.get(sessionId) : null;
    if (sessionId && !entry) { res.writeHead(404).end('Unknown MCP session'); return; }
    if (!entry && req.method === 'POST' && !sessionId) {
      const mcp = new McpServer({
        name: 'trace-boardviewer', version: '1.0.0',
        instructions: 'Control the board and documents already open in TRACE Boardviewer. Do not infer missing parts or open arbitrary files. Use trace_get_workspace, then trace_find_component and trace_go_to_component. Screenshots are captured from the live window.',
      });
      registerTools(mcp, invoke, z);
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: () => randomUUID(),
        onsessioninitialized: (id) => sessions.set(id, { mcp, transport }),
      });
      entry = { mcp, transport };
      transport.onclose = () => { if (transport.sessionId) sessions.delete(transport.sessionId); };
      await mcp.connect(transport);
    }
    if (!entry) { res.writeHead(400).end('Initialize the MCP session first'); return; }
    try {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      const body = chunks.length ? Buffer.concat(chunks) : undefined;
      const request = new Request(`http://${host}${req.url}`, {
        method: req.method,
        headers: req.headers,
        ...(body ? { body, duplex: 'half' } : {}),
      });
      const response = await entry.transport.handleRequest(request);
      res.writeHead(response.status, Object.fromEntries(response.headers.entries()));
      if (response.body) Readable.fromWeb(response.body).pipe(res); else res.end();
    } catch (error) {
      if (!res.headersSent) res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' }).end('MCP request failed');
      else res.destroy(error);
    }
  });
  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => { server.removeListener('error', reject); resolve(); });
  });
  const actualPort = server.address().port;
  return {
    url: `http://127.0.0.1:${actualPort}/mcp?key=${token}`,
    close: async () => {
      await Promise.allSettled([...sessions.values()].map(({ transport }) => transport.close()));
      sessions.clear();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

function registerTools(server, invoke, z) {
  const output = async (operation, args = {}) => {
    try {
      const value = await invoke(operation, args);
      if (value && value.mimeType && value.data) return { content: [{ type: 'image', mimeType: value.mimeType, data: value.data }] };
      return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value };
    } catch (error) {
      return { content: [{ type: 'text', text: error instanceof Error ? error.message : 'TRACE Boardviewer request failed.' }], isError: true };
    }
  };
  const readOnly = { readOnlyHint: true, destructiveHint: false };
  server.registerTool('trace_get_workspace', { description: 'Get the currently open board and attached documents.', inputSchema: {}, annotations: readOnly }, () => output('get_workspace'));
  server.registerTool('trace_find_component', { description: 'Check whether a component reference such as R123 exists on the open board.', inputSchema: { ref: z.string().trim().min(1).max(64) }, annotations: readOnly }, ({ ref }) => output('find_component', { ref }));
  server.registerTool('trace_go_to_component', { description: 'Select and center a board component, and show its linked schematic when one is uniquely matched.', inputSchema: { ref: z.string().trim().min(1).max(64) } }, ({ ref }) => output('go_to_component', { ref }));
  server.registerTool('trace_get_view', { description: 'Read the current board or document camera.', inputSchema: { target: z.enum(['board', 'document']), documentId: z.string().optional() }, annotations: readOnly }, args => output('get_view', args));
  server.registerTool('trace_set_board_view', { description: 'Set the open board camera position, zoom, and side.', inputSchema: { x: z.number().finite().min(-1000000).max(1000000).optional(), y: z.number().finite().min(-1000000).max(1000000).optional(), zoom: z.number().finite().min(0.1).max(1000).optional(), side: z.enum(['top', 'bottom']).optional() } }, args => output('set_board_view', args));
  server.registerTool('trace_set_document_view', { description: 'Select an attached PDF or schematic and set its page and zoom when applicable.', inputSchema: { documentId: z.string().min(1).max(128), page: z.number().int().min(1).max(2000).optional(), zoom: z.number().finite().min(0.1).max(24).optional() } }, args => output('set_document_view', args));
  server.registerTool('trace_screenshot', { description: 'Capture the live application window, board, document panel, PDF, or schematic as PNG.', inputSchema: { target: z.enum(['window', 'board', 'documents', 'pdf', 'schematic']) }, annotations: readOnly }, ({ target }) => output('screenshot', { target }));
}

module.exports = { startMcpServer };
