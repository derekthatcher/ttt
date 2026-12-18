'use strict';

const LAYER_NAMES = ['Top', 'Middle', 'Bottom'];
const STORAGE_KEYS = {
    RECENT_GAMES: 'ttt3d_recent_games',
    ACTIVE_GAME: 'ttt3d_active_game'
};
const MAX_RECENT_GAMES = 15;
const AI_DELAY_MS = 260;
// Probability (0..1) that Medium AI plays an Easy move instead of its best heuristic move
const MEDIUM_LAPSE_CHANCE = 0.4;

/**
 * Build all 49 winning lines in a 3x3x3 cube using [y, z, x] coordinates:
 * y = layer (0 Top .. 2 Bot), z = row (0 Back .. 2 Front), x = col (0 Left .. 2 Right).
 */
function createWinStates() {
    const lines = [];

    // 1. Along X-axis (rows within each layer): 3 layers * 3 rows = 9
    for (let y = 0; y < 3; y++) {
        for (let z = 0; z < 3; z++) {
            lines.push([[y, z, 0], [y, z, 1], [y, z, 2]]);
        }
    }

    // 2. Along Z-axis (columns within each layer): 3 layers * 3 cols = 9
    for (let y = 0; y < 3; y++) {
        for (let x = 0; x < 3; x++) {
            lines.push([[y, 0, x], [y, 1, x], [y, 2, x]]);
        }
    }

    // 3. Along Y-axis (vertical pillars across layers): 3 rows * 3 cols = 9
    for (let z = 0; z < 3; z++) {
        for (let x = 0; x < 3; x++) {
            lines.push([[0, z, x], [1, z, x], [2, z, x]]);
        }
    }

    // 4. Diagonals within each horizontal layer (XZ planes): 3 * 2 = 6
    for (let y = 0; y < 3; y++) {
        lines.push([[y, 0, 0], [y, 1, 1], [y, 2, 2]]);
        lines.push([[y, 0, 2], [y, 1, 1], [y, 2, 0]]);
    }

    // 5. Diagonals within each vertical YZ plane (fixed x): 3 * 2 = 6
    for (let x = 0; x < 3; x++) {
        lines.push([[0, 0, x], [1, 1, x], [2, 2, x]]);
        lines.push([[0, 2, x], [1, 1, x], [2, 0, x]]);
    }

    // 6. Diagonals within each vertical YX plane (fixed z): 3 * 2 = 6
    for (let z = 0; z < 3; z++) {
        lines.push([[0, z, 0], [1, z, 1], [2, z, 2]]);
        lines.push([[0, z, 2], [1, z, 1], [2, z, 0]]);
    }

    // 7. Space diagonals through the cube center [1, 1, 1]: 4
    lines.push([[0, 0, 0], [1, 1, 1], [2, 2, 2]]);
    lines.push([[0, 0, 2], [1, 1, 1], [2, 2, 0]]);
    lines.push([[0, 2, 0], [1, 1, 1], [2, 0, 2]]);
    lines.push([[0, 2, 2], [1, 1, 1], [2, 0, 0]]);

    return lines;
}

const WINNING_LINES = createWinStates();

function buildCellLineIndex(lines) {
    const index = Array.from({ length: 3 }, () =>
        Array.from({ length: 3 }, () =>
            Array.from({ length: 3 }, () => [])
        )
    );
    for (let i = 0; i < lines.length; i++) {
        for (const [y, z, x] of lines[i]) {
            index[y][z][x].push(i);
        }
    }
    return index;
}

const CELL_LINES = buildCellLineIndex(WINNING_LINES);
const POSITIONAL_WEIGHTS = CELL_LINES.map((layer) =>
    layer.map((row) => row.map((lineIndices) => lineIndices.length))
);

function createEmptyBoard() {
    return Array.from({ length: 3 }, () =>
        Array.from({ length: 3 }, () => Array(3).fill(''))
    );
}

function getEmptyCells(board) {
    const empty = [];
    for (let y = 0; y < 3; y++) {
        for (let z = 0; z < 3; z++) {
            for (let x = 0; x < 3; x++) {
                if (board[y][z][x] === '') {
                    empty.push([y, z, x]);
                }
            }
        }
    }
    return empty;
}

function computeBoardScores(board) {
    const scores = { X: 0, O: 0 };
    const completedLines = { X: [], O: [] };

    for (const line of WINNING_LINES) {
        const [a, b, c] = line;
        const v1 = board[a[0]][a[1]][a[2]];
        if (v1 && v1 === board[b[0]][b[1]][b[2]] && v1 === board[c[0]][c[1]][c[2]]) {
            scores[v1]++;
            completedLines[v1].push(line);
        }
    }

    return { scores, completedLines };
}

