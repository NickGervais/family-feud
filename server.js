const isNode = typeof module !== 'undefined' && !!module.exports;
const http = isNode ? require('node:http') : null;
const fs = isNode ? require('node:fs') : null;
const path = isNode ? require('node:path') : null;
const os = isNode ? require('node:os') : null;
const crypto = isNode ? require('node:crypto') : null;
const QRCode = isNode ? require('qrcode') : null;
let fastMoney = isNode ? require('./fast-money') : createFastMoney(globalThis.fastMoneyQuestions);

const hostKey = isNode ? crypto.randomBytes(9).toString('base64url') : '';
const clients = new Set();
const files = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/host': ['index.html', 'text/html; charset=utf-8'],
  '/fast-money': ['fast-money.html', 'text/html; charset=utf-8'],
  '/fast-money/host': ['fast-money.html', 'text/html; charset=utf-8'],
  '/fast-money.js': ['fast-money-client.js', 'text/javascript; charset=utf-8'],
  '/fast-money.css': ['fast-money.css', 'text/css; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/style.css': ['style.css', 'text/css; charset=utf-8'],
  '/audio/correct.mp3': ['audio/correct.mp3', 'audio/mpeg'],
  '/audio/wrong.mp3': ['audio/wrong.mp3', 'audio/mpeg'],
  '/audio/intro.mp3': ['audio/intro.mp3', 'audio/mpeg'],
  '/audio/review.mp3': ['audio/review.mp3', 'audio/mpeg'],
  '/audio/round-win.mp3': ['audio/round-win.mp3', 'audio/mpeg'],
  '/round-light.svg': ['round-light.svg', 'image/svg+xml'],
  '/garland.svg': ['garland.svg', 'image/svg+xml'],
  '/garland-vertical.svg': ['garland-vertical.svg', 'image/svg+xml']
};

function validateRounds(rounds) {
  if (!Array.isArray(rounds) || rounds.length === 0 || rounds.length > 200) throw new Error('Provide between 1 and 200 rounds.');
  rounds.forEach((round, index) => {
    if (!round || typeof round.question !== 'string' || !round.question.trim()) throw new Error(`Round ${index + 1} needs a question.`);
    if (!Array.isArray(round.answers) || round.answers.length < 1 || round.answers.length > 8) throw new Error(`Round ${index + 1} needs between 1 and 8 answers.`);
    round.answers.forEach(answer => {
      if (!answer || typeof answer.text !== 'string' || !answer.text.trim() || !Number.isSafeInteger(answer.points) || answer.points < 0) throw new Error(`Each answer in round ${index + 1} needs text and a non-negative whole-number point value.`);
    });
  });
  return rounds;
}

const state = {
  view: 'main',
  rounds: validateRounds(isNode ? JSON.parse(fs.readFileSync(path.join(__dirname, 'questions', '2026-12-12.txt'), 'utf8')) : globalThis.mainQuestions),
  roundIndex: 0,
  revealed: [],
  strikes: 0,
  scores: [0, 0],
  teamNames: ['Team Holly', 'Team Jolly'],
  awarded: false,
  multiplier: 1,
  fileName: '2026-12-12.txt',
  boardVersion: 0,
  soundId: 0,
  sound: null,
  soundAt: 0,
  strikeId: 0,
  strikeAt: 0,
  strikeDisplayCount: 0,
  fastMoney: fastMoney.state
};

function roundPoints() {
  return state.revealed.reduce((total, index) => total + state.rounds[state.roundIndex].answers[index].points, 0);
}

function publicState() {
  const round = state.rounds[state.roundIndex];
  return {
    view: state.view,
    roundIndex: state.roundIndex,
    boardVersion: state.boardVersion,
    soundId: state.soundId,
    sound: state.sound,
    soundAt: state.soundAt,
    answers: round.answers.map((answer, index) => state.revealed.includes(index) ? answer : null),
    strikes: state.strikes,
    scores: state.scores,
    teamNames: state.teamNames,
    bank: roundPoints(),
    strikeId: state.strikeId,
    strikeAt: state.strikeAt,
    strikeDisplayCount: state.strikeDisplayCount,
    fastMoney: fastMoney.publicState()
  };
}

function snapshot(host) {
  const data = host ? state : publicState();
  return { ...data, fastMoney: { ...data.fastMoney, timer: fastMoney.timerState(), soundRemaining: Math.max(0, 2000 - (Date.now() - fastMoney.state.soundAt)) }, strikeRemaining: Math.max(0, 2000 - (Date.now() - state.strikeAt)), soundRemaining: Math.max(0, 2000 - (Date.now() - state.soundAt)) };
}

function sendState(client) {
  client.response.write(`data: ${JSON.stringify(snapshot(client.host))}\n\n`);
}

