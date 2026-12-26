const { describe, it, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const vm = require('vm');
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const SERVER_FILE = path.join(__dirname, 'server.js');
const CLIENT_FILE = path.join(__dirname, 'client.js');
const TEST_PORT = 8001;
const SERVER_URL = `http://127.0.0.1:${TEST_PORT}`;

function fetchPage(url) {
  return new Promise((resolve, reject) => {
    http.get(url, res => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    }).on('error', reject);
  });
}

function postJSON(url, data) {
  return new Promise((resolve, reject) => {
    const json = JSON.stringify(data);
    const u = new URL(url);
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname, method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(json) }
    }, res => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => {
        try { resolve({ status: res.statusCode, body: JSON.parse(b) }); }
        catch (e) { resolve({ status: res.statusCode, body: b }); }
      });
    });
    req.on('error', reject);
    req.write(json);
    req.end();
  });
}

function uploadDummyFile(url, name, size, content, extraQuery) {
  return new Promise((resolve, reject) => {
    const u = new URL(url + '/upload?name=' + encodeURIComponent(name) + '&size=' + size + (extraQuery ? '&' + extraQuery : ''));
    const req = http.request({
      hostname: u.hostname, port: u.port, path: u.pathname + u.search, method: 'POST',
      headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': size }
    }, res => {
      let b = '';
      res.on('data', c => b += c);
      res.on('end', () => resolve({ status: res.statusCode, body: b }));
    });
    req.on('error', reject);
    req.write(content);
    req.end();
  });
}

