import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { openApiDocument } from '../src/openapi.js';

interface Layer {
  route?: { path: string; methods: Record<string, boolean> };
  name?: string;
  regexp?: RegExp;
  handle?: { stack: Layer[] };
}

/** Lists "METHOD /path" for every Express route, with :params as {params}. */
function listRoutes(): string[] {
  const app = createApp() as unknown as { _router: { stack: Layer[] } };
  const out: string[] = [];
  const toOpenApi = (p: string) => p.replace(/:([A-Za-z]+)/g, '{$1}');
  for (const layer of app._router.stack) {
    if (layer.route) {
      for (const m of Object.keys(layer.route.methods))
        out.push(`${m} ${toOpenApi(layer.route.path)}`);
    } else if (layer.name === 'router' && layer.handle) {
      const m = layer.regexp?.source.match(/^\^\\\/(.*?)\\\/\?\(\?=\\\/\|\$\)/);
      const prefix = m ? `/${m[1].replace(/\\\//g, '/')}` : '';
      for (const sub of layer.handle.stack) {
        if (!sub.route) continue;
        const path = sub.route.path === '/' ? prefix : `${prefix}${sub.route.path}`;
        for (const method of Object.keys(sub.route.methods))
          out.push(`${method} ${toOpenApi(path)}`);
      }
    }
  }
  return [...new Set(out)].filter((r) => !r.endsWith(' /openapi.json') && !r.endsWith(' /docs'));
}

describe('OpenAPI document', () => {
  const documented = Object.entries(openApiDocument.paths).flatMap(([path, ops]) =>
    Object.keys(ops).map((method) => `${method} ${path}`)
  );

  it('documents every route the API serves', () => {
    const missing = listRoutes().filter((r) => !documented.includes(r));
    assert.deepEqual(missing, [], `Undocumented routes: ${missing.join(', ')}`);
  });

  it('does not document routes that do not exist', () => {
    const routes = listRoutes();
    const stale = documented.filter((d) => !routes.includes(d));
    assert.deepEqual(stale, [], `Documented but missing: ${stale.join(', ')}`);
  });

  it('only references schemas that exist', () => {
    const refs = [
      ...JSON.stringify(openApiDocument).matchAll(/#\/components\/schemas\/(\w+)/g)
    ].map((m) => m[1]);
    const known = Object.keys(openApiDocument.components.schemas);
    assert.deepEqual([...new Set(refs.filter((r) => !known.includes(r)))], []);
  });

  it('is served at /openapi.json and rendered at /docs', async () => {
    const app = createApp();
    const spec = await request(app).get('/openapi.json');
    assert.equal(spec.status, 200);
    assert.equal(spec.body.openapi, '3.1.0');
    const docs = await request(app).get('/docs');
    assert.equal(docs.status, 200);
    assert.match(docs.text, /redoc/);
  });
});
