// ===== CONFIG =====
const SUPABASE_URL = 'https://esiclhzwbglxhsmydned.supabase.co';
const SUPABASE_ANON_KEY = 'sb_publishable_qSnMSeEO_rNcK9grGAba_w_87j6Rsml';
const db = supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

const INITIAL_ROWS = 6;
const LS_NAME_KEY = 'cb_username';
const LS_TAG_KEY = 'cb_usertag';
const LS_ROOM_KEY = 'cb_room';

// ===== STATE =====
let state = {
  username: '',
  userTag: '',
  displayName: '',   // e.g. Aadit#4829
  globalId: '',      // e.g. aadit#4829
  roomId: '',
  playerId: '',      // e.g. 0001_aadit#4829
  codeLength: 4,     // Dynamically set to 4–10
  room: null,
  players: [],
  globalBoard: [],
  guesses: [],
  currentInput: '',
  roundStartTime: Date.now(),
  solvedThisRound: false,
  isRevealing: false,
  timerInterval: null,
  panicInterval: null
};

// ===== DOM =====
const joinScreen = document.getElementById('join-screen');
const gameScreen = document.getElementById('game-screen');
const usernameInput = document.getElementById('username-input');
const tagInput = document.getElementById('tag-input');
const rndTagBtn = document.getElementById('rnd-tag-btn');
const roomInput = document.getElementById('room-input');
const lengthSelect = document.getElementById('length-select');
const joinBtn = document.getElementById('join-btn');
const roomLabel = document.getElementById('room-label');
const roundLabel = document.getElementById('round-label');
const timerBadge = document.getElementById('timer-badge');
const newRoundBtn = document.getElementById('new-round-btn');
const panicBanner = document.getElementById('panic-banner');
const panicText = document.getElementById('panic-text');
const panicCountdown = document.getElementById('panic-countdown');
const boardTitle = document.getElementById('board-title');
const tileGrid = document.getElementById('tile-grid');
const errorMsg = document.getElementById('error-msg');
const livePlayersEl = document.getElementById('live-players');
const playerCountEl = document.getElementById('player-count');
const leaderboardEl = document.getElementById('leaderboard-list');
const globalLeaderboardEl = document.getElementById('global-leaderboard-list');
const bossOverlay = document.getElementById('boss-overlay');

// ===== LOAD SAVED USERNAME + #TAG FROM LOCALSTORAGE =====
function randomTag() {
  return String(Math.floor(1000 + Math.random() * 9000));
}

(function initSavedIdentity() {
  const savedName = localStorage.getItem(LS_NAME_KEY);
  const savedTag = localStorage.getItem(LS_TAG_KEY);
  const savedRoom = localStorage.getItem(LS_ROOM_KEY);

  if (savedName) usernameInput.value = savedName;
  tagInput.value = savedTag && /^\d{4}$/.test(savedTag) ? savedTag : randomTag();
  if (savedRoom) roomInput.value = savedRoom;
})();

rndTagBtn.addEventListener('click', () => {
  tagInput.value = randomTag();
});

// ===== HELPERS =====
function generateSecretCode(len = state.codeLength) {
  const digits = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9'];
  for (let i = digits.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [digits[i], digits[j]] = [digits[j], digits[i]];
  }
  return digits.slice(0, len).join('');
}

function updateTileSizing() {
  const len = state.codeLength;
  const gap = window.innerWidth <= 420 ? 3 : 5;

  // Measure actual available width inside the board panel (never overflows on any phone)
  const containerWidth = tileGrid.clientWidth || (window.innerWidth - 72);
  const maxFitSize = Math.floor((containerWidth - gap * (len - 1) - 6) / len);

  let desktopMax = 58;
  if (len === 5) desktopMax = 54;
  else if (len === 6) desktopMax = 50;
  else if (len === 7) desktopMax = 46;
  else if (len === 8) desktopMax = 42;
  else if (len === 9) desktopMax = 38;
  else if (len === 10) desktopMax = 36;

  const tileSize = Math.max(24, Math.min(desktopMax, maxFitSize));
  const fontSize = `${Math.max(0.62, Math.min(1.35, tileSize * 0.025)).toFixed(2)}rem`;

  tileGrid.style.setProperty('--code-len', len);
  tileGrid.style.setProperty('--tile-size', `${tileSize}px`);
  tileGrid.style.setProperty('--tile-gap', `${gap}px`);
  tileGrid.style.setProperty('--tile-font', fontSize);
}