function getCompletedLinesThrough(board, y, z, x, player) {
    const matched = [];
    for (const lineIdx of CELL_LINES[y][z][x]) {
        const line = WINNING_LINES[lineIdx];
        const [a, b, c] = line;
        if (
            board[a[0]][a[1]][a[2]] === player &&
            board[b[0]][b[1]][b[2]] === player &&
            board[c[0]][c[1]][c[2]] === player
        ) {
            matched.push(line);
        }
    }
    return matched;
}

function countNewLines(board, y, z, x, player) {
    let count = 0;
    for (const lineIdx of CELL_LINES[y][z][x]) {
        const line = WINNING_LINES[lineIdx];
        let matches = true;
        for (const [ly, lz, lx] of line) {
            if (ly === y && lz === z && lx === x) {
                continue;
            }
            if (board[ly][lz][lx] !== player) {
                matches = false;
                break;
            }
        }
        if (matches) {
            count++;
        }
    }
    return count;
}

function evaluateCellHeuristic(board, y, z, x, aiChar, humanChar) {
    let aiGain = 0;
    let humanBlock = 0;
    let openAi2 = 0;
    let denyHuman1 = 0;
    let freshLines = 0;

    for (const lineIdx of CELL_LINES[y][z][x]) {
        const line = WINNING_LINES[lineIdx];
        let aiCount = 0;
        let humanCount = 0;

        for (const [ly, lz, lx] of line) {
            if (ly === y && lz === z && lx === x) {
                continue;
            }
            const val = board[ly][lz][lx];
            if (val === aiChar) {
                aiCount++;
            } else if (val === humanChar) {
                humanCount++;
            }
        }

        if (humanCount === 0) {
            if (aiCount === 2) {
                aiGain++;
            } else if (aiCount === 1) {
                openAi2++;
            } else {
                freshLines++;
            }
        } else if (aiCount === 0) {
            if (humanCount === 2) {
                humanBlock++;
            } else if (humanCount === 1) {
                denyHuman1++;
            }
        }
    }

    return (
        aiGain * 10 +
        humanBlock * 9.5 +
        openAi2 * 1.2 +
        denyHuman1 * 0.6 +
        freshLines * 0.05 +
        POSITIONAL_WEIGHTS[y][z][x] * 0.15
    );
}

function evaluateBoard(board, aiChar, humanChar) {
    let total = 0;
    for (const line of WINNING_LINES) {
        let aiCount = 0;
        let humanCount = 0;
        for (const [y, z, x] of line) {
            const val = board[y][z][x];
            if (val === aiChar) {
                aiCount++;
            } else if (val === humanChar) {
                humanCount++;
            }
        }

        if (aiCount > 0 && humanCount > 0) {
            continue;
        }
        if (aiCount === 3) {
            total += 100;
        } else if (aiCount === 2) {
            total += 12;
        } else if (aiCount === 1) {
            total += 2;
        } else if (humanCount === 3) {
            total -= 100;
        } else if (humanCount === 2) {
            total -= 12;
        } else if (humanCount === 1) {
            total -= 2;
        }
    }
    return total;
}

function pickRandomItem(items) {
    return items[Math.floor(Math.random() * items.length)];
}

function orderedMovesFor(board, activeChar, opponentChar) {
    const empty = getEmptyCells(board);
    const scored = empty.map(([y, z, x]) => ({
        coord: [y, z, x],
        priority: evaluateCellHeuristic(board, y, z, x, activeChar, opponentChar)
    }));
    scored.sort((a, b) => b.priority - a.priority);
    return scored;
}

function minimaxAlphaBeta(board, depth, alpha, beta, maximizing, aiChar, humanChar) {
    const empty = getEmptyCells(board);
    if (depth === 0 || empty.length === 0) {
        return evaluateBoard(board, aiChar, humanChar);
    }

    if (maximizing) {
        const candidates = orderedMovesFor(board, aiChar, humanChar);
        let best = -Infinity;
        for (const { coord } of candidates) {
            const [y, z, x] = coord;
            board[y][z][x] = aiChar;
            const value = minimaxAlphaBeta(board, depth - 1, alpha, beta, false, aiChar, humanChar);
            board[y][z][x] = '';
            if (value > best) {
                best = value;
            }
            if (best > alpha) {
                alpha = best;
            }
            if (beta <= alpha) {
                break;
            }
        }
        return best;
    }

    const candidates = orderedMovesFor(board, humanChar, aiChar);
    let best = Infinity;
    for (const { coord } of candidates) {
        const [y, z, x] = coord;
        board[y][z][x] = humanChar;
        const value = minimaxAlphaBeta(board, depth - 1, alpha, beta, true, aiChar, humanChar);
        board[y][z][x] = '';
        if (value < best) {
            best = value;
        }
        if (best < beta) {
            beta = best;
        }
        if (beta <= alpha) {
            break;
        }
    }
    return best;
}

