const byId = id => document.getElementById(id);
const isHost = document.documentElement.dataset.view === 'host';
const hostKey = new URLSearchParams(isHost ? location.search : location.hash.slice(1)).get('key') || '';
document.getElementById('tv-fast-money').href = `/fast-money#key=${encodeURIComponent(hostKey)}`;
let state;
let lastStrikeId = 0;
let strikeTimer;
let actionQueue = Promise.resolve();
let lastBoardVersion = null;
let lastSoundId = null;
let soundEnabled = true;
let soundRequestId = 0;
let soundContext;
let flipBuffer;
let hasEnabledSound = false;
const soundFiles = {
  correct: '/audio/correct.mp3',
  wrong: '/audio/wrong.mp3',
  intro: '/audio/intro.mp3',
  review: '/audio/review.mp3',
  'round-win': '/audio/round-win.mp3'
};
const audioBySound = isHost ? {} : Object.fromEntries(Object.entries(soundFiles).map(([name, url]) => {
  const track = new Audio(url);
  track.preload = 'auto';
  track.load();
  return [name, track];
}));
let audio = null;

function playAudio(name) {
  if (audio) audio.pause();
  audio = audioBySound[name];
  audio.currentTime = 0;
  return audio.play();
}

async function playFlipSound() {
  if (!soundEnabled) return;
  const AudioContext = window.AudioContext || window.webkitAudioContext;
  if (!soundContext && AudioContext) soundContext = new AudioContext();
  if (!soundContext) return;
  if (soundContext.state !== 'running') {
    soundContext.resume().catch(() => {});
    byId('toggle-sound').hidden = false;
    return;
  }
  if (!flipBuffer) {
    flipBuffer = soundContext.createBuffer(1, Math.ceil(soundContext.sampleRate * 0.09), soundContext.sampleRate);
    const samples = flipBuffer.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  }
  const source = soundContext.createBufferSource();
  const filter = soundContext.createBiquadFilter();
  const volume = soundContext.createGain();
  const start = soundContext.currentTime;
  source.buffer = flipBuffer;
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1600, start);
  filter.frequency.exponentialRampToValueAtTime(800, start + 0.09);
  volume.gain.setValueAtTime(0.001, start);
  volume.gain.linearRampToValueAtTime(0.2, start + 0.008);
  volume.gain.exponentialRampToValueAtTime(0.001, start + 0.09);
  source.connect(filter).connect(volume).connect(soundContext.destination);
  source.start(start);
}

function send(action) {
  const request = actionQueue.then(async () => {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Host-Key': hostKey },
      body: JSON.stringify(action)
    });
    if (!response.ok) throw new Error(await response.text());
    return true;
  }).catch(error => {
    alert(`Could not update the game: ${error.message}`);
    return false;
  });
  actionQueue = request;
  return request;
}

function showStrike(count, duration) {
  const overlay = byId('strike-overlay');
  overlay.replaceChildren(...Array.from({ length: count }, () => {
    const mark = document.createElement('div');
    mark.className = 'strike-mark';
    return mark;
  }));
  overlay.classList.add('visible');
  clearTimeout(strikeTimer);
  strikeTimer = setTimeout(() => overlay.classList.remove('visible'), duration);
  byId('announcement').textContent = `${count} ${count === 1 ? 'X' : 'Xs'}`;
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) {
    alert('Fullscreen is not available in this browser.');
  }
}

byId('tv-fullscreen').addEventListener('click', toggleFullscreen);
document.addEventListener('fullscreenchange', () => {
  const label = document.fullscreenElement ? 'Exit fullscreen' : 'Enter fullscreen';
  byId('tv-fullscreen').title = label;
  byId('tv-fullscreen').setAttribute('aria-label', label);
});