function applyCodeLength(len) {
  state.codeLength = Math.max(4, Math.min(10, Number(len) || 4));
  boardTitle.textContent = `CRACK THE ${state.codeLength}-DIGIT CODE`;
  updateTileSizing();
}

window.addEventListener('resize', () => {
  if (!gameScreen.classList.contains('hidden')) {
    updateTileSizing();
  }
});

function evaluateTiles(guess, secret) {
  let bulls = 0;
  const statuses = [];
  for (let i = 0; i < state.codeLength; i++) {
    if (guess[i] === secret[i]) {
      statuses.push('bull');
      bulls++;
    } else if (secret.includes(guess[i])) {
      statuses.push('cow');
    } else {
      statuses.push('miss');
    }
  }
  return { statuses, bulls };
}

function isValidGuess(str) {
  if (str.length !== state.codeLength || !/^\d+$/.test(str)) return false;
  return new Set(str).size === state.codeLength;
}

function formatMs(ms) {
  const totalSec = Math.floor(ms / 1000);
  const m = String(Math.floor(totalSec / 60)).padStart(2, '0');
  const s = String(totalSec % 60).padStart(2, '0');
  return `${m}:${s}`;
}

function formatNameHtml(fullName) {
  const idx = fullName.lastIndexOf('#');
  if (idx === -1) return fullName;
  const base = fullName.slice(0, idx);
  const tag = fullName.slice(idx);
  return `${base}<span class="user-tag">${tag}</span>`;
}

// ===== GRID BUILDING & ANIMATION =====
function ensureRowCount() {
  const needed = Math.max(INITIAL_ROWS, state.guesses.length + 1);
  while (tileGrid.children.length < needed) {
    const row = document.createElement('div');
    row.className = 'tile-row';
    for (let c = 0; c < state.codeLength; c++) {
      const tile = document.createElement('div');
      tile.className = 'tile';
      row.appendChild(tile);
    }
    tileGrid.appendChild(row);
  }
}

function resetGrid() {
  tileGrid.innerHTML = '';
  state.currentInput = '';
  state.guesses = [];
  state.solvedThisRound = false;
  state.isRevealing = false;
  ensureRowCount();
  updateTileSizing();
}

