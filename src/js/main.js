// Vstupní bod: propojí logiku (core), počítačového soupeře (ai) a vykreslení (ui).
// Režimy: člověk proti počítači (člověk = Hráč 1, modrý, brání dolní bránu),
// dva hráči na jednom zařízení, nebo počítač proti počítači (po otočkách na povel tlačítka).

import { createGame, undoTurn } from './core/game.js';
import { createRenderer, PLAYER_COLORS } from './ui/renderer.js';
import { bindInput, DIRECTION_LABELS } from './ui/input.js';
import { chooseMove, LEVELS } from './ai/ai.js';

const HUMAN = 1;
const AI = 2;
const AUTO_MOVE_DELAY = 400; // ms – jediný možný tah člověka
const AI_MOVE_DELAY = 600;   // ms – aby bylo vidět, že počítač „přemýšlí“
const STEP_PAUSE = 300;      // ms – pauza mezi jednotlivými kroky (odrazy) v režimu počítač proti počítači

const canvas = document.getElementById('pitch');
const statusEl = document.getElementById('status');
const newBtn = document.getElementById('new-game');
const undoBtn = document.getElementById('undo');
const modeSel = document.getElementById('mode');
const levelSel = document.getElementById('level');
const levelLabel = document.getElementById('level-label');
const levelText = document.getElementById('level-text');
const levelBlueSel = document.getElementById('level-blue');
const levelBlueLabel = document.getElementById('level-blue-label');
const nextBtn = document.getElementById('next-move');
const hintsBox = document.getElementById('hints');
const rulesBtn = document.getElementById('rules-btn');
const rulesDialog = document.getElementById('rules');

rulesBtn.addEventListener('click', () => rulesDialog.showModal());
// zavření kliknutím mimo okno
rulesDialog.addEventListener('click', (ev) => {
  if (ev.target === rulesDialog) rulesDialog.close();
});

// Nápověda tahů (kuličky s písmeny kláves) – ve výchozím stavu vypnutá, volba se pamatuje.
try {
  hintsBox.checked = localStorage.getItem('fotbal.hints') === '1';
} catch { /* localStorage nemusí být dostupné */ }

for (const [id, lv] of Object.entries(LEVELS)) {
  levelSel.add(new Option(`${id} – ${lv.name}`, id));
  levelBlueSel.add(new Option(`${id} – ${lv.name}`, id));
}
levelSel.value = '3';
levelBlueSel.value = '3';

const renderer = createRenderer(canvas);
let game;
let mode = 'ai';          // 'ai' (člověk proti počítači) | 'two' | 'cvc' (počítač proti počítači)
let levels = { 1: 3, 2: 3 }; // úroveň počítače za Hráče 1 (modrý) a Hráče 2 (červený)
let hover = null;
let note = '';
let autoEnabled = true;   // po „Zpět“ se vypne, jinak by hra krok hned zopakovala
let timer = null;         // automatický tah člověka / tah počítače
let busy = false;         // odehrává se otočka v režimu počítač proti počítači
let progress = '';        // průběh právě odehrávané otočky (kroky, odrazy)

const isAiTurn = () => mode === 'ai' && game.state.winner === null && game.state.currentPlayer === AI;
// při otevřených pravidlech a v režimu počítač proti počítači se tahy z myši ani klávesnice neprovádějí
const humanMoves = () => (mode === 'cvc' || isAiTurn() || rulesDialog.open ? [] : game.legalMoves());

const colorName = (p) => (p === 1 ? 'Modrý' : 'Červený');
const computerName = (p) => `${colorName(p)} počítač (${levels[p]} – ${LEVELS[levels[p]].name})`;

function playerName(p) {
  if (mode === 'cvc') return computerName(p);
  if (mode === 'ai') return p === HUMAN ? 'Ty (modrý, útočíš nahoru)' : 'Počítač (červený)';
  return p === 1 ? 'Hráč 1 (modrý, útočí nahoru)' : 'Hráč 2 (červený, útočí dolů)';
}

function cancelTimer() {
  clearTimeout(timer);
  timer = null;
}

function newGame() {
  cancelTimer();
  mode = modeSel.value;
  levels = { 1: Number(levelBlueSel.value), 2: Number(levelSel.value) };
  levelLabel.hidden = mode === 'two';
  levelBlueLabel.hidden = mode !== 'cvc';
  levelText.textContent = mode === 'cvc' ? 'Červený' : 'Obtížnost';
  nextBtn.hidden = mode !== 'cvc';
  busy = false;
  game = createGame({ startingPlayer: Math.random() < 0.5 ? 1 : 2 });
  hover = null;
  note = '';
  autoEnabled = true;
  update();
}

function keyLabels(moves) {
  const { ball } = game.state;
  const labels = {};
  for (const m of moves) {
    labels[`${m.x},${m.y}`] = DIRECTION_LABELS[`${m.x - ball.x},${m.y - ball.y}`];
  }
  return labels;
}

