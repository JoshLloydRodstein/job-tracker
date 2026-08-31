import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { createJobStore } from './store/index.js';
import { registerJobTools } from './mcp/tools.js';
import { createAuthMiddleware } from './auth.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 4173;
// 0.0.0.0 by default because this now runs in a container -- unlike the old
// desktop-local version, "you can reach this port" no longer implies
// "you're the same person on the same machine." API_TOKEN is the real
// boundary now; see auth.js.
const HOST = process.env.HOST || '0.0.0.0';

const store = createJobStore();
const auth = createAuthMiddleware();
const apiToken = process.env.API_TOKEN || '';

const app = express();
app.use(cors());
app.use(express.json());

// Serve static assets (CSS/JS/etc.) but handle index.html separately below,
// since it needs the API token injected for the browser's own fetch calls.
app.use(express.static(path.join(__dirname, 'public'), { index: false }));

app.get('/', (req, res) => {
  const htmlPath = path.join(__dirname, 'public', 'index.html');
  const html = fs.readFileSync(htmlPath, 'utf8').replace('%%API_TOKEN%%', apiToken);
  res.type('html').send(html);
});

// Health check -- deliberately NOT behind auth, so k8s liveness/readiness
// probes (and Docker's HEALTHCHECK) can hit it without a token. Actually
// touches the store rather than just answering "the process is alive."
app.get('/healthz', async (_req, res) => {
  try {
    await store.list();
    res.status(200).json({ status: 'ok' });
  } catch (e) {
    res.status(503).json({ status: 'error', error: e.message });
  }
});

// --- REST API ---
app.get('/api/jobs', auth, async (req, res) => {
  try {
    res.json(await store.list({ status: req.query.status }));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
});

app.get('/api/jobs/:id', auth, async (req, res) => {
  try {
    res.json(await store.get(req.params.id));
  } catch (e) {
    res.status(404).json({ error: e.message });
  }
});

app.post('/api/jobs', auth, async (req, res) => {
  try {
    res.status(201).json(await store.add(req.body));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.put('/api/jobs/:id', auth, async (req, res) => {
  try {
    res.json(await store.update(req.params.id, req.body));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

app.delete('/api/jobs/:id', auth, async (req, res) => {
  try {
    res.json(await store.delete(req.params.id));
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
});

// --- MCP endpoint (remote, Streamable HTTP) ---
// Stateless by design: a fresh McpServer + transport per request, matching
// the SDK's official stateless example. Simpler and fine for this workload
// -- every tool call reads/writes the JobStore fresh anyway, there's no
// server-side session state worth keeping alive between calls.
function buildMcpServer() {
  const server = new McpServer({ name: 'job-tracker', version: '2.0.0' });
  registerJobTools(server, store);
  return server;
}

app.post('/mcp', auth, async (req, res) => {
  try {
    const server = buildMcpServer();
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
    await server.connect(transport);
    await transport.handleRequest(req, res, req.body);
    res.on('close', () => {
      transport.close();
      server.close();
    });
  } catch (e) {
    console.error('Error handling MCP request:', e);
    if (!res.headersSent) {
      res.status(500).json({ jsonrpc: '2.0', error: { code: -32603, message: 'Internal server error' }, id: null });
    }
  }
});

app.get('/mcp', auth, (_req, res) => {
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
});

app.delete('/mcp', auth, (_req, res) => {
  res.status(405).json({ jsonrpc: '2.0', error: { code: -32000, message: 'Method not allowed.' }, id: null });
});

app.listen(PORT, HOST, () => {
  console.log(`Job tracker listening on http://${HOST}:${PORT}`);
  console.log(`  Web UI:       http://${HOST}:${PORT}/`);
  console.log(`  REST API:     http://${HOST}:${PORT}/api/jobs`);
  console.log(`  MCP endpoint: http://${HOST}:${PORT}/mcp`);
  console.log(`  Health check: http://${HOST}:${PORT}/healthz`);
});