function broadcast() {
  for (const client of clients) sendState(client);
  if (!isNode) globalThis.iosBroadcast();
}

function exportGame() {
  return { ...state, fastMoney: fastMoney.exportState() };
}

function startGame(rounds, fastRounds, fileName) {
  const validatedRounds = validateRounds(rounds);
  const nextFastMoney = createFastMoney(fastRounds);
  fastMoney.stopTimer();
  fastMoney = nextFastMoney;
  Object.assign(state, {
    view: 'main', rounds: validatedRounds, roundIndex: 0, revealed: [], strikes: 0,
    scores: [0, 0], teamNames: ['Team Holly', 'Team Jolly'], awarded: false,
    multiplier: 1, fileName, boardVersion: state.boardVersion + 1,
    soundId: state.soundId, sound: null, soundAt: 0,
    strikeId: state.strikeId, strikeAt: 0, strikeDisplayCount: 0,
    fastMoney: fastMoney.state
  });
  broadcast();
}

function restoreGame(saved) {
  if (!saved || !saved.fastMoney || !Number.isInteger(saved.roundIndex) || !Array.isArray(saved.rounds) ||
      saved.roundIndex < 0 || saved.roundIndex >= saved.rounds.length || !Array.isArray(saved.revealed) ||
      saved.revealed.some(index => !Number.isInteger(index) || index < 0 || index >= saved.rounds[saved.roundIndex]?.answers?.length) ||
      new Set(saved.revealed).size !== saved.revealed.length ||
      !Array.isArray(saved.scores) || saved.scores.length !== 2 || saved.scores.some(score => !Number.isSafeInteger(score) || score < 0) ||
      !Array.isArray(saved.teamNames) || saved.teamNames.length !== 2 || saved.teamNames.some(name => typeof name !== 'string' || name.length > 20) ||
      !['main', 'fast-money'].includes(saved.view) || !Number.isInteger(saved.strikes) || saved.strikes < 0 || saved.strikes > 3 ||
      typeof saved.awarded !== 'boolean' || ![1, 2, 3].includes(saved.multiplier) || typeof saved.fileName !== 'string' ||
      !Number.isSafeInteger(saved.soundId) || !Number.isSafeInteger(saved.strikeId)) {
    throw new Error('Invalid saved game.');
  }
  validateRounds(saved.rounds);
  const nextFastMoney = createFastMoney(saved.fastMoney.rounds);
  nextFastMoney.restoreState(saved.fastMoney, broadcast);
  fastMoney.stopTimer();
  fastMoney = nextFastMoney;
  const boardVersion = state.boardVersion + 1;
  Object.assign(state, saved, { boardVersion, sound: null, soundAt: 0, strikeAt: 0, fastMoney: fastMoney.state });
  broadcast();
}

function hostAddresses(game = '') {
  const interfaces = Object.entries(os.networkInterfaces()).sort(([first], [second]) => Number(second === 'en0') - Number(first === 'en0'));
  const addresses = interfaces.flatMap(([, entries]) => entries || []).filter(address => address.family === 'IPv4' && !address.internal).map(address => address.address);
  const hostPath = game === 'fast-money' ? '/fast-money/host' : '/host';
  return [...new Set(addresses)].map(address => `http://${address}:${server.address().port}${hostPath}?key=${hostKey}`);
}

function resetRound() {
  state.boardVersion++;
  state.revealed = [];
  state.strikes = 0;
  state.awarded = false;
  state.multiplier = 1;
  state.strikeAt = 0;
}

function playSound(sound) {
  state.sound = sound;
  state.soundId++;
  state.soundAt = Date.now();
}