function render() {
  const round = isHost ? state.rounds[state.roundIndex] : { answers: state.answers };
  const revealed = isHost ? new Set(state.revealed) : new Set(round.answers.flatMap((answer, index) => answer ? [index] : []));
  if (isHost) byId('question').textContent = round.question;
  else byId('tv-round').textContent = state.roundIndex + 1;
  const board = byId('board');
  if (state.boardVersion !== lastBoardVersion) {
    board.replaceChildren();
    board.style.setProperty('--board-rows', Math.ceil(round.answers.length / 2));
    round.answers.forEach((answer, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      if (!isHost) {
        button.classList.add('flipping-in');
        button.style.setProperty('--flip-delay', `${index * 150}ms`);
        button.addEventListener('animationstart', event => {
          if (event.animationName === 'board-flip') playFlipSound();
        });
      }
      for (const className of ['answer-number', 'answer-text', 'answer-points']) {
        const span = document.createElement('span');
        span.className = className;
        button.append(span);
      }
      button.addEventListener('click', () => send({ type: 'reveal', index }));
      board.append(button);
    });
    lastBoardVersion = state.boardVersion;
  }
  round.answers.forEach((answer, index) => {
    const button = board.children[index];
    const isRevealed = revealed.has(index);
    button.classList.add('answer');
    button.classList.toggle('revealed', isRevealed);
    button.classList.toggle('preview', isHost && !isRevealed);
    button.disabled = !isHost || isRevealed;
    button.setAttribute('aria-label', isRevealed ? `Answer ${index + 1}: ${answer.text}, ${answer.points} points` : isHost ? `Reveal answer ${index + 1}: ${answer.text}, ${answer.points} points` : `Concealed answer ${index + 1}`);
    button.querySelector('.answer-number').textContent = index + 1;
    button.querySelector('.answer-text').textContent = answer ? answer.text : '••••••';
    button.querySelector('.answer-points').textContent = answer ? answer.points : '–';
  });
  const bank = isHost ? [...revealed].reduce((total, index) => total + round.answers[index].points, 0) : state.bank;
  byId('bank').textContent = bank;
  byId('strike-indicators').textContent = '×'.repeat(state.strikes) + '·'.repeat(3 - state.strikes);
  byId('score-one').textContent = state.scores[0];
  byId('score-two').textContent = state.scores[1];
  ['one', 'two'].forEach((name, team) => {
    const input = byId(`team-${name}-name`);
    if (document.activeElement !== input) input.value = state.teamNames[team];
    input.readOnly = !isHost;
  });
  if (!isHost) {
    if (window.__feudFitBoard) window.__feudFitBoard();
    return;
  }
  byId('round-position').textContent = `${state.roundIndex + 1} / ${state.rounds.length}`;
  byId('set-score-one').placeholder = state.scores[0];
  byId('set-score-two').placeholder = state.scores[1];
  byId('previous').disabled = state.roundIndex === 0;
  byId('next').disabled = state.roundIndex === state.rounds.length - 1;
  byId('award-one').textContent = `← ${state.teamNames[0].trim() || 'Team 1'}`;
  byId('award-two').textContent = `${state.teamNames[1].trim() || 'Team 2'} →`;
  byId('award-one').disabled = state.awarded || bank === 0;
  byId('award-two').disabled = state.awarded || bank === 0;
  byId('multiplier').disabled = state.awarded;
  document.querySelector(`input[name="multiplier"][value="${state.multiplier}"]`).checked = true;
  document.querySelector(`input[name="strike-count"][value="${state.strikes}"]`).checked = true;
  byId('file-name').textContent = state.fileName;
}

function setConnected(connected) {
  byId('connection-status').hidden = connected;
  byId('connection-status').textContent = isHost ? 'Disconnected. Check your host link and Wi-Fi.' : 'Waiting for the game server...';
  if (isHost) {
    document.querySelector('main').inert = !connected;
    byId('control-content').inert = !connected;
  }
}

