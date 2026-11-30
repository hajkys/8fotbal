import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, playTurn, undoTurn } from '../src/js/core/game.js';
import { chooseMove } from '../src/js/ai/ai.js';

const snapshot = (s) => JSON.stringify({
  ball: s.ball,
  p: s.currentPlayer,
  v: [...s.visitedPoints].sort(),
  e: [...s.usedEdges].sort(),
  h: s.history.length,
  w: s.winner,
});

/** Chooser, který vezme postupně zadané cíle. */
const script = (...targets) => () => targets.shift();

test('playTurn: bez odrazu odehraje jediný krok a hráč se vystřídá', () => {
  const g = createGame({ startingPlayer: 1 });
  const steps = playTurn(g, script({ x: 4, y: 4 }));
  assert.equal(steps.length, 1);
  assert.equal(g.state.currentPlayer, 2);
});

test('playTurn: řetěz odrazů je jedna otočka', () => {
  const g = createGame({ startingPlayer: 1 });
  g.state.ball = { x: 1, y: 3 };
  // (0,3) je stěna → odraz; z něj na (1,4) = nový bod → tah se předává
  const steps = playTurn(g, script({ x: 0, y: 3 }, { x: 1, y: 4 }));
  assert.equal(steps.length, 2);
  assert.equal(steps[0].bounced, true);
  assert.equal(steps[1].bounced, false);
  assert.equal(g.state.currentPlayer, 2);
});

test('playTurn: skončí gólem a po konci hry nic nehraje', () => {
  const g = createGame({ startingPlayer: 1 });
  g.state.ball = { x: 3, y: 0 };
  const steps = playTurn(g, script({ x: 4, y: -1 }));
  assert.equal(steps.length, 1);
  assert.equal(g.state.winner, 1);
  assert.deepEqual(playTurn(g, () => assert.fail('nemá se volat')), []);
});

test('undoTurn vrátí celou otočku včetně odrazů', () => {
  const g = createGame({ startingPlayer: 1 });
  playTurn(g, script({ x: 4, y: 4 }));            // otočka Hráče 1
  g.state.ball = { x: 1, y: 3 };                  // Hráč 2: pozice u stěny nastavena ručně
  const before = snapshot(g.state);
  const steps = playTurn(g, script({ x: 0, y: 3 }, { x: 1, y: 4 })); // otočka Hráče 2 se 2 kroky
  assert.equal(steps.length, 2);
  assert.equal(undoTurn(g), 2);
  assert.equal(snapshot(g.state), before);
});

test('undoTurn na prázdné historii nic neudělá', () => {
  const g = createGame();
  assert.equal(undoTurn(g), 0);
});

test('počítač proti počítači přes playTurn dohraje partii', () => {
  for (let i = 0; i < 4; i++) {
    const g = createGame({ startingPlayer: 1 + (i % 2) });
    let turns = 0;
    while (!g.isOver) {
      const before = g.state.currentPlayer;
      const steps = playTurn(g, (s) => chooseMove(s, 2));
      assert.ok(steps.length >= 1);
      if (!g.isOver) assert.notEqual(g.state.currentPlayer, before, 'otočka musí předat tah');
      assert.ok(++turns < 300);
    }
    assert.ok(g.state.winner === 1 || g.state.winner === 2);
  }
});