function updateActiveRow(popIndex = -1) {
  ensureRowCount();
  const rowIdx = state.guesses.length;
  const row = tileGrid.children[rowIdx];
  if (!row) return;

  for (let c = 0; c < state.codeLength; c++) {
    const tile = row.children[c];
    const ch = state.currentInput[c] || '';
    tile.textContent = ch;
    tile.classList.toggle('filled', !!ch);

    if (c === popIndex && ch) {
      tile.classList.remove('pop');
      void tile.offsetWidth;
      tile.classList.add('pop');
    }
  }
  row.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function shakeActiveRow(message) {
  const rowIdx = state.guesses.length;
  const row = tileGrid.children[rowIdx];
  if (row) {
    row.classList.remove('shake');
    void row.offsetWidth;
    row.classList.add('shake');
  }
  errorMsg.textContent = message;
}

function revealRowWithFlip(rowIdx, statuses, onDone) {
  const row = tileGrid.children[rowIdx];
  if (!row) {
    onDone();
    return;
  }
  state.isRevealing = true;

  for (let c = 0; c < state.codeLength; c++) {
    const tile = row.children[c];
    const delay = c * 130;
    setTimeout(() => {
      tile.classList.add('flip');
      setTimeout(() => {
        tile.classList.add(statuses[c]);
      }, 220);
    }, delay);
  }

  setTimeout(() => {
    state.isRevealing = false;
    onDone();
  }, state.codeLength * 130 + 300);
}

// ===== INPUT HANDLERS =====
function handleInputKey(key) {
  if (gameScreen.classList.contains('hidden')) return;
  if (!state.room || state.solvedThisRound || state.isRevealing || state.room.status === 'ended') return;

  errorMsg.textContent = '';

  if (/^\d$/.test(key)) {
    if (state.currentInput.length < state.codeLength) {
      const popIdx = state.currentInput.length;
      state.currentInput += key;
      updateActiveRow(popIdx);
    }
  } else if (key === 'BACK' || key === 'Backspace') {
    if (state.currentInput.length > 0) {
      state.currentInput = state.currentInput.slice(0, -1);
      updateActiveRow(-1);
    }
  } else if (key === 'ENTER' || key === 'Enter') {
    submitCurrentGuess();
  }
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' || e.key === '`' || e.key === '~') {
    bossOverlay.classList.toggle('hidden');
    return;
  }
  if (!bossOverlay.classList.contains('hidden')) return;
  handleInputKey(e.key);
});

document.querySelectorAll('.key-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    handleInputKey(btn.dataset.key);
    btn.blur();
  });
});

// ===== REGISTER PLAYER FOR CURRENT ROUND =====
async function registerPlayerInRoom() {
  await db.from('players').upsert({
    id: state.playerId,
    room_id: state.roomId,
    name: state.displayName,
    guesses_used: 0,
    solved: false,
    solve_time_ms: 0,
    total_wins: 0,
    total_points: 0
  }, { onConflict: 'id' });
}

// ===== JOIN ROOM =====
joinBtn.addEventListener('click', async () => {
  const name = usernameInput.value.trim().replace(/#/g, '');
  const tag = tagInput.value.trim();
  const room = roomInput.value.trim().toUpperCase();
  const selectedLen = parseInt(lengthSelect.value, 10) || 4;

  if (!name) return alert('Enter a handle.');
  if (!/^\d{4}$/.test(tag)) return alert('Enter a valid 4-digit ID tag (e.g. 4829).');
  if (!room) return alert('Enter a room code.');

  localStorage.setItem(LS_NAME_KEY, name);
  localStorage.setItem(LS_TAG_KEY, tag);
  localStorage.setItem(LS_ROOM_KEY, room);

  state.username = name;
  state.userTag = tag;
  state.displayName = `${name}#${tag}`;
  state.globalId = `${name.toLowerCase()}#${tag}`;
  state.roomId = room;
  state.playerId = `${room}_${state.globalId}`;

  joinBtn.disabled = true;
  joinBtn.textContent = 'JOINING...';

  const { data: existingRoom } = await db
    .from('rooms')
    .select('*')
    .eq('id', room)
    .maybeSingle();

  if (!existingRoom) {
    const newRoom = {
      id: room,
      secret_code: generateSecretCode(selectedLen),
      status: 'playing',
      winner: null,
      panic_ends_at: null,
      round_num: 1
    };
    await db.from('rooms').insert(newRoom);
    state.room = newRoom;
  } else if (existingRoom.secret_code.length !== selectedLen) {
    const updatedSecret = generateSecretCode(selectedLen);
    const { data: updatedRoom } = await db
      .from('rooms')
      .update({
        secret_code: updatedSecret,
        status: 'playing',
        winner: null,
        panic_ends_at: null
      })
      .eq('id', room)
      .select()
      .single();

    await db.from('players').delete().eq('room_id', room);
    state.room = updatedRoom || { ...existingRoom, secret_code: updatedSecret, status: 'playing', winner: null, panic_ends_at: null };
  } else {
    state.room = existingRoom;
  }

  await registerPlayerInRoom();

  roomLabel.textContent = room;
  joinScreen.classList.add('hidden');
  gameScreen.classList.remove('hidden');

  // Apply sizing AFTER gameScreen is visible so clientWidth is measured accurately
  applyCodeLength(state.room.secret_code.length);
  resetGrid();
  await Promise.all([fetchPlayers(), fetchGlobalLeaderboard()]);
  syncRoomUI();
  startRoundTimer();
  subscribeRealtime();
});