if (isHost) {
  byId('fast-money-link').href = `/fast-money/host?key=${encodeURIComponent(hostKey)}`;
  byId('fast-money-link').addEventListener('click', async event => {
    event.preventDefault();
    const destination = event.currentTarget.href;
    if (await send({ type: 'setView', view: 'fast-money' })) location.href = destination;
  });
  byId('previous').addEventListener('click', () => send({ type: 'round', index: state.roundIndex - 1 }));
  byId('next').addEventListener('click', () => send({ type: 'round', index: state.roundIndex + 1 }));
  byId('reset-round').addEventListener('click', () => send({ type: 'reset' }));
  byId('strike').addEventListener('click', () => send({ type: 'strike' }));
  byId('single-strike').addEventListener('click', () => send({ type: 'singleStrike' }));
  document.querySelectorAll('input[name="strike-count"]').forEach(input => input.addEventListener('change', () => send({ type: 'setStrikes', count: Number(input.value) })));
  document.querySelectorAll('[data-sound]').forEach(button => button.addEventListener('click', () => send({ type: 'sound', sound: button.dataset.sound })));
  document.querySelectorAll('[data-score]').forEach(button => button.addEventListener('click', () => send({ type: 'adjustScore', team: Number(button.dataset.score), change: Number(button.dataset.change) })));
  document.querySelectorAll('.score-set').forEach(form => form.addEventListener('submit', async event => {
    event.preventDefault();
    const input = form.querySelector('input');
    if (!input.validity.valid || !Number.isSafeInteger(input.valueAsNumber)) return;
    if (await send({ type: 'setScore', team: Number(form.dataset.team), score: input.valueAsNumber })) input.value = '';
  }));
  ['one', 'two'].forEach((name, team) => {
    byId(`team-${name}-name`).addEventListener('change', event => send({ type: 'setName', team, name: event.target.value }));
    byId(`award-${name}`).addEventListener('click', () => send({ type: 'award', team }));
  });
  document.querySelectorAll('input[name="multiplier"]').forEach(input => input.addEventListener('change', () => send({ type: 'multiplier', value: Number(input.value) })));
  byId('file-input').addEventListener('change', async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      const rounds = JSON.parse(await file.text());
      await send({ type: 'load', rounds, fileName: file.name });
    } catch (error) {
      alert(`Could not load question file: ${error.message}`);
    }
    event.target.value = '';
  });
  byId('fullscreen').addEventListener('click', toggleFullscreen);
  byId('toggle-controls').addEventListener('click', event => {
    const content = byId('control-content');
    content.hidden = !content.hidden;
    event.currentTarget.setAttribute('aria-expanded', String(!content.hidden));
    event.currentTarget.textContent = content.hidden ? 'Show controls ↓' : 'Hide controls ↑';
  });
  fetch('/api/host-info', { headers: { 'X-Host-Key': hostKey } }).then(response => {
    if (!response.ok) throw new Error('Invalid host link.');
    return response.json();
  }).then(addresses => {
    const container = byId('host-addresses');
    container.replaceChildren();
    if (!addresses.length) container.textContent = 'Connect this laptop to Wi-Fi to get a phone link.';
    addresses.forEach(address => {
      const link = document.createElement('a');
      link.href = address;
      link.textContent = address;
      container.append(link);
    });
  }).catch(() => { byId('host-addresses').textContent = 'Could not load the phone link.'; });
}

if (!isHost) {
  byId('tv-fast-money').hidden = !hostKey;
  byId('tv-fast-money').addEventListener('click', event => {
    event.preventDefault();
    send({ type: 'setView', view: 'fast-money' });
  });
}

if (!isHost) {
  const toggle = byId('toggle-sound');
  toggle.addEventListener('click', async () => {
    const requestId = ++soundRequestId;
    const AudioContext = window.AudioContext || window.webkitAudioContext;
    if (AudioContext) {
      if (!soundContext) soundContext = new AudioContext();
      soundContext.resume().catch(() => {});
    }
    try {
      await playAudio('correct');
      if (requestId === soundRequestId) {
        audio.pause();
        toggle.hidden = true;
        if (!hasEnabledSound && state && state.answers.every(answer => !answer) && state.strikes === 0) {
          lastBoardVersion = null;
          render();
        }
        hasEnabledSound = true;
      }
    } catch (error) {
      if (requestId === soundRequestId) {
        toggle.title = 'Sound unavailable. Check your browser and internet connection.';
      }
    }
  });
}

