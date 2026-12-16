const byId = id => document.getElementById(id);
const isHost = document.documentElement.dataset.view === 'host';
const hostKey = new URLSearchParams(isHost ? location.search : location.hash.slice(1)).get('key') || '';
const soundFiles = {
  intro: '/audio/intro.mp3',
  review: '/audio/review.mp3',
  correct: '/audio/correct.mp3',
  wrong: '/audio/wrong.mp3',
  buzzer: '/audio/wrong.mp3'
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
let state;
let actionQueue = Promise.resolve();
let soundId = null;
let soundRequestId = 0;
let boardReady = false;
let timerReceivedAt = 0;
let lastRoundIndex = null;
let lastPlayerOneHidden = false;
const pendingText = new Map();

function send(action) {
  if (['fastSetText', 'fastSetPoints', 'fastRevealAnswer', 'fastRevealPoints'].includes(action.type)) action.roundIndex = state.roundIndex;
  const request = actionQueue.then(async () => {
    const response = await fetch('/api/action', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Host-Key': hostKey },
      body: JSON.stringify(action)
    });
    if (!response.ok) throw new Error(await response.text());
    return true;
  }).catch(error => {
    alert(`Could not update Fast Money: ${error.message}`);
    return false;
  });
  actionQueue = request;
  return request;
}

function createHost(questions) {
  const container = byId('players');
  for (let player = 0; player < 2; player++) {
    const panel = document.createElement('section');
    panel.className = 'player-panel';
    const seconds = player === 0 ? 20 : 25;
    const timer = document.createElement('div');
    timer.className = 'timer-controls';
    timer.setAttribute('role', 'group');
    timer.setAttribute('aria-label', `Player ${player + 1} timer`);
    const revealTimer = document.createElement('button');
    revealTimer.type = 'button';
    revealTimer.textContent = `Reveal ${seconds} seconds`;
    revealTimer.addEventListener('click', () => send({ type: 'fastTimerReveal', seconds }));
    const startTimer = document.createElement('button');
    startTimer.type = 'button';
    startTimer.className = 'start-timer';
    startTimer.textContent = 'Start timer';
    startTimer.disabled = true;
    startTimer.addEventListener('click', () => send({ type: 'fastTimerStart' }));
    const timerOutput = document.createElement('output');
    timerOutput.hidden = true;
    timer.append(revealTimer, startTimer, timerOutput);
    panel.append(timer);
    const title = document.createElement('h3');
    title.className = 'player-title';
    title.innerHTML = `<span class="player-number">0${player + 1}</span> Player ${player === 0 ? 'one' : 'two'}`;
    panel.append(title);
    questions.forEach((question, index) => {
      const row = document.createElement('div');
      row.className = 'answer-row';
      const label = document.createElement('label');
      label.className = 'question-label';
      label.htmlFor = `answer-${player}-${index}`;
      const number = document.createElement('span');
      number.className = 'question-number';
      number.textContent = `0${index + 1}`;
      label.append(number, document.createTextNode(question.question));
      const entry = document.createElement('div');
      entry.className = 'entry-row';
      const input = document.createElement('input');
      input.id = label.htmlFor;
      input.maxLength = 100;
      input.placeholder = 'Player answer';
      input.autocomplete = 'off';
      input.addEventListener('dblclick', () => input.select());
      input.addEventListener('change', () => {
        const text = input.value;
        send({ type: 'fastSetText', player, index, text }).then(success => {
          if (!success && pendingText.get(input.id) === text) {
            pendingText.delete(input.id);
            renderHost();
          }
        });
      });
      input.addEventListener('input', () => {
        pendingText.set(input.id, input.value);
        revealAnswer.disabled = !input.value.trim();
      });
      input.addEventListener('keydown', event => {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        const next = byId(`answer-${player}-${index + 1}`);
        if (next && !next.disabled) next.focus();
        else input.blur();
      });
      const select = document.createElement('select');
      select.setAttribute('aria-label', `Player ${player + 1}, question ${index + 1} points`);
      select.add(new Option('No match — 0 points', '0'));
      question.answers.forEach(answer => select.add(new Option(`${answer.text} — ${answer.points} points`, String(answer.points))));
      select.addEventListener('change', () => send({ type: 'fastSetPoints', player, index, points: Number(select.value) }));
      entry.append(input, select);
      const actions = document.createElement('div');
      actions.className = 'reveal-actions';
      const revealAnswer = document.createElement('button');
      revealAnswer.type = 'button';
      revealAnswer.textContent = 'Reveal answer';
      revealAnswer.addEventListener('click', () => send({ type: 'fastRevealAnswer', player, index }));
      const revealPoints = document.createElement('button');
      revealPoints.type = 'button';
      revealPoints.textContent = 'Reveal points';
      revealPoints.addEventListener('click', () => send({ type: 'fastRevealPoints', player, index }));
      actions.append(revealAnswer, revealPoints);
      row.append(label, entry, actions);
      panel.append(row);
    });
    if (player === 0) {
      const visibility = document.createElement('button');
      visibility.type = 'button';
      visibility.id = 'player-one-visibility';
      visibility.className = 'visibility-button';
      visibility.addEventListener('click', () => send({ type: 'fastSetPlayerOneHidden', hidden: !state.playerOneHidden }));
      panel.append(visibility);
    }
    const soundtrack = document.createElement('button');
    soundtrack.type = 'button';
    soundtrack.className = 'soundtrack-button';
    soundtrack.textContent = 'Play Sound Track';
    soundtrack.addEventListener('click', () => send({ type: 'fastPlayIntro' }));
    panel.append(soundtrack);
    container.append(panel);
  }
}