// ===== REALTIME SUBSCRIPTION =====
function subscribeRealtime() {
  db.channel(`room_${state.roomId}`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'rooms', filter: `id=eq.${state.roomId}` },
      async (payload) => {
        const updated = payload.new;
        const roundChanged = state.room && (updated.round_num !== state.room.round_num || updated.secret_code !== state.room.secret_code);
        state.room = updated;

        if (roundChanged) {
          applyCodeLength(updated.secret_code.length);
          resetGrid();
          errorMsg.textContent = '';
          startRoundTimer();
          await registerPlayerInRoom();
          await fetchPlayers();
        }
        syncRoomUI();
      }
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'players', filter: `room_id=eq.${state.roomId}` },
      () => fetchPlayers()
    )
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'global_leaderboard' },
      () => fetchGlobalLeaderboard()
    )
    .subscribe();
}

async function fetchPlayers() {
  const { data } = await db
    .from('players')
    .select('*')
    .eq('room_id', state.roomId);
  if (data) {
    state.players = data;
    renderPlayers();
    renderLeaderboard();
  }
}

async function fetchGlobalLeaderboard() {
  const { data } = await db
    .from('global_leaderboard')
    .select('*')
    .order('total_points', { ascending: false })
    .limit(15);
  if (data) {
    state.globalBoard = data;
    renderGlobalLeaderboard();
  }
}

// ===== ROUND & TIMER UI =====
function syncRoomUI() {
  if (!state.room) return;
  roundLabel.textContent = `Round ${state.room.round_num}`;

  if (state.room.status === 'panic' && state.room.panic_ends_at) {
    panicBanner.classList.remove('hidden');
    panicText.textContent = `${state.room.winner} CRACKED IT!`;
    startPanicCountdown(state.room.panic_ends_at);
    newRoundBtn.classList.remove('hidden');
  } else if (state.room.status === 'ended') {
    panicBanner.classList.remove('hidden');
    panicText.textContent = `Round over! Winner: ${state.room.winner || 'None'} · Code was ${state.room.secret_code}`;
    panicCountdown.textContent = '';
    newRoundBtn.classList.remove('hidden');
    clearInterval(state.panicInterval);
  } else {
    panicBanner.classList.add('hidden');
    newRoundBtn.classList.add('hidden');
    clearInterval(state.panicInterval);
  }
}

function startRoundTimer() {
  clearInterval(state.timerInterval);
  state.roundStartTime = Date.now();
  state.timerInterval = setInterval(() => {
    if (state.solvedThisRound || state.room?.status === 'ended') return;
    timerBadge.textContent = formatMs(Date.now() - state.roundStartTime);
  }, 500);
}

function startPanicCountdown(endsAt) {
  clearInterval(state.panicInterval);
  const tick = async () => {
    const remaining = Math.max(0, Math.ceil((endsAt - Date.now()) / 1000));
    panicCountdown.textContent = `${remaining}s`;
    if (remaining <= 0) {
      clearInterval(state.panicInterval);
      if (state.room.status !== 'ended') {
        await db.from('rooms').update({ status: 'ended' }).eq('id', state.roomId);
      }
    }
  };
  tick();
  state.panicInterval = setInterval(tick, 500);
}

// ===== UPDATE GLOBAL LEADERBOARD =====
async function updateGlobalStats(pointsEarned, wonFirst, guessNum) {
  const { data: existing } = await db
    .from('global_leaderboard')
    .select('*')
    .eq('id', state.globalId)
    .maybeSingle();

  if (!existing) {
    await db.from('global_leaderboard').insert({
      id: state.globalId,
      display_name: state.displayName,
      total_wins: wonFirst ? 1 : 0,
      total_points: pointsEarned,
      best_guesses: guessNum
    });
  } else {
    const newBest = existing.best_guesses
      ? Math.min(existing.best_guesses, guessNum)
      : guessNum;
    await db.from('global_leaderboard').update({
      display_name: state.displayName,
      total_wins: existing.total_wins + (wonFirst ? 1 : 0),
      total_points: existing.total_points + pointsEarned,
      best_guesses: newBest,
      updated_at: new Date().toISOString()
    }).eq('id', state.globalId);
  }
}