if (!isHost && hostKey) {
  const qrButton = byId('show-qr');
  const dialog = byId('qr-dialog');
  let addresses = [];
  let qrObjectUrl;
  let qrRequest = 0;
  async function showAddress(index) {
    const requestId = ++qrRequest;
    byId('qr-image').hidden = true;
    byId('qr-message').textContent = 'Loading QR code...';
    const address = addresses[index];
    byId('qr-link').textContent = address;
    byId('qr-link').href = address;
    try {
      const response = await fetch(`/api/qr?index=${index}`, { headers: { 'X-Host-Key': hostKey } });
      if (!response.ok) throw new Error('QR code unavailable.');
      const blob = await response.blob();
      if (requestId !== qrRequest) return;
      if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
      qrObjectUrl = URL.createObjectURL(blob);
      byId('qr-image').src = qrObjectUrl;
      byId('qr-image').hidden = false;
      byId('qr-message').textContent = 'Scan with your phone on the same Wi-Fi.';
    } catch (error) {
      if (requestId === qrRequest) byId('qr-message').textContent = 'Could not load QR code. Use the link below.';
    }
  }
  qrButton.addEventListener('click', async () => {
    dialog.showModal();
    try {
      const response = await fetch('/api/host-info', { headers: { 'X-Host-Key': hostKey } });
      if (!response.ok) throw new Error('Invalid host link.');
      addresses = await response.json();
      const select = byId('qr-network');
      select.replaceChildren();
      addresses.forEach((address, index) => {
        const option = document.createElement('option');
        option.value = index;
        option.textContent = new URL(address).hostname;
        select.append(option);
      });
      byId('qr-network-label').hidden = addresses.length < 2;
      if (addresses.length) await showAddress(0);
      else byId('qr-message').textContent = 'Connect this laptop to Wi-Fi to get a phone link.';
    } catch (error) {
      byId('qr-message').textContent = 'Could not load the phone link. Restart the server and open the printed TV address.';
    }
  });
  byId('qr-network').addEventListener('change', event => showAddress(Number(event.target.value)));
  byId('close-qr').addEventListener('click', () => dialog.close());
  dialog.addEventListener('close', () => {
    qrRequest++;
    if (qrObjectUrl) URL.revokeObjectURL(qrObjectUrl);
    qrObjectUrl = undefined;
    byId('qr-image').hidden = true;
    byId('qr-link').removeAttribute('href');
    byId('qr-link').textContent = '';
  });
  qrButton.hidden = false;
}

setConnected(false);
if (location.protocol === 'file:') {
  byId('connection-status').textContent = 'Start the game server to open the board.';
} else {
  const eventsUrl = isHost ? `/events?role=host&key=${encodeURIComponent(hostKey)}` : '/events';
  const events = new EventSource(eventsUrl);
  events.onmessage = event => {
    const nextState = JSON.parse(event.data);
    if (!isHost && nextState.view === 'fast-money') {
      location.replace(`/fast-money#key=${encodeURIComponent(hostKey)}`);
      return;
    }
    if (!isHost && soundEnabled && lastSoundId !== null && nextState.soundId !== lastSoundId && nextState.soundRemaining > 0 && soundFiles[nextState.sound]) {
      const requestId = ++soundRequestId;
      playAudio(nextState.sound).then(() => {
        if (requestId === soundRequestId) byId('toggle-sound').hidden = true;
      }).catch(() => {
        if (requestId !== soundRequestId) return;
        byId('toggle-sound').hidden = false;
      });
    }
    const firstState = lastSoundId === null;
    lastSoundId = nextState.soundId;
    const update = () => {
      state = nextState;
      setConnected(true);
      render();
      if (state.strikeId !== lastStrikeId && state.strikeRemaining > 0) showStrike(state.strikeDisplayCount, state.strikeRemaining);
      lastStrikeId = state.strikeId;
    };
    if (!isHost && !firstState && window.__feudScheduleVisual) window.__feudScheduleVisual(update);
    else update();
  };
  events.onerror = () => setConnected(false);
}