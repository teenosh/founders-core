import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import ts from 'typescript';

const source = fs.readFileSync(new URL('./api.ts', import.meta.url), 'utf8');
const { outputText } = ts.transpileModule(source, {
  compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS },
});

function harness() {
  const exports = {};
  const forwarded = [];
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const window = {
    location: { href: 'http://127.0.0.1:5173/', origin: 'http://127.0.0.1:5173' },
    fetch: async (...args) => { forwarded.push(args); return new Response('local asset'); },
  };
  Object.defineProperty(globalThis, 'window', { configurable: true, value: window });
  new Function('exports', 'module', outputText)(exports, { exports });
  exports.installDemoApi();
  return {
    fetch: window.fetch,
    forwarded,
    restore() {
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else delete globalThis.window;
    },
  };
}

test('synthetic read fixtures cover the main UI without network calls', async () => {
  const api = harness();
  try {
    const paths = [
      '/api/session', '/api/health', '/api/dashboard', '/api/catalog', '/api/contacts',
      '/api/pc-builds', '/api/operations?type=sale&saleView=completed&offset=0&limit=200',
      '/api/operations/demo-sale', '/api/operations/demo-sale/warranty', '/api/products/gpu/units',
      '/api/finance', '/api/preferences', '/api/tax/settings', '/api/market', '/api/manual-sales',
      '/api/manual-sales?archived=1', '/api/ai-team?agent=chief', '/api/inventory-sessions',
      '/api/import-batches', '/api/scanner', '/api/users', '/api/sales/history',
      '/api/search?q=демо', '/api/olx/drafts/cpu',
    ];
    for (const path of paths) {
      const response = await api.fetch(path);
      assert.equal(response.status, 200, path);
      assert.equal(response.headers.get('x-founders-demo'), 'true');
      assert.ok(await response.json(), path);
    }
    const catalog = await (await api.fetch('/api/catalog')).json();
    assert.equal(catalog.products.length, 3);
    assert.ok(catalog.products.every(product => product.name.includes('демо')));
    const sales = await (await api.fetch('/api/operations?type=sale')).json();
    assert.equal(sales.operations.length, 1);
    assert.equal(sales.pagination.total, 1);
    assert.equal(sales.pagination.hasMore, false);
    assert.equal((await (await api.fetch('/api/operations?type=purchase')).json()).operations.length, 0);
    assert.equal((await (await api.fetch('/api/operations?type=sale&saleView=cancelled')).json()).operations.length, 0);
    assert.equal((await (await api.fetch('/api/operations?archive=1')).json()).operations.length, 0);
    assert.equal(api.forwarded.length, 0);
  } finally { api.restore(); }
});

test('all business mutations are rejected, never report a fake save, and leave fixture data unchanged', async () => {
  const api = harness();
  try {
    const before = await (await api.fetch('/api/catalog')).text();
    for (const [method, path] of [
      ['POST', '/api/operations'], ['POST', '/api/pc-builds'], ['PATCH', '/api/pc-builds/demo-pc'],
      ['POST', '/api/pc-builds/demo-pc/dismantle'], ['PATCH', '/api/products/cpu/details'],
      ['POST', '/api/contacts'], ['DELETE', '/api/contacts/demo-contact'], ['POST', '/api/users'],
      ['POST', '/api/auth/password'], ['POST', '/api/ai-team/tasks'], ['POST', '/api/manual-sales'],
      ['PUT', '/api/olx/drafts/cpu'], ['POST', '/api/operations/demo-sale/warranty'],
      ['POST', '/api/inventory-sessions'], ['POST', '/api/scanner-devices'],
    ]) {
      const response = await api.fetch(path, { method, body: JSON.stringify({ arbitrary: 'demo input' }) });
      assert.equal(response.status, 501, `${method} ${path}`);
      assert.match((await response.json()).error, /Изменения не сохранены, продажа не создана/);
    }
    assert.equal(await (await api.fetch('/api/catalog')).text(), before);
    assert.equal(api.forwarded.length, 0);
  } finally { api.restore(); }
});

test('unimplemented and external API URLs never reach the network', async () => {
  const api = harness();
  try {
    assert.equal((await api.fetch('/api/unknown')).status, 501);
    assert.equal((await api.fetch('/api')).status, 501);
    assert.equal((await api.fetch('https://example.invalid/api/catalog')).status, 403);
    assert.equal((await api.fetch(new Request('https://example.invalid/api/operations', { method: 'POST', body: '{}' }))).status, 403);
    assert.equal(api.forwarded.length, 0);
    await api.fetch('/favicon.svg');
    assert.equal(api.forwarded.length, 1, 'Non-API asset requests retain normal browser behavior');
  } finally { api.restore(); }
});

test('demo draft memory supports version checks without affecting business fixtures', async () => {
  const api = harness();
  try {
    const url = '/api/drafts/sale';
    const payload = { schemaVersion: 1, note: 'Synthetic unsaved input' };
    assert.deepEqual(await (await api.fetch(url)).json(), { payload: null, version: 0 });
    const put = (version) => api.fetch(url, { method: 'PUT', body: JSON.stringify({ version, payload }) });
    assert.deepEqual(await (await put(0)).json(), { payload, version: 1 });
    assert.equal((await put(0)).status, 409);
    assert.deepEqual(await (await api.fetch(url)).json(), { payload, version: 1 });
    const deleted = await api.fetch(url, { method: 'DELETE', body: JSON.stringify({ version: 1 }) });
    assert.deepEqual(await deleted.json(), { payload: null, version: 2 });
    assert.equal(api.forwarded.length, 0);
  } finally { api.restore(); }
});

test('preferences and sign-in are explicitly local presentation state', async () => {
  const api = harness();
  try {
    assert.equal((await (await api.fetch('/api/session')).json()).user.login, 'demo');
    await api.fetch('/api/auth/logout', { method: 'POST', body: '{}' });
    assert.equal((await (await api.fetch('/api/session')).json()).authenticated, false);
    await api.fetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ login: 'demo', password: 'not-a-real-credential' }) });
    assert.equal((await (await api.fetch('/api/session')).json()).authenticated, true);
    await api.fetch('/api/preferences', { method: 'PATCH', body: JSON.stringify({ theme: 'dark', accent: 'blue' }) });
    assert.deepEqual(await (await api.fetch('/api/preferences')).json(), { theme: 'dark', accent: 'blue' });
    assert.equal(api.forwarded.length, 0);
  } finally { api.restore(); }
});

test('aborted requests reject and malformed JSON is not accepted', async () => {
  const api = harness();
  try {
    const controller = new AbortController(); controller.abort();
    await assert.rejects(api.fetch('/api/catalog', { signal: controller.signal }), { name: 'AbortError' });
    for (const body of ['null', '[]', '{']) {
      assert.equal((await api.fetch('/api/drafts/sale', { method: 'PUT', body })).status, 400);
    }
    assert.equal(api.forwarded.length, 0);
  } finally { api.restore(); }
});
