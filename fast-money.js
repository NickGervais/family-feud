function createFastMoney(data) {
const entries = Array.isArray(data) && data.length && data[0] && typeof data[0].question === 'string' ? [data] : data;
const rounds = Array.isArray(entries) ? entries.map(round => Array.isArray(round) ? { questions: round } : round) : entries;
if (!Array.isArray(rounds) || rounds.length === 0 || rounds.length > 200 || rounds.some(round => !round || (round.title !== undefined && typeof round.title !== 'string') || !Array.isArray(round.questions) || round.questions.length !== 5 || round.questions.some(question =>
  !question || typeof question.question !== 'string' || !question.question.trim() ||
  !Array.isArray(question.answers) || !question.answers.length || question.answers.some(answer =>
    !answer || typeof answer.text !== 'string' || !answer.text.trim() || !Number.isSafeInteger(answer.points) || answer.points < 0 || answer.points > 100
  )
))) throw new Error('Each Fast Money round needs five questions with valid answers and point values from 0 to 100.');

function emptyPlayers() {
  return Array.from({ length: 2 }, () => Array.from({ length: 5 }, () => ({ text: '', points: 0, answerRevealed: false, pointsRevealed: false })));
}

const roundPlayers = rounds.map(() => emptyPlayers());
const roundHidden = rounds.map(() => false);
const state = { questions: rounds[0].questions, roundTitle: rounds[0].title || '', roundIndex: 0, roundCount: rounds.length, players: roundPlayers[0], playerOneHidden: false, sound: null, soundId: 0, soundAt: 0, timer: { visible: false, duration: 0, running: false, started: false, endsAt: 0 } };
let timerHandle;

function timerState() {
  const timer = state.timer;
  return {
    visible: timer.visible,
    duration: timer.duration,
    running: timer.running,
    started: timer.started,
    remainingMs: timer.running ? Math.max(0, timer.endsAt - Date.now()) : timer.started ? 0 : timer.duration * 1000
  };
}

function publicState() {
  const players = state.players.map((player, index) => player.map(answer => ({
    text: answer.answerRevealed && !(index === 0 && state.playerOneHidden) ? answer.text : null,
    points: answer.pointsRevealed && !(index === 0 && state.playerOneHidden) ? answer.points : null
  })));
  return {
    players,
    playerOneHidden: state.playerOneHidden,
    roundIndex: state.roundIndex,
    roundCount: state.roundCount,
    total: state.players.flat().reduce((sum, answer) => sum + (answer.pointsRevealed ? answer.points : 0), 0),
    sound: state.sound,
    soundId: state.soundId,
    soundAt: state.soundAt,
    timer: timerState()
  };
}

function exportState() {
  return { rounds, roundPlayers, roundHidden, roundIndex: state.roundIndex, timer: state.timer };
}

function stopTimer() {
  clearTimeout(timerHandle);
}

function restoreState(saved, onTimerEnd = () => {}) {
  if (!saved || !Number.isInteger(saved.roundIndex) || saved.roundIndex < 0 || saved.roundIndex >= rounds.length ||
      !Array.isArray(saved.roundPlayers) || saved.roundPlayers.length !== rounds.length ||
      !Array.isArray(saved.roundHidden) || saved.roundHidden.length !== rounds.length || !saved.timer ||
      saved.roundHidden.some(hidden => typeof hidden !== 'boolean') ||
      saved.roundPlayers.some(players => !Array.isArray(players) || players.length !== 2 || players.some(player =>
        !Array.isArray(player) || player.length !== 5 || player.some(answer => !answer || typeof answer.text !== 'string' || answer.text.length > 100 ||
          !Number.isInteger(answer.points) || answer.points < 0 || answer.points > 100 ||
          typeof answer.answerRevealed !== 'boolean' || typeof answer.pointsRevealed !== 'boolean')
      )) ||
      typeof saved.timer.visible !== 'boolean' || typeof saved.timer.running !== 'boolean' || typeof saved.timer.started !== 'boolean' ||
      ![0, 20, 25].includes(saved.timer.duration) || !Number.isFinite(saved.timer.endsAt) || saved.timer.endsAt < 0 ||
      (saved.timer.running && (!saved.timer.visible || !saved.timer.started))) {
    throw new Error('Invalid saved Fast Money game.');
  }
  clearTimeout(timerHandle);
  saved.roundPlayers.forEach((players, index) => { roundPlayers[index] = players; });
  saved.roundHidden.forEach((hidden, index) => { roundHidden[index] = hidden; });
  state.roundIndex = saved.roundIndex;
  state.questions = rounds[state.roundIndex].questions;
  state.roundTitle = rounds[state.roundIndex].title || '';
  state.players = roundPlayers[state.roundIndex];
  state.playerOneHidden = roundHidden[state.roundIndex];
  state.timer = { ...saved.timer };
  state.sound = null;
  state.soundAt = 0;
  if (state.timer.running) {
    const remaining = state.timer.endsAt - Date.now();
    if (remaining <= 0) state.timer.running = false;
    else timerHandle = setTimeout(() => {
      state.timer.running = false;
      state.sound = 'buzzer';
      state.soundId++;
      state.soundAt = Date.now();
      onTimerEnd();
    }, remaining);
  }
}

function applyAction(action, onTimerEnd = () => {}) {
  if (action.type === 'fastPlayIntro') {
    state.sound = 'intro';
    state.soundId++;
    state.soundAt = Date.now();
    return;
  }
  if (action.type === 'fastReset') {
    clearTimeout(timerHandle);
    state.timer = { visible: false, duration: 0, running: false, started: false, endsAt: 0 };
    state.players = roundPlayers[state.roundIndex] = emptyPlayers();
    state.playerOneHidden = roundHidden[state.roundIndex] = false;
    state.sound = null;
    state.soundAt = 0;
    return;
  }
  if (action.type === 'fastRound') {
    if (!Number.isInteger(action.index) || action.index < 0 || action.index >= rounds.length) throw new Error('Invalid Fast Money round.');
    if (action.index !== state.roundIndex) {
      clearTimeout(timerHandle);
      state.timer = { visible: false, duration: 0, running: false, started: false, endsAt: 0 };
      state.roundIndex = action.index;
      state.questions = rounds[action.index].questions;
      state.roundTitle = rounds[action.index].title || '';
      state.players = roundPlayers[action.index];
      state.playerOneHidden = roundHidden[action.index];
    }
    return;
  }
  if (action.type === 'fastSetPlayerOneHidden') {
    if (typeof action.hidden !== 'boolean') throw new Error('Invalid player visibility.');
    state.playerOneHidden = roundHidden[state.roundIndex] = action.hidden;
    return;
  }
  if (action.type === 'fastTimerReveal') {
    if (![20, 25].includes(action.seconds)) throw new Error('Invalid timer duration.');
    clearTimeout(timerHandle);
    state.timer = { visible: true, duration: action.seconds, running: false, started: false, endsAt: 0 };
    return;
  }
  if (action.type === 'fastTimerStart') {
    if (!state.timer.visible || state.timer.started) throw new Error('Reveal a timer before starting it.');
    state.timer.running = true;
    state.timer.started = true;
    state.timer.endsAt = Date.now() + state.timer.duration * 1000;
    timerHandle = setTimeout(() => {
      state.timer.running = false;
      state.sound = 'buzzer';
      state.soundId++;
      state.soundAt = Date.now();
      onTimerEnd();
    }, state.timer.duration * 1000);
    return;
  }
  if ((action.roundIndex !== undefined && action.roundIndex !== state.roundIndex) || !Number.isInteger(action.player) || action.player < 0 || action.player > 1 || !Number.isInteger(action.index) || action.index < 0 || action.index >= state.questions.length) throw new Error('Invalid Fast Money answer.');
  const answer = state.players[action.player][action.index];
  switch (action.type) {
    case 'fastSetText':
      if (answer.answerRevealed || typeof action.text !== 'string' || action.text.length > 100) throw new Error('Cannot change this answer.');
      answer.text = action.text;
      break;
    case 'fastSetPoints':
      if (answer.pointsRevealed || !Number.isInteger(action.points) || (action.points !== 0 && !state.questions[action.index].answers.some(option => option.points === action.points))) throw new Error('Invalid points for this answer.');
      answer.points = action.points;
      break;
    case 'fastRevealAnswer':
      if (answer.answerRevealed || !answer.text.trim()) throw new Error('Enter an answer before revealing it.');
      answer.answerRevealed = true;
      state.sound = 'review';
      state.soundId++;
      state.soundAt = Date.now();
      break;
    case 'fastRevealPoints':
      if (!answer.answerRevealed || answer.pointsRevealed) throw new Error('Reveal the answer first.');
      answer.pointsRevealed = true;
      state.sound = answer.points > 0 ? 'correct' : 'wrong';
      state.soundId++;
      state.soundAt = Date.now();
      break;
    default:
      throw new Error('Unknown Fast Money action.');
  }
}

return { state, publicState, timerState, applyAction, exportState, restoreState, stopTimer };
}

if (typeof module !== 'undefined' && module.exports) {
  const fs = require('node:fs');
  const path = require('node:path');
  const data = JSON.parse(fs.readFileSync(path.join(__dirname, 'questions', 'fast-money.txt'), 'utf8'));
  module.exports = createFastMoney(data);
}