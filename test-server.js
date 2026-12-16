const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const path = require('node:path');
const fs = require('node:fs');
const vm = require('node:vm');
const jsQR = require('jsqr');
const { PNG } = require('pngjs');
const fastMoney = require('./fast-money');

test('Fast Money saved games restore answers across rounds and a running timer', () => {
  const callbacks = new Map();
  let nextTimer = 0;
  const context = vm.createContext({
    setTimeout: callback => { callbacks.set(++nextTimer, callback); return nextTimer; },
    clearTimeout: id => callbacks.delete(id)
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'fast-money.js'), 'utf8'), context);
  const rounds = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions', 'fast-money.txt')));
  const first = context.createFastMoney(rounds);
  first.applyAction({ type: 'fastSetText', player: 0, index: 0, text: 'Christmas' });
  first.applyAction({ type: 'fastRevealAnswer', player: 0, index: 0 });
  first.applyAction({ type: 'fastSetPlayerOneHidden', hidden: true });
  first.applyAction({ type: 'fastRound', index: 1 });
  first.applyAction({ type: 'fastSetText', player: 1, index: 0, text: 'Candles' });
  first.applyAction({ type: 'fastTimerReveal', seconds: 20 });
  first.applyAction({ type: 'fastTimerStart' });
  const saved = JSON.parse(JSON.stringify(first.exportState()));
  const restored = context.createFastMoney(saved.rounds);
  let broadcasts = 0;
  restored.restoreState(saved, () => broadcasts++);
  assert.equal(restored.state.roundIndex, 1);
  assert.equal(restored.state.players[1][0].text, 'Candles');
  assert.equal(restored.state.timer.running, true);
  callbacks.get(nextTimer)();
  assert.equal(restored.state.timer.running, false);
  assert.equal(broadcasts, 1);
  restored.applyAction({ type: 'fastRound', index: 0 });
  assert.equal(restored.state.players[0][0].text, 'Christmas');
  assert.equal(restored.state.players[0][0].answerRevealed, true);
  assert.equal(restored.state.playerOneHidden, true);
  saved.timer.endsAt = Date.now() - 1;
  restored.restoreState(saved);
  assert.equal(restored.state.timer.running, false);
  saved.roundPlayers[0][0][0] = null;
  assert.throws(() => restored.restoreState(saved), /Invalid saved Fast Money game/);
});

test('embedded game shares rules, hides answers, and broadcasts Fast Money timer completion', () => {
  const callbacks = new Map();
  let nextTimer = 0;
  let broadcasts = 0;
  const context = vm.createContext({
    mainQuestions: JSON.parse(fs.readFileSync(path.join(__dirname, 'questions', '2026-12-12.txt'))),
    fastMoneyQuestions: JSON.parse(fs.readFileSync(path.join(__dirname, 'questions', 'fast-money.txt'))),
    setTimeout: callback => { callbacks.set(++nextTimer, callback); return nextTimer; },
    clearTimeout: id => callbacks.delete(id),
    iosBroadcast: () => broadcasts++
  });
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'fast-money.js'), 'utf8'), context);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'server.js'), 'utf8'), context);
  const game = context.iosGame;
  assert.ok(game.snapshot(false).answers.every(answer => answer === null));
  assert.equal(game.snapshot(true).rounds[0].answers[0].text, 'Carrot (nose)');
  game.applyAction({ type: 'reveal', index: 0 });
  assert.equal(game.snapshot(false).answers[0].text, 'Carrot (nose)');
  assert.equal(game.snapshot(false).answers[1], null);
  game.applyAction({ type: 'award', team: 0 });
  assert.equal(game.snapshot(false).scores[0], 46);
  game.applyAction({ type: 'fastSetText', player: 0, index: 0, text: 'Christmas' });
  assert.equal(game.snapshot(false).fastMoney.players[0][0].text, null);
  game.applyAction({ type: 'fastRevealAnswer', player: 0, index: 0 });
  assert.equal(game.snapshot(false).fastMoney.players[0][0].text, 'Christmas');
  game.applyAction({ type: 'fastTimerReveal', seconds: 20 });
  game.applyAction({ type: 'fastTimerStart' });
  callbacks.get(nextTimer)();
  assert.equal(game.snapshot(false).fastMoney.sound, 'buzzer');
  assert.equal(broadcasts, 1);
  assert.throws(() => game.applyAction({ type: 'round', index: -1 }), /Invalid round/);
  const saved = JSON.parse(JSON.stringify(game.exportGame()));
  game.startGame(context.mainQuestions, context.fastMoneyQuestions, 'New game');
  assert.equal(game.snapshot(true).scores[0], 0);
  assert.equal(game.snapshot(true).fastMoney.players[0][0].text, '');
  game.restoreGame(saved);
  assert.equal(game.snapshot(true).scores[0], 46);
  assert.equal(game.snapshot(false).answers[0].text, 'Carrot (nose)');
  assert.equal(game.snapshot(true).fastMoney.players[0][0].text, 'Christmas');
  saved.scores = [-1, 0];
  assert.throws(() => game.restoreGame(saved), /Invalid saved game/);
  assert.equal(game.snapshot(true).scores[0], 46);
});