// --- Static tests (no server needed) ---
describe('Static validation', () => {
  it('server.js exists', () => {
    assert.ok(fs.existsSync(SERVER_FILE));
  });

  it('server.js compiles', () => {
    const code = fs.readFileSync(SERVER_FILE, 'utf8');
    assert.doesNotThrow(() => new vm.Script(code));
  });

  it('client.js exists and compiles', () => {
    assert.ok(fs.existsSync(CLIENT_FILE));
    const js = fs.readFileSync(CLIENT_FILE, 'utf8');
    assert.doesNotThrow(() => new vm.Script(js));
  });

  it('client.js has no template literal backtick issues', () => {
    const js = fs.readFileSync(CLIENT_FILE, 'utf8');
    // Should not have double-escaped backslashes from template processing
    assert.ok(!js.includes('\\\\\\\\'), 'client.js has over-escaped backslashes');
    assert.ok(!js.includes("split('\\\\\\\\\\\\\\\\')"), 'client.js has broken split patterns');
  });

  it('senderHtml uses __CLIENT_JS__ placeholder', () => {
    const code = fs.readFileSync(SERVER_FILE, 'utf8');
    assert.ok(code.includes('__CLIENT_JS__'), 'Missing __CLIENT_JS__ placeholder');
    assert.ok(code.includes("senderHtml.replace('__CLIENT_JS__', clientJs)"), 'Missing injection code');
  });

  it('senderHtml has all required DOM element IDs', () => {
    const code = fs.readFileSync(SERVER_FILE, 'utf8');
    const htmlStart = code.indexOf('const senderHtml = `') + 20;
    const htmlEnd = code.indexOf('`;', htmlStart);
    const html = code.substring(htmlStart, htmlEnd);

    const clientJs = fs.readFileSync(CLIENT_FILE, 'utf8');
    const ids = [...clientJs.matchAll(/getElementById\(['"](\w+)['"]\)/g)].map(m => m[1]);
    const dynamicIds = ['pickerHint', 'clearSel'];
    const missing = ids.filter(id => !html.includes('id="' + id + '"') && !dynamicIds.includes(id));
    assert.deepEqual(missing, [], `Missing element IDs: ${missing.join(', ')}`);
  });

  it('client.js split patterns are correct (not double-escaped)', () => {
    const js = fs.readFileSync(CLIENT_FILE, 'utf8');
    const splitPatterns = js.match(/split\([^)]+\)/g);
    assert.ok(splitPatterns, 'No split patterns found');
    // The normalizePath function should use split('\\').join('/')
    assert.ok(js.includes("split('\\\\').join('/')"), 'normalizePath should split on single backslash');
  });

  it('server.js has required endpoints', () => {
    const code = fs.readFileSync(SERVER_FILE, 'utf8');
    const endpoints = ['/drives', '/set-dest', '/dest-root', '/dir-tree', '/diff', '/upload', '/check', '/check-folder', '/log-events'];
    for (const ep of endpoints) {
      assert.ok(code.includes("'" + ep + "'") || code.includes('"' + ep + '"'), `Missing endpoint: ${ep}`);
    }
  });
});

// --- E2E tests (need running server) ---
describe('E2E tests', () => {
  let serverProc;

  before(async () => {
    serverProc = spawn(process.execPath, [SERVER_FILE], {
      stdio: ['ignore', 'pipe', 'pipe'],
      env: { ...process.env, PORT: String(TEST_PORT) }
    });
    // Wait for server to be ready
    for (let i = 0; i < 20; i++) {
      try {
        await fetchPage(SERVER_URL + '/dest-root');
        return;
      } catch(e) {
        await new Promise(r => setTimeout(r, 500));
      }
    }
    throw new Error('Server did not start within 10s');
  });

  after(() => {
    if (serverProc) serverProc.kill();
  });

  it('GET / returns sender page', async () => {
    const res = await fetchPage(SERVER_URL + '/');
    assert.equal(res.status, 200);
    assert.ok(res.body.includes('sendBtn'), 'Missing sendBtn');
    assert.ok(res.body.includes('stopBtn'), 'Missing stopBtn');
    assert.ok(res.body.includes('resendBtn'), 'Missing resendBtn');
    assert.ok(res.body.includes('skipPanel'), 'Missing skipPanel');
    assert.ok(res.body.includes('destBrowseBtn'), 'Missing destBrowseBtn');
  });

  it('GET /drives returns drive list', async () => {
    const res = await fetchPage(SERVER_URL + '/drives');
    assert.equal(res.status, 200);
    const drives = JSON.parse(res.body);
    assert.ok(Array.isArray(drives), 'Not an array');
    assert.ok(drives.length > 0, 'No drives');
    assert.ok(drives[0].letter, 'Missing letter property');
  });

  it('GET /dest-root returns current root', async () => {
    const res = await fetchPage(SERVER_URL + '/dest-root');
    assert.equal(res.status, 200);
    const data = JSON.parse(res.body);
    assert.ok(data.root, 'Missing root');
  });

  it('POST /set-dest changes root', async () => {
    const origRes = await fetchPage(SERVER_URL + '/dest-root');
    const origRoot = JSON.parse(origRes.body).root;

    const tmpRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ft-test-'));
    const setRes = await postJSON(SERVER_URL + '/set-dest', { root: tmpRoot });
    assert.equal(setRes.status, 200);
    assert.ok(setRes.body.root, 'Missing root in response');

    // Restore
    await postJSON(SERVER_URL + '/set-dest', { root: origRoot });
    try { fs.rmdirSync(tmpRoot); } catch(e) {}
  });

  it('GET /dir-tree returns subdirectories', async () => {
    const res = await fetchPage(SERVER_URL + '/dir-tree');
    assert.equal(res.status, 200);
    const dirs = JSON.parse(res.body);
    assert.ok(Array.isArray(dirs), 'Not an array');
  });

  it('GET /status returns status page', async () => {
    const res = await fetchPage(SERVER_URL + '/status');
    assert.equal(res.status, 200);
    assert.ok(res.body.includes('Receiver Status'), 'Missing title');
  });

  it('POST /upload saves file', async () => {
    const filename = 'test_upload_verify.txt';
    const content = 'Hello, test upload verification!';
    const size = Buffer.byteLength(content);

    const uploadRes = await uploadDummyFile(SERVER_URL, filename, size, content);
    assert.equal(uploadRes.status, 200);
    assert.ok(uploadRes.body.includes('Saved:'), 'Expected Saved response, got: ' + uploadRes.body);

    // Clean up if file exists (server saves to its current saveDir)
    const rootRes = await fetchPage(SERVER_URL + '/dest-root');
    const targetPath = path.join(JSON.parse(rootRes.body).root, filename);
    try { fs.unlinkSync(targetPath); } catch(e) {}
  });

  it('POST /check-folder returns folder status', async () => {
    const res = await postJSON(SERVER_URL + '/check-folder', { path: '' });
    assert.equal(res.status, 200);
    assert.ok(typeof res.body === 'object', 'Not an object');
  });

  it('GET /devices-ui returns connected devices page', async () => {
    const res = await fetchPage(SERVER_URL + '/devices-ui');
    assert.equal(res.status, 200);
    assert.ok(res.body.includes('File Share'), 'Missing File Share title');
    assert.ok(res.body.includes('deviceList'), 'Missing deviceList container');
    assert.ok(res.body.includes('histList'), 'Missing histList container');
  });

  it('Device flow: register, heartbeat, send, ack, unregister', async () => {
    // 1. Register Device A (PC)
    const regA = await postJSON(SERVER_URL + '/register', {
      id: 'test_dev_pc',
      name: 'Test PC',
      userAgent: 'Windows'
    });
    assert.equal(regA.status, 200);
    assert.equal(regA.body.id, 'test_dev_pc');
    assert.ok(Array.isArray(regA.body.devices));

    // 2. Register Device B (Mobile Phone)
    const regB = await postJSON(SERVER_URL + '/register', {
      id: 'test_dev_phone',
      name: 'Test Android Phone',
      userAgent: 'Android'
    });
    assert.equal(regB.status, 200);
    assert.equal(regB.body.id, 'test_dev_phone');

    // 3. GET /devices returns both
    const devListRes = await fetchPage(SERVER_URL + '/devices');
    assert.equal(devListRes.status, 200);
    const devs = JSON.parse(devListRes.body);
    assert.ok(devs.some(d => d.id === 'test_dev_pc'), 'PC missing from device list');
    assert.ok(devs.some(d => d.id === 'test_dev_phone'), 'Phone missing from device list');

    // 4. Heartbeat
    const hbRes = await postJSON(SERVER_URL + '/heartbeat', { id: 'test_dev_phone' });
    assert.equal(hbRes.status, 200);
    assert.equal(hbRes.body.success, true);

    // 5. Send files from PC to Phone
    const sendRes = await postJSON(SERVER_URL + '/send-to-device', {
      senderId: 'test_dev_pc',
      targetDeviceId: 'test_dev_phone',
      files: [{ name: 'sample.txt', size: 100 }]
    });
    assert.equal(sendRes.status, 200);
    assert.equal(sendRes.body.success, true);
    assert.ok(sendRes.body.transferId);
    const transferId = sendRes.body.transferId;

    // 6. Incoming queue on Phone
    const incRes = await fetchPage(SERVER_URL + '/incoming?deviceId=test_dev_phone');
    assert.equal(incRes.status, 200);
    const incTransfers = JSON.parse(incRes.body);
    assert.ok(incTransfers.some(t => t.id === transferId), 'Transfer missing in incoming queue');

    // 7. Accept transfer on Phone
    const ackRes = await postJSON(SERVER_URL + '/ack-transfer', {
      deviceId: 'test_dev_phone',
      transferId: transferId,
      action: 'accept'
    });
    assert.equal(ackRes.status, 200);
    assert.equal(ackRes.body.success, true);

    // 8. Transfer status is accepted
    const statusRes = await fetchPage(SERVER_URL + '/transfer-status?transferId=' + transferId);
    assert.equal(statusRes.status, 200);
    const statusData = JSON.parse(statusRes.body);
    assert.equal(statusData.status, 'accepted');

    // 9. Unregister devices
    await postJSON(SERVER_URL + '/unregister', { id: 'test_dev_pc' });
    await postJSON(SERVER_URL + '/unregister', { id: 'test_dev_phone' });
  });

  it('Preflight checks exact name + exact byte size at save destination', async () => {
    const origRes = await fetchPage(SERVER_URL + '/dest-root');
    const origRoot = JSON.parse(origRes.body).root;
    const tmpRoot = fs.mkdtempSync(path.join(require('os').tmpdir(), 'ft-preflight-'));
    try {
      const setRes = await postJSON(SERVER_URL + '/set-dest', { root: tmpRoot });
      assert.equal(setRes.status, 200);

      // Existing files at the exact save destination (including a subfolder)
      fs.writeFileSync(path.join(tmpRoot, 'exact.bin'), '1234567890'); // 10 bytes
      fs.writeFileSync(path.join(tmpRoot, 'diff.bin'), 'abc');         // 3 bytes
      fs.mkdirSync(path.join(tmpRoot, 'sub'), { recursive: true });
      fs.writeFileSync(path.join(tmpRoot, 'sub', 'nested.bin'), 'hello'); // 5 bytes

      const res = await postJSON(SERVER_URL + '/preflight', {
        files: [
          { name: 'exact.bin', size: 10 },       // exact duplicate
          { name: 'exact.bin', size: 11 },       // same name, different size -> NOT duplicate
          { name: 'diff.bin', size: 99 },        // same name, different size -> NOT duplicate
          { name: 'sub/nested.bin', size: 5 },   // exact duplicate in subfolder
          { name: 'missing.bin', size: 42 }      // missing
        ]
      });
      assert.equal(res.status, 200);
      const pf = res.body;
      assert.equal(pf.checkable, true);
      assert.equal(pf.destination, tmpRoot);
      assert.equal(pf.totalFiles, 5);
      assert.equal(pf.duplicateCount, 2);
      assert.equal(pf.duplicateSize, 15);
      assert.deepEqual(pf.duplicates.map(d => d.idx), [0, 3]);
      assert.equal(pf.differentSizeCount, 2);
      assert.equal(pf.toSendCount, 3);
      assert.deepEqual(pf.toSend.map(d => d.idx), [1, 2, 4]);

      // Legacy /diff stays compatible
      const diff = await postJSON(SERVER_URL + '/diff', [{ name: 'exact.bin', size: 10 }, { name: 'new.bin', size: 1 }]);
      assert.equal(diff.body.existCount, 1);
      assert.equal(diff.body.missingCount, 1);
      assert.equal(diff.body.missing[0].name, 'new.bin');

      // Server-side skip guard: exact duplicate is NOT overwritten, different size IS overwritten
      const skipRes = await uploadDummyFile(SERVER_URL, 'exact.bin', 10, 'XXXXXXXXXX', 'skipDuplicates=1');
      assert.equal(skipRes.status, 200);
      assert.ok(skipRes.body.includes('Skipped:'), 'Expected Skipped response');
      assert.equal(fs.readFileSync(path.join(tmpRoot, 'exact.bin'), 'utf8'), '1234567890');

      const overwriteRes = await uploadDummyFile(SERVER_URL, 'exact.bin', 11, 'ABCDEFGHIJK', 'skipDuplicates=1');
      assert.equal(overwriteRes.status, 200);
      assert.ok(overwriteRes.body.includes('Saved:'), 'Expected Saved response');
      assert.equal(fs.readFileSync(path.join(tmpRoot, 'exact.bin'), 'utf8'), 'ABCDEFGHIJK');
    } finally {
      await postJSON(SERVER_URL + '/set-dest', { root: origRoot });
      fs.rmSync(tmpRoot, { recursive: true, force: true });
    }
  });

  it('Preflight reports non-scannable receiver for remote device target', async () => {
    await postJSON(SERVER_URL + '/register', { id: 'pf_remote', name: 'Phone', isHost: false });
    const pf = await postJSON(SERVER_URL + '/preflight', {
      targetDeviceId: 'pf_remote',
      files: [{ name: 'a.bin', size: 1 }]
    });
    assert.equal(pf.body.checkable, false);
    assert.equal(pf.body.duplicateCount, 0);
    assert.equal(pf.body.toSendCount, 1);
    await postJSON(SERVER_URL + '/unregister', { id: 'pf_remote' });
  });

  it('Both UIs render the upfront preflight review section', async () => {
    const sender = await fetchPage(SERVER_URL + '/');
    assert.ok(sender.body.includes('id="preflightBox"'), 'Missing sender preflight section');
    assert.ok(sender.body.includes('id="startSendBtn"'), 'Missing explicit start button');
    assert.ok(sender.body.includes('id="destResetBtn"'), 'Missing sender reset button');
    assert.ok(sender.body.includes('id="pfEta"'), 'Missing sender ETA element');
    const devices = await fetchPage(SERVER_URL + '/devices-ui');
    assert.ok(devices.body.includes('id="preflightStep"'), 'Missing devices preflight section');
    assert.ok(devices.body.includes('id="pfSkipDup"'), 'Missing skip-duplicates toggle');
    assert.ok(devices.body.includes('id="saveResetBtn"'), 'Missing devices reset button');
    assert.ok(devices.body.includes('id="pfEta"'), 'Missing devices ETA element');
  });

  it('Prefs persist destPath and reset cleanly', async () => {
    const orig = await fetchPage(SERVER_URL + '/prefs');
    assert.equal(orig.status, 200);
    const origData = JSON.parse(orig.body);
    try {
      const save = await postJSON(SERVER_URL + '/prefs', { destPath: 'Photos/Trip', lastSpeedBps: 25000000 });
      assert.equal(save.status, 200);
      assert.equal(save.body.destPath, 'Photos/Trip');
      const readBack = await fetchPage(SERVER_URL + '/dest-root');
      const rb = JSON.parse(readBack.body);
      assert.equal(rb.destPath, 'Photos/Trip');
      const reset = await postJSON(SERVER_URL + '/prefs/reset', { resetRoot: true });
      assert.equal(reset.status, 200);
      assert.equal(reset.body.destPath, '');
    } finally {
      if (origData.saveDir) await postJSON(SERVER_URL + '/set-dest', { root: origData.saveDir, destPath: origData.destPath || '' });
    }
  });

  it('Remote receiver preflight checks duplicates on the receiver side', async () => {
    await postJSON(SERVER_URL + '/register', { id: 'pf_rx_dev', name: 'Phone RX', isHost: false });
    const pfPromise = postJSON(SERVER_URL + '/preflight', {
      targetDeviceId: 'pf_rx_dev',
      files: [
        { name: 'same.jpg', size: 100 },
        { name: 'new.jpg', size: 200 }
      ]
    });
    // Simulate receiver polling and returning exact duplicate index 0 from its own folder
    let polled = [];
    for (let i = 0; i < 20; i++) {
      const r = await fetchPage(SERVER_URL + '/preflight-poll?deviceId=pf_rx_dev');
      polled = JSON.parse(r.body);
      if (polled.length) break;
      await new Promise(res => setTimeout(res, 50));
    }
    assert.equal(polled.length, 1, 'Expected 1 pending preflight request');
    await postJSON(SERVER_URL + '/preflight-result', {
      reqId: polled[0].reqId,
      checkable: true,
      destination: 'Folder: Camera (on Phone RX)',
      duplicateIndices: [0],
      differentSizeIndices: []
    });
    const pf = await pfPromise;
    assert.equal(pf.status, 200);
    assert.equal(pf.body.checkable, true);
    assert.equal(pf.body.duplicateCount, 1);
    assert.equal(pf.body.duplicateSize, 100);
    assert.equal(pf.body.toSendCount, 1);
    assert.equal(pf.body.toSendSize, 200);
    assert.equal(pf.body.destination, 'Folder: Camera (on Phone RX)');
    await postJSON(SERVER_URL + '/unregister', { id: 'pf_rx_dev' });
  });
});
