import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'http';
import { WebSocket } from 'ws';
import { WsServer } from './wsServer.js';
import eventBus from '../events/eventBus.js';
import serverInfo from '../serverInfo.json' with { type: 'json' };
async function startHttp() {
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise((resolve) => server.listen(0, resolve));
    const port = server.address().port;
    const ws = new WsServer();
    ws.attach(server);
    return { server, port, ws };
}
async function shutdown(server, ws) {
    await ws.close();
    await new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
    });
}
// Buffer messages so the test never races the listener attachment.
function bufferMessages(ws) {
    const buffered = [];
    let pendingResolve = null;
    ws.on('message', (data) => {
        const s = data.toString();
        if (pendingResolve) {
            const r = pendingResolve;
            pendingResolve = null;
            r(s);
        }
        else {
            buffered.push(s);
        }
    });
    return {
        next() {
            if (buffered.length > 0)
                return Promise.resolve(buffered.shift());
            return new Promise((resolve) => { pendingResolve = resolve; });
        },
    };
}
describe('wsServer', () => {
    it('rejects a disallowed browser origin before subscribing to events', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const before = eventBus.clientCount;
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/events`, { origin: 'http://localhost.attacker.example' });
        try {
            const result = await new Promise((resolve) => {
                ws.once('open', () => resolve('accepted'));
                ws.once('unexpected-response', (_req, res) => { res.resume(); resolve(String(res.statusCode)); });
                ws.once('error', () => resolve('error'));
            });
            assert.equal(result, '403');
            assert.equal(eventBus.clientCount, before);
        }
        finally {
            ws.terminate();
            await shutdown(server, wsSrv);
        }
    });
    it('accepts a browser opened at the documented mDNS origin', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/events`, { origin: 'http://eight-pod.local:3000' });
        try {
            await new Promise((resolve, reject) => { ws.once('open', resolve); ws.once('error', reject); });
        }
        finally {
            ws.terminate();
            await shutdown(server, wsSrv);
        }
    });
    it('greets connections, forwards events, and tracks client count', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const clientBefore = eventBus.clientCount;
        const ws = new WebSocket(`ws://127.0.0.1:${port}/ws/events`);
        const reader = bufferMessages(ws);
        await new Promise((resolve, reject) => {
            ws.once('open', () => resolve());
            ws.once('error', reject);
        });
        const hello = await reader.next();
        assert.match(hello, /"channel":"hello"/);
        const greeting = JSON.parse(hello);
        assert.equal(greeting.payload.server, 'nightstand');
        assert.equal(greeting.payload.version, serverInfo.version);
        assert.equal(typeof greeting.payload.ts, 'string');
        assert.equal(eventBus.clientCount, clientBefore + 1);
        eventBus.emit('tap', { side: 'left', gesture: 'doubleTap' });
        assert.deepEqual(JSON.parse(await reader.next()).payload, { side: 'left', gesture: 'doubleTap' });
        eventBus.emit('job-event', { jobName: 'wstest', status: 'ok' });
        const body = await reader.next();
        const parsed = JSON.parse(body);
        assert.equal(parsed.channel, 'job-event');
        assert.equal(parsed.payload.jobName, 'wstest');
        await new Promise((resolve) => {
            ws.once('close', () => resolve());
            ws.close();
        });
        await shutdown(server, wsSrv);
        assert.equal(eventBus.clientCount, clientBefore);
    });
    it('rejects an upgrade whose target is not a valid URL', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const { connect } = await import('net');
        const closed = await new Promise((resolve) => {
            const socket = connect(port, '127.0.0.1', () => {
                socket.write('GET // HTTP/1.1\r\nHost: x\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n');
            });
            socket.once('close', () => resolve(true));
            socket.once('error', () => resolve(true));
        });
        assert.equal(closed, true);
        await shutdown(server, wsSrv);
    });
    it('survives a refused client that resets the connection', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const { connect } = await import('net');
        const uncaught = [];
        const note = (error) => { uncaught.push(error); };
        const listeners = process.listeners('uncaughtException');
        process.removeAllListeners('uncaughtException');
        process.on('uncaughtException', note);
        try {
            for (let i = 0; i < 20; i++)
                await new Promise((done) => {
                    const socket = connect(port, '127.0.0.1', () => {
                        socket.write('GET /ws/events HTTP/1.1\r\nHost: x\r\nOrigin: http://evil.example\r\nConnection: Upgrade\r\nUpgrade: websocket\r\n\r\n', () => socket.resetAndDestroy());
                    });
                    socket.on('error', () => undefined);
                    socket.on('close', () => setTimeout(done, 20));
                });
        }
        finally {
            process.off('uncaughtException', note);
            listeners.forEach(listener => process.on('uncaughtException', listener));
            await shutdown(server, wsSrv);
        }
        assert.deepEqual(uncaught, []);
    });
    it('rejects upgrades on unknown paths', async () => {
        const { server, port, ws: wsSrv } = await startHttp();
        const ws = new WebSocket(`ws://127.0.0.1:${port}/not-the-ws-path`);
        await new Promise((resolve) => {
            const finish = () => resolve();
            ws.once('error', finish);
            ws.once('close', finish);
            ws.once('unexpected-response', finish);
        });
        await shutdown(server, wsSrv);
    });
});
//# sourceMappingURL=wsServer.test.js.map