function createBoard() {
  const rows = byId('tv-rows');
  for (let index = 0; index < 5; index++) {
    const row = document.createElement('div');
    row.className = 'tv-row';
    for (let player = 0; player < 2; player++) {
      const cell = document.createElement('div');
      cell.className = 'tv-cell';
      cell.innerHTML = '<div class="tv-answer"></div><div class="tv-points"></div>';
      row.append(cell);
    }
    rows.append(row);
  }
}

function fitAnswer(element) {
  element.style.fontSize = '';
  let fontSize = parseFloat(getComputedStyle(element).fontSize);
  while ((element.scrollHeight > element.clientHeight || element.scrollWidth > element.clientWidth) && fontSize > 5) {
    fontSize--;
    element.style.fontSize = `${fontSize}px`;
  }
}

function renderHost() {
  if (!byId('players').children.length) createHost(state.questions);
  byId('round-position').textContent = `ROUND ${state.roundIndex + 1} / ${state.roundCount}${state.roundTitle ? `: ${state.roundTitle}` : ''}`;
  byId('previous-round').disabled = state.roundIndex === 0;
  byId('next-round').disabled = state.roundIndex === state.roundCount - 1;
  byId('player-one-visibility').textContent = state.playerOneHidden ? 'Show player one on TV' : 'Hide player one on TV';
  byId('player-one-visibility').setAttribute('aria-pressed', String(state.playerOneHidden));
  state.players.forEach((answers, player) => answers.forEach((answer, index) => {
    const row = byId('players').children[player].querySelectorAll('.answer-row')[index];
    const input = row.querySelector('input');
    const select = row.querySelector('select');
    const buttons = row.querySelectorAll('button');
    if (pendingText.get(input.id) === answer.text) pendingText.delete(input.id);
    if (document.activeElement !== input && !pendingText.has(input.id)) input.value = answer.text;
    if (document.activeElement !== select) select.value = String(answer.points);
    input.disabled = answer.answerRevealed;
    select.disabled = answer.pointsRevealed;
    buttons[0].disabled = answer.answerRevealed || !input.value.trim();
    buttons[1].disabled = !answer.answerRevealed || answer.pointsRevealed;
    buttons[0].textContent = answer.answerRevealed ? 'Answer revealed' : 'Reveal answer';
    buttons[1].textContent = answer.pointsRevealed ? 'Points revealed' : 'Reveal points';
  }));
  byId('host-total').textContent = state.players.flat().reduce((sum, answer) => sum + (answer.pointsRevealed ? answer.points : 0), 0);
}

function renderBoard() {
  if (!byId('tv-rows').children.length) createBoard();
  state.players.forEach((answers, player) => answers.forEach((answer, index) => {
    const cell = byId('tv-rows').children[index].children[player];
    const text = cell.querySelector('.tv-answer');
    if (text.textContent !== (answer.text ?? '')) {
      text.textContent = answer.text ?? '';
      fitAnswer(text);
      text.classList.remove('revealing');
      if (answer.text !== null && boardReady && !(player === 0 && lastPlayerOneHidden && !state.playerOneHidden)) {
        void text.offsetWidth;
        text.classList.add('revealing');
      }
    }
    cell.querySelector('.tv-points').textContent = answer.points ?? '';
  }));
  byId('tv-total').textContent = state.total;
  lastPlayerOneHidden = state.playerOneHidden;
  boardReady = true;
}

function renderTimer() {
  if (!state) return;
  const timer = state.timer;
  const remaining = timer.running ? Math.max(0, timer.remainingMs - (performance.now() - timerReceivedAt)) : timer.remainingMs;
  const seconds = Math.ceil(remaining / 1000);
  if (isHost) {
    document.querySelectorAll('.player-panel').forEach((panel, player) => {
      const selected = timer.visible && timer.duration === (player === 0 ? 20 : 25);
      const output = panel.querySelector('output');
      output.hidden = !selected;
      output.textContent = seconds;
      panel.querySelector('.start-timer').disabled = !selected || timer.started;
    });
  } else {
    byId('tv-timer').hidden = !timer.visible;
    byId('tv-timer-value').textContent = seconds;
  }
}

setInterval(renderTimer, 100);

window.addEventListener('resize', () => {
  if (!isHost) document.querySelectorAll('.tv-answer').forEach(fitAnswer);
});