function update() {
  const { state } = game;
  const moves = humanMoves();
  const showHints = hintsBox.checked;
  // bez nápovědy se zvýrazní jen cíl těsně pod myší
  renderer.render(state, {
    moves: showHints ? moves : (hover ? [hover] : []),
    hover,
    labels: showHints ? keyLabels(moves) : {},
  });
  undoBtn.disabled = busy || (mode === 'ai'
    ? !state.history.some((h) => h.player === HUMAN)
    : state.history.length === 0);
  nextBtn.disabled = busy || state.winner !== null;

  if (state.winner !== null) {
    statusEl.textContent = mode === 'ai'
      ? (state.winner === HUMAN ? 'Konec hry – vyhráváš!' : 'Konec hry – vyhrává počítač.')
      : `Konec hry – vyhrává ${playerName(state.winner)}.`;
    statusEl.style.color = PLAYER_COLORS[state.winner];
    return;
  }

  statusEl.style.color = PLAYER_COLORS[state.currentPlayer];
  if (mode === 'cvc') {
    statusEl.textContent = busy
      ? `${computerName(state.currentPlayer)} ${progress ? `táhne (${progress})` : 'přemýšlí'}…`
      : `${note}Na tahu: ${playerName(state.currentPlayer)} – stiskni „Další tah“`;
    return;
  }
  if (isAiTurn()) {
    statusEl.textContent = `${note}Počítač přemýšlí…`;
    if (timer === null) timer = setTimeout(aiStep, AI_MOVE_DELAY);
    return;
  }
  statusEl.textContent = `${note}Na tahu: ${playerName(state.currentPlayer)}`;

  // Existuje-li jediný možný tah, hra ho udělá sama.
  if (autoEnabled && moves.length === 1 && timer === null) {
    timer = setTimeout(() => play(moves[0], 'Jediný možný tah. '), AUTO_MOVE_DELAY);
  }
}

function aiStep() {
  timer = null;
  if (!isAiTurn()) return;
  play(chooseMove(game.state, levels[AI]), 'Počítač: ');
}

/** Počítač proti počítači: jedno stisknutí odehraje celou otočku hráče na tahu. */
async function nextTurn() {
  if (mode !== 'cvc' || busy || game.state.winner !== null) return;
  const g = game;
  const player = g.state.currentPlayer;
  const steps = [];
  busy = true;
  progress = '';
  update();
  // krátká prodleva, aby se stihl vykreslit stav „přemýšlí“ před (synchronním) výpočtem
  await sleep(30);
  while (g === game && g.state.winner === null && g.state.currentPlayer === player) {
    steps.push(g.play(chooseMove(g.state, levels[player])));
    const bounces = steps.filter((s) => s.bounced).length;
    progress = `kroků: ${steps.length}${bounces ? `, odrazů: ${bounces}` : ''}`;
    update();
    // jednotlivé kroky (odrazy) se prokládají pauzou, aby šly sledovat
    if (g.state.winner === null && g.state.currentPlayer === player) await sleep(STEP_PAUSE);
  }
  if (g !== game) return; // mezitím začala nová hra
  const bounces = steps.filter((s) => s.bounced).length;
  busy = false;
  hover = null;
  note = `${colorName(player)} (úroveň ${levels[player]}): ${steps.length} ${stepWord(steps.length)}`
    + `${bounces ? `, odrazů: ${bounces}` : ''}. `;
  update();
}

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const stepWord = (n) => (n === 1 ? 'krok' : n >= 2 && n <= 4 ? 'kroky' : 'kroků');

function play(to, prefix = '') {
  cancelTimer();
  const rec = game.play(to);
  hover = null;
  autoEnabled = true;
  note = `${prefix}${rec.bounced ? 'Odraz! ' : ''}`;
  update();
}

bindInput(canvas, renderer, {
  getMoves: humanMoves,
  getBall: () => game.state.ball,
  onHover: (p) => {
    hover = p;
    update();
  },
  onMove: (to) => play(to),
});

newBtn.addEventListener('click', newGame);
modeSel.addEventListener('change', newGame);
levelSel.addEventListener('change', newGame);
levelBlueSel.addEventListener('change', newGame);
nextBtn.addEventListener('click', nextTurn);
hintsBox.addEventListener('change', () => {
  try {
    localStorage.setItem('fotbal.hints', hintsBox.checked ? '1' : '0');
  } catch { /* ignorovat */ }
  hintsBox.blur(); // aby klávesy Q W E… nezůstaly v checkboxu
  update();
});
undoBtn.addEventListener('click', () => {
  cancelTimer();
  if (mode === 'cvc') {
    undoTurn(game);            // vrátí celou poslední otočku
  } else {
    game.undo();
    // proti počítači vrátit i jeho tahy, aby byl znovu na tahu člověk
    while (mode === 'ai' && game.state.currentPlayer === AI && game.state.history.length > 0) game.undo();
  }
  autoEnabled = false;
  note = '';
  update();
});

newGame();