// ===== SUBMIT GUESS =====
function submitCurrentGuess() {
  const val = state.currentInput;
  if (val.length < state.codeLength) {
    shakeActiveRow(`Enter ${state.codeLength} digits.`);
    return;
  }
  if (!isValidGuess(val)) {
    shakeActiveRow(`All ${state.codeLength} digits must be UNIQUE.`);
    return;
  }

  const rowIdx = state.guesses.length;
  const { statuses, bulls } = evaluateTiles(val, state.room.secret_code);
  state.guesses.push({ guess: val, statuses });
  state.currentInput = '';
  ensureRowCount();

  revealRowWithFlip(rowIdx, statuses, async () => {
    const guessNum = state.guesses.length;
    const solved = bulls === state.codeLength;
    const elapsed = Date.now() - state.roundStartTime;

    if (solved) {
      state.solvedThisRound = true;
      const isFirstSolver = state.room.status === 'playing';
      const bonus = state.codeLength - 4;
      const pointsEarned = isFirstSolver
        ? Math.max(5, 12 + bonus - guessNum)
        : Math.max(2, 6 + Math.floor(bonus / 2) - Math.floor(guessNum / 2));

      await db.from('players').upsert({
        id: state.playerId,
        room_id: state.roomId,
        name: state.displayName,
        guesses_used: guessNum,
        solved: true,
        solve_time_ms: elapsed,
        total_wins: isFirstSolver ? 1 : 0,
        total_points: pointsEarned,
        best_guesses: guessNum
      }, { onConflict: 'id' });

      await updateGlobalStats(pointsEarned, isFirstSolver, guessNum);

      if (isFirstSolver) {
        await db.from('rooms').update({
          status: 'panic',
          winner: state.displayName,
          panic_ends_at: Date.now() + 15000
        }).eq('id', state.roomId);
      }
    } else {
      await db.from('players').upsert({
        id: state.playerId,
        room_id: state.roomId,
        name: state.displayName,
        guesses_used: guessNum
      }, { onConflict: 'id' });
    }
  });
}

// ===== NEW ROUND =====
newRoundBtn.addEventListener('click', async () => {
  const nextRound = (state.room?.round_num || 1) + 1;

  await db.from('players').delete().eq('room_id', state.roomId);

  await db.from('rooms').update({
    secret_code: generateSecretCode(state.codeLength),
    status: 'playing',
    winner: null,
    panic_ends_at: null,
    round_num: nextRound
  }).eq('id', state.roomId);
});

// ===== RENDER SIDEBAR =====
function renderPlayers() {
  playerCountEl.textContent = `${state.players.length}/8`;
  const sorted = [...state.players].sort((a, b) => {
    if (a.solved && !b.solved) return -1;
    if (!a.solved && b.solved) return 1;
    return a.guesses_used - b.guesses_used;
  });

  livePlayersEl.innerHTML = sorted.map((p) => {
    const isMe = p.id === state.playerId;
    const tag = p.solved
      ? `<span class="status-tag solved">SOLVED (${p.guesses_used})</span>`
      : `<span class="status-tag">Guess #${p.guesses_used}</span>`;
    return `
      <div class="player-row ${isMe ? 'is-me' : ''} ${p.solved ? 'is-solved' : ''}">
        <span>${formatNameHtml(p.name)}${isMe ? ' (you)' : ''}</span>
        ${tag}
      </div>
    `;
  }).join('');
}

function renderLeaderboard() {
  const sorted = [...state.players]
    .filter((p) => p.total_points > 0)
    .sort((a, b) => b.total_points - a.total_points);

  if (sorted.length === 0) {
    leaderboardEl.innerHTML = '<div class="empty-list">No scores yet this round.</div>';
    return;
  }

  leaderboardEl.innerHTML = sorted.map((p, i) => `
    <div class="lb-row ${p.id === state.playerId ? 'is-me' : ''}">
      <span>#${i + 1} ${formatNameHtml(p.name)}</span>
      <strong>${p.total_points}</strong>
    </div>
  `).join('');
}

function renderGlobalLeaderboard() {
  if (state.globalBoard.length === 0) {
    globalLeaderboardEl.innerHTML = '<div class="empty-list">Global rankings appear here.</div>';
    return;
  }

  globalLeaderboardEl.innerHTML = state.globalBoard.map((p, i) => `
    <div class="lb-row ${p.id === state.globalId ? 'is-me' : ''}">
      <span>#${i + 1} ${formatNameHtml(p.display_name)} <small class="user-tag">(${p.total_wins}W)</small></span>
      <strong>${p.total_points}</strong>
    </div>
  `).join('');
}