function chooseAiMove(board, difficulty = 'medium', aiChar = 'O') {
    const humanChar = aiChar === 'O' ? 'X' : 'O';
    const empty = getEmptyCells(board);
    if (empty.length === 0) {
        return null;
    }

    if (difficulty === 'easy') {
        let bestGain = 0;
        let winningMoves = [];
        for (const [y, z, x] of empty) {
            const gain = countNewLines(board, y, z, x, aiChar);
            if (gain > bestGain) {
                bestGain = gain;
                winningMoves = [[y, z, x]];
            } else if (gain > 0 && gain === bestGain) {
                winningMoves.push([y, z, x]);
            }
        }
        return winningMoves.length > 0 ? pickRandomItem(winningMoves) : pickRandomItem(empty);
    }

    if (difficulty === 'hard') {
        const searchDepth = empty.length <= 7 ? 3 : 2;
        const candidates = orderedMovesFor(board, aiChar, humanChar);
        let bestValue = -Infinity;
        let topMoves = [];

        for (const { coord } of candidates) {
            const [y, z, x] = coord;
            board[y][z][x] = aiChar;
            const value = minimaxAlphaBeta(
                board,
                searchDepth - 1,
                -Infinity,
                Infinity,
                false,
                aiChar,
                humanChar
            );
            board[y][z][x] = '';

            if (value > bestValue + 0.001) {
                bestValue = value;
                topMoves = [coord];
            } else if (Math.abs(value - bestValue) <= 0.001) {
                topMoves.push(coord);
            }
        }
        return pickRandomItem(topMoves);
    }

    // Medium: heuristic evaluation with occasional easy-mode lapses
    if (Math.random() < MEDIUM_LAPSE_CHANCE) {
        return chooseAiMove(board, 'easy', aiChar);
    }

    let bestScore = -Infinity;
    let bestMoves = [];
    for (const [y, z, x] of empty) {
        const score = evaluateCellHeuristic(board, y, z, x, aiChar, humanChar);
        if (score > bestScore + 0.01) {
            bestScore = score;
            bestMoves = [[y, z, x]];
        } else if (Math.abs(score - bestScore) <= 0.01) {
            bestMoves.push([y, z, x]);
        }
    }
    return pickRandomItem(bestMoves);
}

function getMoveHint(board, player) {
    const move = chooseAiMove(board, 'hard', player);
    if (!move) {
        return null;
    }

    const [y, z, x] = move;
    const opponent = player === 'X' ? 'O' : 'X';
    const scoreLines = [];
    const blockLines = [];
    let setupCount = 0;
    let denyCount = 0;
    let liveLines = 0;

    for (const lineIdx of CELL_LINES[y][z][x]) {
        const line = WINNING_LINES[lineIdx];
        let playerCount = 0;
        let oppCount = 0;

        for (const [ly, lz, lx] of line) {
            if (ly === y && lz === z && lx === x) {
                continue;
            }
            const val = board[ly][lz][lx];
            if (val === player) {
                playerCount++;
            } else if (val === opponent) {
                oppCount++;
            }
        }

        if (oppCount === 0) {
            liveLines++;
            if (playerCount === 2) {
                scoreLines.push(line);
            } else if (playerCount === 1) {
                setupCount++;
            }
        } else if (playerCount === 0) {
            liveLines++;
            if (oppCount === 2) {
                blockLines.push(line);
            } else if (oppCount === 1) {
                denyCount++;
            }
        }
    }

    const totalLines = POSITIONAL_WEIGHTS[y][z][x];
    const positionLabel =
        totalLines === 13
            ? 'Center'
            : totalLines === 7
                ? 'Corner'
                : totalLines === 5
                    ? 'Face center'
                    : 'Edge';

    const parts = [];
    if (scoreLines.length > 0) {
        parts.push(`Scores +${scoreLines.length} ${scoreLines.length === 1 ? 'line' : 'lines'}`);
    }
    if (blockLines.length > 0) {
        parts.push(`Blocks ${blockLines.length} ${opponent} ${blockLines.length === 1 ? 'line' : 'lines'}`);
    }
    if (setupCount > 0) {
        parts.push(`Creates ${setupCount} ${setupCount === 1 ? 'threat' : 'threats'}`);
    }
    if (denyCount > 0 && scoreLines.length === 0 && blockLines.length === 0) {
        parts.push(`Denies ${denyCount} open ${opponent} ${denyCount === 1 ? 'line' : 'lines'}`);
    }
    parts.push(`${positionLabel} (${liveLines}/${totalLines} live lines)`);

    return {
        coord: move,
        scoreLines,
        blockLines,
        keyLines: [...scoreLines, ...blockLines],
        setupCount,
        denyCount,
        liveLines,
        totalLines,
        positionLabel,
        reason: parts.join(' · ')
    };
}