test('Fast Money timer reveals, counts down, buzzes once, and cancels on reset', testContext => {
  testContext.mock.timers.enable(['setTimeout']);
  let now = 100000;
  testContext.mock.method(Date, 'now', () => now);
  let broadcasts = 0;
  assert.throws(() => fastMoney.applyAction({ type: 'fastTimerStart' }));
  assert.throws(() => fastMoney.applyAction({ type: 'fastTimerReveal', seconds: 15 }));
  fastMoney.applyAction({ type: 'fastTimerReveal', seconds: 20 });
  assert.equal(fastMoney.timerState().remainingMs, 20000);
  fastMoney.applyAction({ type: 'fastTimerStart' }, () => broadcasts++);
  assert.throws(() => fastMoney.applyAction({ type: 'fastTimerStart' }));
  now += 19000;
  testContext.mock.timers.tick(19000);
  assert.equal(fastMoney.timerState().remainingMs, 1000);
  assert.equal(broadcasts, 0);
  now += 1000;
  testContext.mock.timers.tick(1000);
  assert.equal(fastMoney.timerState().remainingMs, 0);
  assert.equal(fastMoney.state.sound, 'buzzer');
  assert.equal(broadcasts, 1);
  fastMoney.applyAction({ type: 'fastTimerReveal', seconds: 25 });
  fastMoney.applyAction({ type: 'fastTimerStart' }, () => broadcasts++);
  fastMoney.applyAction({ type: 'fastReset' });
  now += 25000;
  testContext.mock.timers.tick(25000);
  assert.equal(broadcasts, 1);
  assert.equal(fastMoney.timerState().visible, false);
});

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
  for (const name of ['correct', 'wrong', 'intro', 'review', 'round-win']) {
    const response = await fetch(`${base}/audio/${name}.mp3`);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'audio/mpeg');
    assert.deepEqual(Buffer.from(await response.arrayBuffer()), fs.readFileSync(path.join(__dirname, 'audio', `${name}.mp3`)));
  }
  assert.equal(initial.view, 'main');
  assert.equal((await action({ type: 'setView', view: 'fast-money' }, false)).status, 403);
  assert.equal((await action({ type: 'setView', view: 'invalid' })).status, 400);
  assert.equal((await action({ type: 'setView', view: 'fast-money' })).status, 204);
  assert.equal((await snapshot()).view, 'fast-money');
  assert.equal((await snapshot(true)).view, 'fast-money');
  assert.equal((await action({ type: 'setView', view: 'main' })).status, 204);
  assert.equal((await snapshot()).view, 'main');
  assert.equal(initial.roundIndex, 0);
  assert.equal(initial.question, undefined);
  assert.ok(initial.answers.every(answer => answer === null));
  const hostInitial = await snapshot(true);
  assert.equal(hostInitial.fileName, '2026-12-12.txt');
  assert.equal(hostInitial.rounds.length, 29);
  assert.equal(hostInitial.rounds[0].question, 'Name something people put on a snowman.');
  const firstAnswer = hostInitial.rounds[0].answers[0];
  assert.ok(firstAnswer.text);
  assert.equal((await action({ type: 'reveal', index: 0 }, false)).status, 403);
  assert.equal((await fetch(`${base}/questions.txt`)).status, 404);
  assert.equal((await fetch(`${base}/api/qr?index=0`)).status, 403);
  assert.equal((await fetch(`${base}/api/host-info?game=fast-money`)).status, 403);
  assert.equal((await fetch(`${base}/api/qr?game=fast-money&index=0`)).status, 403);
  const addresses = await (await fetch(`${base}/api/host-info`, { headers: { 'X-Host-Key': key } })).json();
  if (addresses.length) {
    const qrResponse = await fetch(`${base}/api/qr?index=0`, { headers: { 'X-Host-Key': key } });
    assert.equal(qrResponse.status, 200);
    const image = PNG.sync.read(Buffer.from(await qrResponse.arrayBuffer()));
    const decoded = jsQR(new Uint8ClampedArray(image.data), image.width, image.height);
    assert.equal(decoded.data, addresses[0]);
    const fastAddresses = await (await fetch(`${base}/api/host-info?game=fast-money`, { headers: { 'X-Host-Key': key } })).json();
    const fastUrl = new URL(fastAddresses[0]);
    assert.equal(fastUrl.pathname, '/fast-money/host');
    assert.equal(fastUrl.searchParams.get('key'), key);
    const fastQrResponse = await fetch(`${base}/api/qr?game=fast-money&index=0`, { headers: { 'X-Host-Key': key } });
    assert.equal(fastQrResponse.status, 200);
    const fastImage = PNG.sync.read(Buffer.from(await fastQrResponse.arrayBuffer()));
    assert.equal(jsQR(new Uint8ClampedArray(fastImage.data), fastImage.width, fastImage.height).data, fastAddresses[0]);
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

  const beforeCorrection = await snapshot();
  assert.equal((await action({ type: 'setStrikes', count: 1 }, false)).status, 403);
  for (const count of [0, 3, 1, 2]) {
    assert.equal((await action({ type: 'setStrikes', count })).status, 204);
    const corrected = await snapshot();
    assert.equal(corrected.strikes, count);
    assert.equal(corrected.strikeId, beforeCorrection.strikeId);
    assert.equal(corrected.soundId, beforeCorrection.soundId);
  }
  for (const count of [-1, 4, 1.5, '2', null]) {
    assert.equal((await action({ type: 'setStrikes', count })).status, 400);
  }
  assert.equal((await snapshot()).strikes, 2);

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

  const fastHost = (await snapshot(true)).fastMoney;
  assert.equal(fastHost.questions.length, 5);
  assert.equal(fastHost.roundTitle, 'Movies & Music');
  assert.equal((await snapshot()).fastMoney.questions, undefined);
  assert.equal((await action({ type: 'fastSetText', player: 0, index: 0, text: 'My answer' }, false)).status, 403);
  assert.equal((await action({ type: 'fastSetText', player: 0, index: 0, text: 'My answer' })).status, 204);
  assert.equal((await action({ type: 'fastSetPoints', player: 0, index: 0, points: 35 })).status, 204);
  assert.deepEqual((await snapshot()).fastMoney.players[0][0], { text: null, points: null });
  assert.equal((await action({ type: 'fastRevealPoints', player: 0, index: 0 })).status, 400);
  assert.equal((await action({ type: 'fastRevealAnswer', player: 0, index: 0 })).status, 204);
  let fastBoard = (await snapshot()).fastMoney;
  assert.deepEqual(fastBoard.players[0][0], { text: 'My answer', points: null });
  assert.equal(fastBoard.sound, 'review');
  assert.ok(fastBoard.soundRemaining > 0);
  assert.equal(fastBoard.total, 0);
  assert.equal((await action({ type: 'fastRevealPoints', player: 0, index: 0 })).status, 204);
  fastBoard = (await snapshot()).fastMoney;
  assert.equal(fastBoard.players[0][0].points, 35);
  assert.equal(fastBoard.total, 35);
  assert.equal(fastBoard.sound, 'correct');
  assert.equal((await action({ type: 'fastSetPlayerOneHidden', hidden: true }, false)).status, 403);
  assert.equal((await action({ type: 'fastSetPlayerOneHidden', hidden: 'yes' })).status, 400);
  assert.equal((await action({ type: 'fastSetPlayerOneHidden', hidden: true })).status, 204);
  fastBoard = (await snapshot()).fastMoney;
  assert.equal(fastBoard.playerOneHidden, true);
  assert.deepEqual(fastBoard.players[0][0], { text: null, points: null });
  assert.equal(fastBoard.total, 35);
  assert.equal((await snapshot(true)).fastMoney.players[0][0].text, 'My answer');
  assert.equal((await action({ type: 'fastSetPlayerOneHidden', hidden: false })).status, 204);
  assert.deepEqual((await snapshot()).fastMoney.players[0][0], { text: 'My answer', points: 35 });
  assert.equal((await action({ type: 'fastRevealPoints', player: 0, index: 0 })).status, 400);
  assert.equal((await action({ type: 'fastSetText', player: 1, index: 0, text: 'Another answer' })).status, 204);
  assert.equal((await action({ type: 'fastSetPoints', player: 1, index: 0, points: 99 })).status, 400);
  assert.equal((await action({ type: 'fastRevealAnswer', player: 1, index: 0 })).status, 204);
  assert.equal((await action({ type: 'fastRevealPoints', player: 1, index: 0 })).status, 204);
  fastBoard = (await snapshot()).fastMoney;
  assert.equal(fastBoard.players[1][0].points, 0);
  assert.equal(fastBoard.total, 35);
  assert.equal(fastBoard.sound, 'wrong');
  assert.equal((await action({ type: 'fastReset' })).status, 204);
  assert.equal((await snapshot()).fastMoney.roundCount, 3);
  assert.equal((await action({ type: 'fastRound', index: 1 }, false)).status, 403);
  assert.equal((await action({ type: 'fastRound', index: 3 })).status, 400);
  assert.equal((await action({ type: 'fastSetText', player: 0, index: 0, text: 'First round' })).status, 204);
  assert.equal((await action({ type: 'fastSetPlayerOneHidden', hidden: true })).status, 204);
  assert.equal((await action({ type: 'fastRound', index: 1 })).status, 204);
  assert.equal((await snapshot()).fastMoney.roundIndex, 1);
  assert.equal((await snapshot()).fastMoney.playerOneHidden, false);
  assert.equal((await snapshot(true)).fastMoney.questions[0].question, 'Name a gift people often re-gift.');
  assert.equal((await snapshot(true)).fastMoney.roundTitle, 'Gifts & Parties');
  assert.equal((await snapshot(true)).fastMoney.players[0][0].text, '');
  assert.equal((await action({ type: 'fastSetText', roundIndex: 0, player: 0, index: 0, text: 'Stale' })).status, 400);
  assert.equal((await action({ type: 'fastSetText', player: 0, index: 0, text: 'Second round' })).status, 204);
  assert.equal((await action({ type: 'fastRound', index: 0 })).status, 204);
  assert.equal((await snapshot(true)).fastMoney.players[0][0].text, 'First round');
  assert.equal((await snapshot()).fastMoney.playerOneHidden, true);
  assert.equal((await action({ type: 'fastReset' })).status, 204);
  assert.equal((await snapshot()).fastMoney.playerOneHidden, false);
  assert.equal((await action({ type: 'fastRound', index: 1 })).status, 204);
  assert.equal((await snapshot(true)).fastMoney.players[0][0].text, 'Second round');
  assert.equal((await action({ type: 'fastReset' })).status, 204);
  assert.equal((await action({ type: 'fastRound', index: 2 })).status, 204);
  assert.equal((await snapshot(true)).fastMoney.roundTitle, 'Quick Associations');
  assert.equal((await snapshot(true)).fastMoney.questions[0].question, 'Name a color associated with Christmas.');
  assert.equal((await action({ type: 'fastRound', index: 0 })).status, 204);
  assert.equal((await snapshot()).fastMoney.total, 0);
  assert.deepEqual((await snapshot()).fastMoney.players[0][0], { text: null, points: null });
  assert.equal((await action({ type: 'fastTimerReveal', seconds: 20 }, false)).status, 403);
  assert.equal((await action({ type: 'fastPlayIntro' }, false)).status, 403);
  const previousSoundId = (await snapshot()).fastMoney.soundId;
  assert.equal((await action({ type: 'fastPlayIntro' })).status, 204);
  assert.equal((await snapshot()).fastMoney.sound, 'intro');
  assert.equal((await snapshot()).fastMoney.soundId, previousSoundId + 1);
  assert.equal((await action({ type: 'fastTimerReveal', seconds: 25 })).status, 204);
  assert.equal((await snapshot()).fastMoney.timer.remainingMs, 25000);
  assert.equal((await snapshot(true)).fastMoney.timer.duration, 25);
  assert.equal((await action({ type: 'fastTimerStart' })).status, 204);
  const timer = (await snapshot()).fastMoney.timer;
  assert.equal(timer.running, true);
  assert.ok(timer.remainingMs > 0 && timer.remainingMs <= 25000);
  assert.equal((await action({ type: 'fastReset' })).status, 204);
});