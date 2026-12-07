const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');

test('host actions synchronize while unrevealed answers stay private', async testContext => {
  const server = spawn(process.execPath, [path.join(__dirname, 'server.js')], { env: { ...process.env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  testContext.after(() => server.kill());
  const lines = readline.createInterface({ input: server.stdout });
  const hostUrl = await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Server did not start')), 5000);
    server.on('error', reject);
    server.on('exit', code => reject(new Error(`Server exited: ${code}`)));
    lines.on('line', line => {
      if (line.startsWith('Host on this laptop: ')) {
        clearTimeout(timer);
        resolve(new URL(line.slice('Host on this laptop: '.length)));
      }
    });
  });
  const base = hostUrl.origin;
  const key = hostUrl.searchParams.get('key');

  async function snapshot(host = false) {
    const response = await fetch(`${base}/events${host ? `?role=host&key=${key}` : ''}`);
    assert.equal(response.status, 200);
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let message = '';
    while (!message.includes('\n\n')) message += decoder.decode((await reader.read()).value, { stream: true });
    await reader.cancel();
    return JSON.parse(message.slice('data: '.length, message.indexOf('\n\n')));
  }

  async function action(payload, authorized = true) {
    return fetch(`${base}/api/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...(authorized ? { 'X-Host-Key': key } : {}) },
      body: JSON.stringify(payload)
    });
  }

  const initial = await snapshot();
  assert.equal(initial.roundIndex, 0);
  assert.equal(initial.question, undefined);
  assert.ok(initial.answers.every(answer => answer === null));
  const firstAnswer = (await snapshot(true)).rounds[0].answers[0];
  assert.ok(firstAnswer.text);
  assert.equal((await action({ type: 'reveal', index: 0 }, false)).status, 403);
  assert.equal((await fetch(`${base}/questions.txt`)).status, 404);
  assert.equal((await fetch(`${base}/api/qr?index=0`)).status, 403);
  const addresses = await (await fetch(`${base}/api/host-info`, { headers: { 'X-Host-Key': key } })).json();
  if (addresses.length) {
    const qrResponse = await fetch(`${base}/api/qr?index=0`, { headers: { 'X-Host-Key': key } });
    assert.equal(qrResponse.status, 200);
    const image = PNG.sync.read(Buffer.from(await qrResponse.arrayBuffer()));
    const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    assert.equal(decoded.data, addresses[0]);
  }

  assert.equal((await action({ type: 'reveal', index: 0 })).status, 204);
  const revealed = await snapshot();
  assert.deepEqual(revealed.answers[0], firstAnswer);
  assert.equal(revealed.sound, 'correct');
  assert.equal(revealed.soundId, 1);
  assert.equal((await action({ type: 'reveal', index: 0 })).status, 204);
  assert.equal((await snapshot()).soundId, 1);
  assert.equal((await action({ type: 'multiplier', value: 3 })).status, 204);
  assert.equal((await action({ type: 'award', team: 0 })).status, 204);
  assert.equal((await snapshot()).scores[0], firstAnswer.points * 3);
  assert.equal((await action({ type: 'award', team: 0 })).status, 400);
  assert.equal((await action({ type: 'setScore', team: 1, score: 42 })).status, 204);
  assert.equal((await action({ type: 'strike' })).status, 204);
  assert.equal((await action({ type: 'strike' })).status, 204);
  const updated = await snapshot();
  assert.equal(updated.scores[1], 42);
  assert.equal(updated.strikes, 2);
  assert.equal(updated.strikeId, 2);
  assert.equal(updated.strikeDisplayCount, 2);
  assert.equal(updated.sound, 'wrong');
  assert.equal(updated.soundId, 3);
  assert.equal((await action({ type: 'singleStrike' })).status, 204);
  const singleStrike = await snapshot();
  assert.equal(singleStrike.strikes, 2);
  assert.equal(singleStrike.strikeId, 3);
  assert.equal(singleStrike.strikeDisplayCount, 1);
  assert.equal(singleStrike.sound, 'wrong');
  assert.equal(singleStrike.soundId, 4);
  assert.equal((await action({ type: 'sound', sound: 'wrong' })).status, 204);
  const soundOnly = await snapshot();
  assert.equal(soundOnly.strikeId, singleStrike.strikeId);
  assert.equal(soundOnly.strikes, singleStrike.strikes);
  assert.equal(soundOnly.soundId, singleStrike.soundId + 1);
  for (const sound of ['intro', 'review', 'round-win']) {
    assert.equal((await action({ type: 'sound', sound })).status, 204);
    assert.equal((await snapshot()).sound, sound);
  }
  assert.equal((await action({ type: 'sound', sound: 'invalid' })).status, 400);

  assert.equal((await action({ type: 'round', index: 1 })).status, 204);
  const next = await snapshot(true);
  const nextBoard = await snapshot();
  assert.equal(nextBoard.roundIndex, 1);
  assert.ok(nextBoard.boardVersion > initial.boardVersion);
  assert.equal(next.multiplier, 1);
  assert.equal(next.strikes, 0);
  assert.deepEqual(next.revealed, []);
  assert.equal((await action({ type: 'load', rounds: [{ question: 'Custom?', answers: [{ text: 'Private', points: 10 }] }], fileName: 'custom.txt' })).status, 204);
  assert.deepEqual((await snapshot()).answers, [null]);
  assert.equal((await snapshot(true)).rounds[0].answers[0].text, 'Private');
  const answers = Array.from({ length: 8 }, (_, index) => ({ text: `Answer ${index + 1}`, points: index + 1 }));
  assert.equal((await action({ type: 'load', rounds: [{ question: 'Eight answers?', answers }] })).status, 204);
  assert.equal((await action({ type: 'reveal', index: 7 })).status, 204);
  assert.equal((await snapshot()).answers[7].text, 'Answer 8');
  assert.equal((await action({ type: 'load', rounds: [{ question: 'Too many?', answers: [...answers, { text: 'Extra', points: 1 }] }] })).status, 400);
});