/* ---------------- Browser Controller & Session Storage ---------------- */

function safeGetSession(key) {
    try {
        const raw = window.sessionStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
    } catch (_err) {
        return null;
    }
}

function safeSetSession(key, value) {
    try {
        window.sessionStorage.setItem(key, JSON.stringify(value));
    } catch (_err) {
        // Ignore storage errors (e.g. private browsing restrictions)
    }
}

function safeRemoveSession(key) {
    try {
        window.sessionStorage.removeItem(key);
    } catch (_err) {
        // Ignore
    }
}

function initApp() {
    const dom = {
        grids: document.getElementById('grids'),
        statusBanner: document.getElementById('statusBanner'),
        aiPlay: document.getElementById('aiPlay'),
        difficultyWrap: document.getElementById('difficultyWrap'),
        aiDifficulty: document.getElementById('aiDifficulty'),
        firstPlayerSelect: document.getElementById('firstPlayerSelect'),
        hintBtn: document.getElementById('hintBtn'),
        hintBanner: document.getElementById('hintBanner'),
        hintText: document.getElementById('hintText'),
        hintDismissBtn: document.getElementById('hintDismissBtn'),
        newGameBtn: document.getElementById('newGameBtn'),
        scoreCardX: document.getElementById('scoreCardX'),
        scoreCardO: document.getElementById('scoreCardO'),
        labelO: document.getElementById('labelO'),
        scoreX: document.getElementById('scoreX'),
        scoreO: document.getElementById('scoreO'),
        tallyX: document.getElementById('tallyX'),
        tallyO: document.getElementById('tallyO'),
        tallyDraw: document.getElementById('tallyDraw'),
        tallyHints: document.getElementById('tallyHints'),
        recentGamesList: document.getElementById('recentGamesList'),
        clearHistoryBtn: document.getElementById('clearHistoryBtn')
    };

    const state = {
        board: createEmptyBoard(),
        currentPlayer: 'X',
        startingPlayer: 'X',
        starterMode: 'alternate',
        nextAlternateStarter: 'X',
        aiPlayer: false,
        aiDifficulty: 'medium',
        moveCount: 0,
        lastMove: null,
        gameOver: false,
        isAiThinking: false,
        aiTimerId: null,
        scores: { X: 0, O: 0 },
        completedLines: { X: [], O: [] },
        pinnedHighlight: null,
        hoveredHighlight: null,
        activeHint: null,
        hintsUsed: 0,
        hintUsedThisTurn: false
    };

    const cellElements = Array.from({ length: 3 }, () =>
        Array.from({ length: 3 }, () => Array(3).fill(null))
    );

    function clearPendingAi() {
        if (state.aiTimerId !== null) {
            clearTimeout(state.aiTimerId);
            state.aiTimerId = null;
        }
        state.isAiThinking = false;
    }

    function playerName(player) {
        if (player === 'O' && state.aiPlayer) {
            return 'Computer (O)';
        }
        return `Player ${player}`;
    }

    function syncControlsUI() {
        dom.aiPlay.checked = state.aiPlayer;
        dom.difficultyWrap.hidden = !state.aiPlayer;
        dom.aiDifficulty.value = state.aiDifficulty;
        dom.firstPlayerSelect.value = state.starterMode;
        dom.labelO.textContent = state.aiPlayer ? 'Computer (O)' : 'Player O';
    }

    function createBoardDOM() {
        dom.grids.innerHTML = '';

        for (let y = 0; y < 3; y++) {
            const wrapper = document.createElement('div');
            wrapper.className = 'layer-wrapper';

            const label = document.createElement('span');
            label.className = 'layer-label';
            label.textContent = LAYER_NAMES[y];
            wrapper.appendChild(label);

            const grid = document.createElement('div');
            grid.className = 'grid';

            for (let z = 0; z < 3; z++) {
                for (let x = 0; x < 3; x++) {
                    const cell = document.createElement('button');
                    cell.type = 'button';
                    cell.className = 'cell';
                    cell.dataset.y = String(y);
                    cell.dataset.z = String(z);
                    cell.dataset.x = String(x);
                    cell.setAttribute('aria-label', `${LAYER_NAMES[y]} layer, row ${z + 1}, column ${x + 1}`);

                    cell.addEventListener('click', () => handleCellClick(y, z, x));
                    cell.addEventListener('mouseenter', () => showPathGuide(y, z, x));
                    cell.addEventListener('animationend', (event) => {
                        if (event.animationName === 'cell-pulse-x' || event.animationName === 'cell-pulse-o') {
                            cell.classList.remove('pulse-x', 'pulse-o');
                        }
                    });

                    cellElements[y][z][x] = cell;
                    grid.appendChild(cell);
                }
            }

            grid.addEventListener('mouseleave', clearPathGuide);
            wrapper.appendChild(grid);
            dom.grids.appendChild(wrapper);
        }

        dom.grids.addEventListener('mouseleave', clearPathGuide);
    }

    function showPathGuide(hoveredY, hoveredZ, hoveredX) {
        clearPathGuide();
        for (const lineIdx of CELL_LINES[hoveredY][hoveredZ][hoveredX]) {
            for (const [ly, lz, lx] of WINNING_LINES[lineIdx]) {
                if (ly === hoveredY && lz === hoveredZ && lx === hoveredX) {
                    continue;
                }
                cellElements[ly][lz][lx].classList.add('path-guide');
            }
        }
    }

    function clearPathGuide() {
        for (let y = 0; y < 3; y++) {
            for (let z = 0; z < 3; z++) {
                for (let x = 0; x < 3; x++) {
                    cellElements[y][z][x].classList.remove('path-guide');
                }
            }
        }
    }

    function triggerCellPulse(cellEl, player) {
        cellEl.classList.remove('pulse-x', 'pulse-o');
        void cellEl.offsetWidth;
        cellEl.classList.add(player === 'X' ? 'pulse-x' : 'pulse-o');
    }

    function renderBoardState() {
        for (let y = 0; y < 3; y++) {
            for (let z = 0; z < 3; z++) {
                for (let x = 0; x < 3; x++) {
                    const val = state.board[y][z][x];
                    const cell = cellElements[y][z][x];
                    const isLast =
                        state.lastMove !== null &&
                        state.lastMove[0] === y &&
                        state.lastMove[1] === z &&
                        state.lastMove[2] === x;

                    cell.textContent = val;
                    cell.classList.toggle('occupied', val !== '');
                    cell.classList.toggle('mark-x', val === 'X');
                    cell.classList.toggle('mark-o', val === 'O');
                    cell.classList.toggle('last-move', isLast);
                    if (val === '') {
                        cell.classList.remove('pulse-x', 'pulse-o');
                    }
                    cell.setAttribute(
                        'aria-label',
                        `${LAYER_NAMES[y]} layer, row ${z + 1}, column ${x + 1}${val ? `, ${val}` : ''}`
                    );
                }
            }
        }
    }

    function updateScoreboardUI() {
        dom.scoreX.textContent = String(state.scores.X);
        dom.scoreO.textContent = String(state.scores.O);
        dom.scoreCardX.classList.toggle('leading', state.scores.X > state.scores.O);
        dom.scoreCardO.classList.toggle('leading', state.scores.O > state.scores.X);
    }

    function updateStatusUI() {
        dom.hintBtn.textContent = state.hintsUsed > 0 ? `Hint (${state.hintsUsed})` : 'Hint';
        dom.hintBtn.disabled = state.gameOver || state.isAiThinking || (state.aiPlayer && state.currentPlayer === 'O');
        dom.statusBanner.classList.toggle('game-over', state.gameOver);
        if (state.gameOver) {
            if (state.scores.X > state.scores.O) {
                dom.statusBanner.textContent = `Game Over — Player X wins ${state.scores.X}–${state.scores.O}!`;
            } else if (state.scores.O > state.scores.X) {
                dom.statusBanner.textContent = `Game Over — ${playerName('O')} wins ${state.scores.O}–${state.scores.X}!`;
            } else {
                dom.statusBanner.textContent = `Game Over — Draw ${state.scores.X}–${state.scores.O}!`;
            }
            return;
        }

        if (state.isAiThinking) {
            dom.statusBanner.textContent = `Computer (O) is thinking… • Move ${state.moveCount + 1} / 27`;
            return;
        }

        dom.statusBanner.textContent = `${playerName(state.currentPlayer)}'s turn • Move ${state.moveCount + 1} / 27`;
    }

    function applyLineHighlights() {
        for (let y = 0; y < 3; y++) {
            for (let z = 0; z < 3; z++) {
                for (let x = 0; x < 3; x++) {
                    cellElements[y][z][x].classList.remove('highlight-x', 'highlight-o');
                }
            }
        }
        dom.grids.classList.remove('board-highlighting');

        const activePlayer = state.hoveredHighlight || state.pinnedHighlight;
        dom.scoreCardX.classList.toggle('active-highlight', state.pinnedHighlight === 'X' || state.hoveredHighlight === 'X');
        dom.scoreCardO.classList.toggle('active-highlight', state.pinnedHighlight === 'O' || state.hoveredHighlight === 'O');
        dom.scoreCardX.setAttribute('aria-pressed', String(state.pinnedHighlight === 'X'));
        dom.scoreCardO.setAttribute('aria-pressed', String(state.pinnedHighlight === 'O'));

        if (!activePlayer) {
            return;
        }
        const lines = state.completedLines[activePlayer];
        if (!lines || lines.length === 0) {
            return;
        }

        dom.grids.classList.add('board-highlighting');
        const cls = activePlayer === 'X' ? 'highlight-x' : 'highlight-o';
        for (const line of lines) {
            for (const [y, z, x] of line) {
                cellElements[y][z][x].classList.add(cls);
            }
        }
    }

    function clearHint() {
        state.activeHint = null;
        renderHint();
    }

    function renderHint() {
        for (let y = 0; y < 3; y++) {
            for (let z = 0; z < 3; z++) {
                for (let x = 0; x < 3; x++) {
                    cellElements[y][z][x].classList.remove('hint-target', 'hint-line');
                }
            }
        }

        if (!state.activeHint) {
            dom.hintBanner.hidden = true;
            dom.hintText.textContent = '';
            return;
        }

        const { coord, keyLines, reason } = state.activeHint;
        const [hy, hz, hx] = coord;

        for (const line of keyLines) {
            for (const [ly, lz, lx] of line) {
                if (ly === hy && lz === hz && lx === hx) {
                    continue;
                }
                cellElements[ly][lz][lx].classList.add('hint-line');
            }
        }

        cellElements[hy][hz][hx].classList.add('hint-target');
        dom.hintText.textContent = `Hint (${LAYER_NAMES[hy]}, R${hz + 1} C${hx + 1}): ${reason}`;
        dom.hintBanner.hidden = false;
    }

    function loadRecentGames() {
        const games = safeGetSession(STORAGE_KEYS.RECENT_GAMES);
        return Array.isArray(games) ? games : [];
    }

    function recordCompletedGame(winner) {
        const games = loadRecentGames();
        const entry = {
            id: Date.now(),
            mode: state.aiPlayer ? `vs Computer (${state.aiDifficulty})` : '2 Players',
            starter: state.startingPlayer,
            scoreX: state.scores.X,
            scoreO: state.scores.O,
            hintsUsed: state.hintsUsed,
            winner
        };
        games.unshift(entry);
        if (games.length > MAX_RECENT_GAMES) {
            games.length = MAX_RECENT_GAMES;
        }
        safeSetSession(STORAGE_KEYS.RECENT_GAMES, games);
        renderSessionPanel();
    }

    function renderSessionPanel() {
        const games = loadRecentGames();
        let xWins = 0;
        let oWins = 0;
        let draws = 0;
        let totalHints = 0;

        for (const g of games) {
            if (g.winner === 'X') {
                xWins++;
            } else if (g.winner === 'O') {
                oWins++;
            } else {
                draws++;
            }
            if (Number.isFinite(g.hintsUsed) && g.hintsUsed > 0) {
                totalHints += g.hintsUsed;
            }
        }

        dom.tallyX.textContent = String(xWins);
        dom.tallyO.textContent = String(oWins);
        dom.tallyDraw.textContent = String(draws);
        dom.tallyHints.textContent = String(totalHints);
        dom.clearHistoryBtn.disabled = games.length === 0;

        dom.recentGamesList.innerHTML = '';
        if (games.length === 0) {
            const emptyLi = document.createElement('li');
            emptyLi.className = 'recent-empty';
            emptyLi.textContent = 'No completed games yet this session.';
            dom.recentGamesList.appendChild(emptyLi);
            return;
        }

        for (const g of games) {
            const li = document.createElement('li');
            li.className = 'recent-item';

            const left = document.createElement('div');
            left.className = 'recent-left';

            const pill = document.createElement('span');
            if (g.winner === 'X') {
                pill.className = 'winner-pill win-x';
                pill.textContent = 'X won';
            } else if (g.winner === 'O') {
                pill.className = 'winner-pill win-o';
                pill.textContent = 'O won';
            } else {
                pill.className = 'winner-pill win-draw';
                pill.textContent = 'Draw';
            }

            const score = document.createElement('span');
            score.className = 'recent-score';
            score.textContent = `${g.scoreX} – ${g.scoreO}`;

            left.appendChild(pill);
            left.appendChild(score);

            const hints = Number.isFinite(g.hintsUsed) && g.hintsUsed > 0 ? g.hintsUsed : 0;
            const meta = document.createElement('span');
            meta.className = 'recent-meta';
            meta.textContent = `${g.mode} · ${g.starter} first · ${hints} ${hints === 1 ? 'hint' : 'hints'}`;

            li.appendChild(left);
            li.appendChild(meta);
            dom.recentGamesList.appendChild(li);
        }
    }

    function saveActiveGame() {
        if (state.gameOver || state.moveCount === 0) {
            safeRemoveSession(STORAGE_KEYS.ACTIVE_GAME);
            return;
        }
        safeSetSession(STORAGE_KEYS.ACTIVE_GAME, {
            board: state.board,
            currentPlayer: state.currentPlayer,
            startingPlayer: state.startingPlayer,
            starterMode: state.starterMode,
            nextAlternateStarter: state.nextAlternateStarter,
            aiPlayer: state.aiPlayer,
            aiDifficulty: state.aiDifficulty,
            moveCount: state.moveCount,
            lastMove: state.lastMove,
            hintsUsed: state.hintsUsed,
            hintUsedThisTurn: state.hintUsedThisTurn
        });
    }

    function isValidSavedGame(saved) {
        if (!saved || typeof saved !== 'object') {
            return false;
        }
        if (!Array.isArray(saved.board) || saved.board.length !== 3) {
            return false;
        }
        let count = 0;
        for (let y = 0; y < 3; y++) {
            if (!Array.isArray(saved.board[y]) || saved.board[y].length !== 3) {
                return false;
            }
            for (let z = 0; z < 3; z++) {
                if (!Array.isArray(saved.board[y][z]) || saved.board[y][z].length !== 3) {
                    return false;
                }
                for (let x = 0; x < 3; x++) {
                    const v = saved.board[y][z][x];
                    if (v !== '' && v !== 'X' && v !== 'O') {
                        return false;
                    }
                    if (v !== '') {
                        count++;
                    }
                }
            }
        }
        return (
            count > 0 &&
            count < 27 &&
            (saved.currentPlayer === 'X' || saved.currentPlayer === 'O') &&
            (saved.startingPlayer === 'X' || saved.startingPlayer === 'O')
        );
    }

    function resolveStartingPlayer(advanceAlternate) {
        if (state.starterMode === 'X' || state.starterMode === 'O') {
            return state.starterMode;
        }
        if (advanceAlternate) {
            state.nextAlternateStarter = state.nextAlternateStarter === 'X' ? 'O' : 'X';
        }
        return state.nextAlternateStarter;
    }

    function startNewGame({ advanceAlternate = false } = {}) {
        clearPendingAi();
        clearPathGuide();
        clearHint();

        state.startingPlayer = resolveStartingPlayer(advanceAlternate);
        state.board = createEmptyBoard();
        state.currentPlayer = state.startingPlayer;
        state.moveCount = 0;
        state.lastMove = null;
        state.gameOver = false;
        state.scores = { X: 0, O: 0 };
        state.completedLines = { X: [], O: [] };
        state.pinnedHighlight = null;
        state.hoveredHighlight = null;
        state.hintsUsed = 0;
        state.hintUsedThisTurn = false;

        safeRemoveSession(STORAGE_KEYS.ACTIVE_GAME);
        syncControlsUI();
        renderBoardState();
        updateScoreboardUI();
        applyLineHighlights();
        updateStatusUI();

        if (state.aiPlayer && state.currentPlayer === 'O') {
            scheduleAiMove();
        }
    }

    function applyMove(y, z, x, player) {
        clearHint();
        state.hintUsedThisTurn = false;
        state.board[y][z][x] = player;
        state.moveCount++;
        state.lastMove = [y, z, x];

        const newlyCompleted = getCompletedLinesThrough(state.board, y, z, x, player);
        const result = computeBoardScores(state.board);
        state.scores = result.scores;
        state.completedLines = result.completedLines;

        renderBoardState();
        updateScoreboardUI();
        applyLineHighlights();

        for (const line of newlyCompleted) {
            for (const [ly, lz, lx] of line) {
                triggerCellPulse(cellElements[ly][lz][lx], player);
            }
        }

        if (state.moveCount >= 27) {
            state.gameOver = true;
            const winner =
                state.scores.X > state.scores.O
                    ? 'X'
                    : state.scores.O > state.scores.X
                        ? 'O'
                        : 'Draw';
            state.nextAlternateStarter = state.startingPlayer === 'X' ? 'O' : 'X';
            safeRemoveSession(STORAGE_KEYS.ACTIVE_GAME);
            recordCompletedGame(winner);
            updateStatusUI();
            return;
        }

        state.currentPlayer = player === 'X' ? 'O' : 'X';
        saveActiveGame();
        updateStatusUI();
    }

    function scheduleAiMove() {
        clearPendingAi();
        state.isAiThinking = true;
        updateStatusUI();

        state.aiTimerId = setTimeout(() => {
            state.aiTimerId = null;
            state.isAiThinking = false;
            if (state.gameOver) {
                return;
            }
            const move = chooseAiMove(state.board, state.aiDifficulty, 'O');
            if (move) {
                applyMove(move[0], move[1], move[2], 'O');
            }
        }, AI_DELAY_MS);
    }

    function handleCellClick(y, z, x) {
        if (state.gameOver || state.isAiThinking) {
            return;
        }
        if (state.aiPlayer && state.currentPlayer !== 'X') {
            return;
        }
        if (state.board[y][z][x] !== '') {
            return;
        }

        applyMove(y, z, x, state.currentPlayer);

        if (!state.gameOver && state.aiPlayer && state.currentPlayer === 'O') {
            scheduleAiMove();
        }
    }

    function bindEvents() {
        dom.aiPlay.addEventListener('change', () => {
            state.aiPlayer = dom.aiPlay.checked;
            startNewGame();
        });

        dom.aiDifficulty.addEventListener('change', () => {
            state.aiDifficulty = dom.aiDifficulty.value;
            saveActiveGame();
        });

        dom.firstPlayerSelect.addEventListener('change', () => {
            state.starterMode = dom.firstPlayerSelect.value;
            if ((state.moveCount === 0 && !state.isAiThinking) || state.gameOver) {
                startNewGame();
            } else {
                saveActiveGame();
            }
        });

        dom.hintBtn.addEventListener('click', () => {
            if (state.activeHint) {
                clearHint();
                return;
            }
            if (state.gameOver || state.isAiThinking || (state.aiPlayer && state.currentPlayer === 'O')) {
                return;
            }
            if (!state.hintUsedThisTurn) {
                state.hintsUsed++;
                state.hintUsedThisTurn = true;
                saveActiveGame();
                updateStatusUI();
            }
            state.activeHint = getMoveHint(state.board, state.currentPlayer);
            renderHint();
        });

        dom.hintDismissBtn.addEventListener('click', clearHint);

        dom.newGameBtn.addEventListener('click', () => {
            startNewGame({ advanceAlternate: state.moveCount > 0 && !state.gameOver });
        });

        dom.clearHistoryBtn.addEventListener('click', () => {
            safeRemoveSession(STORAGE_KEYS.RECENT_GAMES);
            renderSessionPanel();
        });

        const wireScoreCard = (card, player) => {
            card.addEventListener('mouseenter', () => {
                state.hoveredHighlight = player;
                applyLineHighlights();
            });
            card.addEventListener('mouseleave', () => {
                state.hoveredHighlight = null;
                applyLineHighlights();
            });
            card.addEventListener('click', () => {
                state.pinnedHighlight = state.pinnedHighlight === player ? null : player;
                applyLineHighlights();
            });
        };

        wireScoreCard(dom.scoreCardX, 'X');
        wireScoreCard(dom.scoreCardO, 'O');
    }

    createBoardDOM();
    bindEvents();
    renderSessionPanel();

    const saved = safeGetSession(STORAGE_KEYS.ACTIVE_GAME);
    if (isValidSavedGame(saved)) {
        state.board = saved.board;
        state.currentPlayer = saved.currentPlayer;
        state.startingPlayer = saved.startingPlayer;
        state.starterMode = ['alternate', 'X', 'O'].includes(saved.starterMode) ? saved.starterMode : 'alternate';
        state.nextAlternateStarter = saved.nextAlternateStarter === 'O' ? 'O' : 'X';
        state.aiPlayer = Boolean(saved.aiPlayer);
        state.aiDifficulty = ['easy', 'medium', 'hard'].includes(saved.aiDifficulty) ? saved.aiDifficulty : 'medium';
        state.moveCount = getEmptyCells(state.board).length ? 27 - getEmptyCells(state.board).length : 0;
        state.lastMove = Array.isArray(saved.lastMove) && saved.lastMove.length === 3 ? saved.lastMove : null;
        state.hintsUsed = Number.isInteger(saved.hintsUsed) && saved.hintsUsed >= 0 ? saved.hintsUsed : 0;
        state.hintUsedThisTurn = Boolean(saved.hintUsedThisTurn);

        const result = computeBoardScores(state.board);
        state.scores = result.scores;
        state.completedLines = result.completedLines;

        syncControlsUI();
        renderBoardState();
        updateScoreboardUI();
        applyLineHighlights();
        updateStatusUI();

        if (state.aiPlayer && state.currentPlayer === 'O') {
            scheduleAiMove();
        }
    } else {
        startNewGame();
    }
}

if (typeof document !== 'undefined') {
    initApp();
}

if (typeof module !== 'undefined' && module.exports) {
    module.exports = {
        WINNING_LINES,
        CELL_LINES,
        POSITIONAL_WEIGHTS,
        createEmptyBoard,
        getEmptyCells,
        computeBoardScores,
        getCompletedLinesThrough,
        countNewLines,
        evaluateCellHeuristic,
        evaluateBoard,
        chooseAiMove,
        getMoveHint
    };
}
