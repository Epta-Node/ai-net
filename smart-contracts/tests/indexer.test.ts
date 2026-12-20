import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as http from 'http';
import { EventIndexer } from '../src/indexer/eventIndexer';

function tmpDb() {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'idx-')), 'events.sqlite');
}

describe('EventIndexer', () => {
  it('persists events and does not re-process on restart (cursor persistence)', async () => {
    const dbPath = tmpDb();
    let calls = 0;
    const rpcServer = http.createServer((req, res) => {
      let body = '';
      req.on('data', (c) => (body += c));
      req.on('end', () => {
        calls++;
        const payload = JSON.parse(body);
        const cursor = payload.params?.pagination?.cursor;
        // first poll returns 2 events, subsequent polls return empty
        const result = !cursor
          ? {
              events: [
                { id: 'e1', pagingToken: 'c1', ledger: 100, contractId: 'C1', topic: [{ symbol: 'Escrow' }], value: { task_id: 42 }, txHash: 'tx1', type: 'contract' },
                { id: 'e2', pagingToken: 'c2', ledger: 101, contractId: 'C2', topic: [{ symbol: 'Released' }], value: { task_id: 42 }, txHash: 'tx2', type: 'contract' },
              ],
              cursor: 'c2',
              latestLedger: 101,
            }
          : { events: [], cursor: cursor, latestLedger: 101 };
        res.setHeader('content-type', 'application/json');
        res.end(JSON.stringify({ jsonrpc: '2.0', id: 1, result }));
      });
    });
    await new Promise<void>((r) => rpcServer.listen(0, '127.0.0.1', r));
    const port = (rpcServer.address() as any).port;
    const rpcUrl = `http://127.0.0.1:${port}`;

    const idx1 = new EventIndexer({ dbPath, rpcUrl, pollIntervalMs: 10 });
    const n1 = await idx1.pollOnce();
    expect(n1).toBe(2);
    idx1.close();

    // restart with same db
    const idx2 = new EventIndexer({ dbPath, rpcUrl, pollIntervalMs: 10 });
    const n2 = await idx2.pollOnce(); // should use cursor, get no new events
    expect(n2).toBe(0);
    const all = idx2.queryEvents({ limit: 50 });
    expect(all.events).toHaveLength(2);
    idx2.close();
    rpcServer.close();
  });

  it('filters and paginates via REST API', async () => {
    const dbPath = tmpDb();
    // fake RPC server that returns nothing
    const rpcServer = http.createServer((req, res) => {
      let body = ''; req.on('data', c => body+=c); req.on('end', () => {
        res.setHeader('content-type','application/json');
        res.end(JSON.stringify({ jsonrpc:'2.0', id:1, result:{ events:[], latestLedger: 1 }}));
      });
    });
    await new Promise<void>((r) => rpcServer.listen(0, '127.0.0.1', r));
    const port = (rpcServer.address() as any).port;
    const idx = new EventIndexer({ dbPath, rpcUrl: `http://127.0.0.1:${port}` });
    // seed directly
    (idx as any).insertEvent({ id:'a', cursor:'c1', ledger:10, contractId:'C1', topic:'Escrow', taskId:'7', type:'contract', data:'{}', txHash:'t1', indexedAt:new Date().toISOString() });
    (idx as any).insertEvent({ id:'b', cursor:'c2', ledger:11, contractId:'C2', topic:'Payment', taskId:'7', type:'contract', data:'{}', txHash:'t2', indexedAt:new Date().toISOString() });
    (idx as any).insertEvent({ id:'c', cursor:'c3', ledger:12, contractId:'C3', topic:'Escrow', taskId:'8', type:'contract', data:'{}', txHash:'t3', indexedAt:new Date().toISOString() });

    const server = await idx.serve(0);
    const sPort = (server.address() as any).port;

    const get = (p: string) => new Promise<any>((resolve, reject) => {
      http.get(`http://127.0.0.1:${sPort}${p}`, (res) => {
        let d=''; res.on('data', c=>d+=c); res.on('end', ()=> resolve(JSON.parse(d)));
      }).on('error', reject);
    });

    const byTask = await get('/indexer/events/task/7');
    expect(byTask.events).toHaveLength(2);
    const contracts = byTask.events.map((e: any) => e.contractId).sort();
    expect(contracts).toEqual(['C1','C2']);

    const page1 = await get('/indexer/events?limit=2');
    expect(page1.events).toHaveLength(2);
    expect(page1.nextCursor).toBe(2);

    const filtered = await get('/indexer/events?contract=C1&topic=Escrow&fromLedger=10');
    expect(filtered.events).toHaveLength(1);
    expect(filtered.events[0].taskId).toBe('7');

    idx.close();
    rpcServer.close();
  });

  it('handles 429 with backoff (retries)', async () => {
    const dbPath = tmpDb();
    let hits = 0;
    const rpcServer = http.createServer((req, res) => {
      let body=''; req.on('data',c=>body+=c); req.on('end',()=>{
        hits++;
        if (hits === 1) {
          res.statusCode = 429;
          res.end('rate limited');
          return;
        }
        res.setHeader('content-type','application/json');
        res.end(JSON.stringify({ jsonrpc:'2.0', id:1, result:{ events:[
          { id:'e99', pagingToken:'c99', ledger:200, contractId:'CX', topic:[{symbol:'X'}], value:{task_id:1}, txHash:'t', type:'contract' }
        ], cursor:'c99', latestLedger:200 }}));
      });
    });
    await new Promise<void>((r) => rpcServer.listen(0, '127.0.0.1', r));
    const port = (rpcServer.address() as any).port;
    const idx = new EventIndexer({ dbPath, rpcUrl: `http://127.0.0.1:${port}` });
    const n = await idx.pollOnce();
    expect(n).toBe(1);
    expect(hits).toBeGreaterThanOrEqual(2);
    idx.close();
    rpcServer.close();
  });
});