byId('main-link').href = isHost ? `/host?key=${encodeURIComponent(hostKey)}` : `/#key=${encodeURIComponent(hostKey)}`;
byId('tv-link').href = `/fast-money#key=${encodeURIComponent(hostKey)}`;
byId('fullscreen').addEventListener('click', async () => {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch (error) {
    alert('Fullscreen is not available in this browser.');
  }
});

if (isHost) {
  byId('previous-round').addEventListener('click', () => send({ type: 'fastRound', index: state.roundIndex - 1 }));
  byId('next-round').addEventListener('click', () => send({ type: 'fastRound', index: state.roundIndex + 1 }));
  byId('main-link').addEventListener('click', async event => {
    event.preventDefault();
    const destination = event.currentTarget.href;
    if (await send({ type: 'setView', view: 'main' })) location.href = destination;
  });
  byId('reset').addEventListener('click', () => {
    if (confirm('Reset all Fast Money answers and points?')) {
      pendingText.clear();
      send({ type: 'fastReset' });
    }
  });
} else {
  byId('main-link').hidden = !hostKey;
  byId('main-link').addEventListener('click', event => {
    event.preventDefault();
    send({ type: 'setView', view: 'main' });
  });
  byId('sound-toggle').addEventListener('click', async () => {
    const requestId = ++soundRequestId;
    try {
      await playAudio('correct');
      if (requestId === soundRequestId) {
        audio.pause();
        byId('sound-toggle').hidden = true;
      }
    } catch (error) {
      if (requestId === soundRequestId) byId('sound-toggle').title = 'Sound unavailable. Check your browser and internet connection.';
    }
  });
}

if (!isHost && hostKey) {
  const dialog = byId('qr-dialog');
  let addresses = [];
  let qrObjectUrl;
  let qrRequest = 0;
  async function showAddress(index) {
    const requestId = ++qrRequest;
    byId('qr-image').hidden = true;
    byId('qr-message').textContent = 'Loading QR code...';
    byId('qr-link').textContent = addresses[index];
    byId('qr-link').href = addresses[index];
    try {
      const response = await fetch(`/api/qr?game=fast-money&index=${index}`, { headers: { 'X-Host-Key': hostKey } });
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
  byId('show-qr').addEventListener('click', async () => {
    const requestId = ++qrRequest;
    dialog.showModal();
    byId('qr-message').textContent = 'Loading QR code...';
    try {
      const response = await fetch('/api/host-info?game=fast-money', { headers: { 'X-Host-Key': hostKey } });
      if (!response.ok) throw new Error('Invalid host link.');
      const loadedAddresses = await response.json();
      if (requestId !== qrRequest) return;
      addresses = loadedAddresses;
      const select = byId('qr-network');
      select.replaceChildren();
      addresses.forEach((address, index) => select.add(new Option(new URL(address).hostname, String(index))));
      byId('qr-network-label').hidden = addresses.length < 2;
      if (addresses.length) await showAddress(0);
      else byId('qr-message').textContent = 'Connect this laptop to Wi-Fi to get a phone link.';
    } catch (error) {
      if (requestId === qrRequest) byId('qr-message').textContent = 'Could not load the phone link. Restart the server and open the printed Fast Money TV address.';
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
  byId('show-qr').hidden = false;
}

const eventsUrl = isHost ? `/events?role=host&key=${encodeURIComponent(hostKey)}` : '/events';
const events = new EventSource(eventsUrl);
events.onmessage = event => {
  const game = JSON.parse(event.data);
  if (!isHost && game.view === 'main') {
    location.replace(`/#key=${encodeURIComponent(hostKey)}`);
    return;
  }
  const nextState = game.fastMoney;
  if (!isHost) {
    if (soundId !== null && nextState.soundId !== soundId && nextState.soundRemaining > 0 && soundFiles[nextState.sound]) {
      const requestId = ++soundRequestId;
      playAudio(nextState.sound).then(() => { if (requestId === soundRequestId) byId('sound-toggle').hidden = true; }).catch(() => { if (requestId === soundRequestId) byId('sound-toggle').hidden = false; });
      if (nextState.sound === 'buzzer') {
        const buzzerId = nextState.soundId;
        setTimeout(() => { if (soundId === buzzerId) audio.pause(); }, 800);
      }
    }
  }
  const firstState = soundId === null;
  soundId = nextState.soundId;
  const update = () => {
    state = nextState;
    if (lastRoundIndex !== state.roundIndex) {
      if (isHost) {
        pendingText.clear();
        byId('players').replaceChildren();
      } else boardReady = false;
      lastRoundIndex = state.roundIndex;
    }
    timerReceivedAt = performance.now();
    byId('connection-status').hidden = true;
    if (isHost) renderHost();
    else renderBoard();
    renderTimer();
  };
  if (!isHost && !firstState && window.__feudScheduleVisual) window.__feudScheduleVisual(update);
  else update();
};
events.onerror = () => {
  byId('connection-status').hidden = false;
  byId('connection-status').textContent = isHost ? 'Disconnected. Check your host link and Wi-Fi.' : 'Waiting for the game server...';
};