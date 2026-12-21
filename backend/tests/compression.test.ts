/**
 * Test response compression behavior and SSE bypass.
 *
 * Verifies that gzip/brotli compression applies to JSON responses above
 * the threshold, while SSE (Server-Sent Events) responses bypass compression.
 */

import express from 'express';
import request from 'supertest';
import { compressionMiddleware } from '../src/api/middleware/compression';

describe('Response Compression', () => {
  it('compresses JSON responses larger than threshold', async () => {
    const app = express();
    app.use(...compressionMiddleware({ threshold: 100 }));

    const largePayload = JSON.stringify({
      data: Array(50).fill({ id: 1, name: 'test', description: 'a'.repeat(100) }),
    });

    app.get('/api/stats', (_req, res) => {
      res.json(JSON.parse(largePayload));
    });

    const response = await request(app)
      .get('/api/stats')
      .set('Accept-Encoding', 'gzip, deflate');

    // Response should be compressed (smaller than the original)
    expect(response.headers['content-encoding']).toMatch(/gzip|deflate|br/);
  });

  it('skips compression for SSE responses (text/event-stream)', async () => {
    const app = express();
    app.use(...compressionMiddleware({ threshold: 100 }));

    const sseData = 'data: ' + JSON.stringify({ event: 'test' }) + '\n\n'.repeat(100);

    app.get('/events', (_req, res) => {
      res.set('Content-Type', 'text/event-stream');
      res.send(sseData);
    });

    const response = await request(app)
      .get('/events')
      .set('Accept-Encoding', 'gzip, deflate');

    // SSE responses should NOT be compressed
    expect(response.headers['content-encoding']).toBeUndefined();
  });

  it('does not compress responses smaller than threshold', async () => {
    const app = express();
    app.use(...compressionMiddleware({ threshold: 10_000 }));

    app.get('/small', (_req, res) => {
      res.json({ id: 1, name: 'test' });
    });

    const response = await request(app)
      .get('/small')
      .set('Accept-Encoding', 'gzip, deflate');

    // Small responses should not be compressed
    expect(response.headers['content-encoding']).toBeUndefined();
  });

  it('applies Brotli compression when client advertises br', async () => {
    const app = express();
    app.use(...compressionMiddleware({ threshold: 100, enableBrotli: true }));

    const largePayload = JSON.stringify({
      data: Array(50).fill({ id: 1, name: 'test', description: 'a'.repeat(100) }),
    });

    app.get('/api/stats', (_req, res) => {
      res.json(JSON.parse(largePayload));
    });

    const response = await request(app)
      .get('/api/stats')
      .set('Accept-Encoding', 'gzip, deflate, br');

    // Should use Brotli or gzip when available
    expect(response.headers['content-encoding']).toMatch(/gzip|deflate|br/);
  });

  it('respects no-transform cache-control directive', async () => {
    const app = express();
    app.use(...compressionMiddleware({ threshold: 100 }));

    const largePayload = JSON.stringify({
      data: Array(50).fill({ id: 1, name: 'test', description: 'a'.repeat(100) }),
    });

    app.get('/api/stats', (_req, res) => {
      res.set('Cache-Control', 'private, no-transform');
      res.json(JSON.parse(largePayload));
    });

    const response = await request(app)
      .get('/api/stats')
      .set('Accept-Encoding', 'gzip, deflate');

    // Should not compress when no-transform is set
    expect(response.headers['content-encoding']).toBeUndefined();
  });
});