function applyAction(action) {
  if (typeof action.type === 'string' && action.type.startsWith('fast')) {
    fastMoney.applyAction(action, broadcast);
    return;
  }
  const team = action.team;
  const validTeam = team === 0 || team === 1;
  switch (action.type) {
    case 'setView':
      if (!['main', 'fast-money'].includes(action.view)) throw new Error('Invalid game view.');
      state.view = action.view;
      break;
    case 'reveal':
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.rounds[state.roundIndex].answers.length) throw new Error('Invalid answer.');
      if (!state.revealed.includes(action.index)) {
        state.revealed.push(action.index);
        playSound('correct');
      }
      break;
    case 'round':
      if (!Number.isInteger(action.index) || action.index < 0 || action.index >= state.rounds.length) throw new Error('Invalid round.');
      state.roundIndex = action.index;
      resetRound();
      break;
    case 'reset':
      resetRound();
      break;
    case 'strike':
      state.strikes = Math.min(state.strikes + 1, 3);
      state.strikeId++;
      state.strikeAt = Date.now();
      state.strikeDisplayCount = state.strikes;
      playSound('wrong');
      break;
    case 'setStrikes':
      if (!Number.isInteger(action.count) || action.count < 0 || action.count > 3) throw new Error('Invalid strike count.');
      state.strikes = action.count;
      break;
    case 'singleStrike':
      state.strikeId++;
      state.strikeAt = Date.now();
      state.strikeDisplayCount = 1;
      playSound('wrong');
      break;
    case 'sound':
      if (!['intro', 'review', 'round-win', 'wrong'].includes(action.sound)) throw new Error('Invalid sound.');
      playSound(action.sound);
      break;
    case 'adjustScore':
      if (!validTeam || ![-1, 1].includes(action.change)) throw new Error('Invalid score adjustment.');
      state.scores[team] = Math.max(0, state.scores[team] + action.change);
      break;
    case 'setScore':
      if (!validTeam || !Number.isSafeInteger(action.score) || action.score < 0) throw new Error('Invalid score.');
      state.scores[team] = action.score;
      break;
    case 'setName':
      if (!validTeam || typeof action.name !== 'string' || action.name.length > 20) throw new Error('Invalid team name.');
      state.teamNames[team] = action.name;
      break;
    case 'multiplier':
      if (state.awarded || ![1, 2, 3].includes(action.value)) throw new Error('Invalid multiplier.');
      state.multiplier = action.value;
      break;
    case 'award': {
      const points = roundPoints() * state.multiplier;
      if (!validTeam || state.awarded || points === 0 || !Number.isSafeInteger(state.scores[team] + points)) throw new Error('Cannot award these points.');
      state.scores[team] += points;
      state.awarded = true;
      break;
    }
    case 'load':
      state.rounds = validateRounds(action.rounds);
      state.roundIndex = 0;
      state.scores = [0, 0];
      state.fileName = typeof action.fileName === 'string' ? action.fileName.slice(0, 200) : 'Questions loaded';
      resetRound();
      break;
    default:
      throw new Error('Unknown action.');
  }
}

let server;
if (isNode) {
server = http.createServer((request, response) => {
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/events') {
    const host = url.searchParams.get('role') === 'host';
    if (host && url.searchParams.get('key') !== hostKey) {
      response.writeHead(403).end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
    const client = { response, host };
    clients.add(client);
    sendState(client);
    request.on('close', () => clients.delete(client));
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/host-info') {
    if (request.headers['x-host-key'] !== hostKey) {
      response.writeHead(403).end('Invalid host link.');
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }).end(JSON.stringify(hostAddresses(url.searchParams.get('game'))));
    return;
  }
  if (request.method === 'GET' && url.pathname === '/api/qr') {
    if (request.headers['x-host-key'] !== hostKey) {
      response.writeHead(403).end('Invalid host link.');
      return;
    }
    const index = Number(url.searchParams.get('index'));
    const address = Number.isInteger(index) && index >= 0 ? hostAddresses(url.searchParams.get('game'))[index] : undefined;
    if (!address) {
      response.writeHead(400).end('No network address available.');
      return;
    }
    QRCode.toBuffer(address, { width: 360, margin: 4, errorCorrectionLevel: 'M' }).then(image => {
      response.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'no-store' }).end(image);
    }).catch(() => response.writeHead(500).end('Unable to generate QR code.'));
    return;
  }
  if (request.method === 'POST' && url.pathname === '/api/action') {
    if (request.headers['x-host-key'] !== hostKey) {
      response.writeHead(403).end('Invalid host link.');
      return;
    }
    let body = '';
    request.on('data', chunk => {
      body += chunk;
      if (body.length > 1024 * 1024) request.destroy();
    });
    request.on('end', () => {
      try {
        applyAction(JSON.parse(body));
        broadcast();
        response.writeHead(204).end();
      } catch (error) {
        response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }).end(error.message);
      }
    });
    return;
  }
  const file = files[url.pathname];
  if (request.method !== 'GET' || !file) {
    response.writeHead(404).end('Not found');
    return;
  }
  fs.readFile(path.join(__dirname, file[0]), (error, content) => {
    if (error) response.writeHead(500).end('Unable to load file');
    else response.writeHead(200, { 'Content-Type': file[1], 'Cache-Control': 'no-store' }).end(content);
  });
});

server.listen(Number(process.env.PORT) || 0, '0.0.0.0', () => {
  const port = server.address().port;
  console.log(`TV board: http://localhost:${port}/#key=${hostKey}`);
  console.log(`Host on this laptop: http://localhost:${port}/host?key=${hostKey}`);
  console.log(`Fast Money TV: http://localhost:${port}/fast-money#key=${hostKey}`);
  console.log(`Fast Money host: http://localhost:${port}/fast-money/host?key=${hostKey}`);
  for (const address of hostAddresses()) console.log(`Host on your phone: ${address}`);
});
} else {
  globalThis.iosGame = { snapshot, applyAction, broadcast, exportGame, startGame, restoreGame };
}