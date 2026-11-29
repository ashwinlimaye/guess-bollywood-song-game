import { hostResumeUrl, rememberHostGame } from '/session.js';

const roomCode = (window.location.pathname.split('/')[2] || '').toUpperCase();
const apiBase = `/api/games/${encodeURIComponent(roomCode)}`;
const hostToken = new URLSearchParams(window.location.hash.slice(1)).get('hostKey') || '';

const els = {
  gameTitle: document.getElementById('game-title'),
  roomCode: document.getElementById('room-code'),
  tvStatusPill: document.getElementById('tv-status-pill'),
  tvStatusText: document.getElementById('tv-status-text'),
  castTvBtn: document.getElementById('cast-tv-btn'),
  castDialog: document.getElementById('tv-cast-dialog'),
  castDialogClose: document.getElementById('cast-dialog-close'),
  castQr: document.getElementById('cast-qr'),
  castTvUrl: document.getElementById('cast-tv-url'),
  castShareBtn: document.getElementById('cast-share-btn'),
  castCopyBtn: document.getElementById('cast-copy-btn'),
  castOpenHereBtn: document.getElementById('cast-open-here-btn'),
  castChromecastBtn: document.getElementById('cast-chromecast-btn'),
  castSearching: document.getElementById('cast-searching'),
  castOptions: document.getElementById('cast-options'),
  castShowOptionsBtn: document.getElementById('cast-show-options-btn'),
  castOpenHereSearchingBtn: document.getElementById('cast-open-here-searching-btn'),
  castWatchRow: document.getElementById('cast-watch-row'),
  castFallbackNote: document.getElementById('cast-fallback-note'),
  castIosTip: document.getElementById('cast-ios-tip'),
  castDesktopTip: document.getElementById('cast-desktop-tip'),
  castNoTvTip: document.getElementById('cast-no-tv-tip'),
  tvLinkBtn: document.getElementById('tv-link-btn'),
  emptyQueueHint: document.getElementById('empty-queue-hint'),
  hintAddSongsBtn: document.getElementById('hint-add-songs-btn'),
  queueCounter: document.getElementById('queue-counter'),
  hostAccessError: document.getElementById('host-access-error'),
  commandError: document.getElementById('command-error'),
  tvErrorBox: document.getElementById('tv-error-box'),
  currentThumb: document.getElementById('current-thumb'),
  currentTitle: document.getElementById('current-title'),
  currentSub: document.getElementById('current-sub'),
  phaseBadge: document.getElementById('phase-badge'),
  phaseTimer: document.getElementById('phase-timer'),
  btnPlay: document.getElementById('btn-play'),
  btnPlayAgain: document.getElementById('btn-play-again'),
  btnReveal: document.getElementById('btn-reveal'),
  btnStop: document.getElementById('btn-stop'),
  btnNext: document.getElementById('btn-next'),
  durationLabel: document.getElementById('duration-label'),
  durationSlider: document.getElementById('duration-slider'),
  presetBtns: Array.from(document.querySelectorAll('.preset-btn')),
  revealVideoToggle: document.getElementById('reveal-video-toggle'),
  showGuestQrToggle: document.getElementById('show-guest-qr-toggle'),
  searchForm: document.getElementById('yt-search-form'),
  searchInput: document.getElementById('yt-search-input'),
  searchBtn: document.getElementById('yt-search-btn'),
  searchResults: document.getElementById('search-results'),
  addForm: document.getElementById('add-song-form'),
  addSubmit: document.querySelector('#add-song-form button[type="submit"]'),
  ytUrlInput: document.getElementById('yt-url-input'),
  startSecInput: document.getElementById('start-sec-input'),
  customTitleInput: document.getElementById('custom-title-input'),
  addError: document.getElementById('add-error'),
  addSuccess: document.getElementById('add-success'),
  starterSelect: document.getElementById('starter-playlist-select'),
  starterDescription: document.getElementById('starter-description'),
  starterStatus: document.getElementById('starter-status'),
  btnLoadStarter: document.getElementById('btn-load-starter'),
  btnClearQueue: document.getElementById('btn-clear-queue'),
  queueList: document.getElementById('queue-list'),
  playedCard: document.getElementById('played-card'),
  playedSummary: document.getElementById('played-summary'),
  playedList: document.getElementById('played-list'),
  nextThumb: document.getElementById('next-thumb'),
  nextTitle: document.getElementById('next-title'),
  upNextCard: document.getElementById('up-next-card'),
  copyHostLinkBtn: document.getElementById('copy-host-link-btn'),
  shareInviteBtn: document.getElementById('share-invite-btn'),
  hostResumeInput: document.getElementById('host-resume-input'),
  revealHostLinkBtn: document.getElementById('reveal-host-link-btn'),
  helpDialog: document.getElementById('help-dialog'),
  helpBtn: document.getElementById('help-btn'),
  hostHeader: document.querySelector('.host-header'),
  hostTabs: document.getElementById('host-tabs'),
  tabButtons: Array.from(document.querySelectorAll('[role="tab"][data-tab]')),
  tabPlaylist: document.getElementById('tab-playlist'),
  tabQueueCount: document.getElementById('tab-queue-count'),
};

const guestUrl = `${window.location.origin}/guest/${roomCode}`;
const privateHostUrl = hostResumeUrl({ code: roomCode, hostToken });
const tvUrl = `${window.location.origin}/tv/${roomCode}#hostKey=${encodeURIComponent(hostToken)}`;

let latestState = null;
let rememberedGameName = '';
let socket = null;
let socketAuthenticated = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let fallbackTimer = null;
let stateRequestInFlight = false;
let terminal = false;
let starterPlaylists = new Map();
let castAppId = '';
let castReady = false;
let castState = '';
let castWatchActive = false;
let castWatchPending = false;
let castWatchTimer = null;
const CAST_SEARCH_MS = 2500;

const CAST_JOIN_NAMESPACE = 'urn:x-cast:com.guesssong.game';

// Every iOS browser is WebKit-based, and Google does not publish a Cast Web
// Sender SDK for iOS. iPadOS may report a desktop Mac user agent, so include
// the touch-point check. On iOS the header button always opens the TV link/QR
// sheet instead of trying to start a Cast session that cannot work.
const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

// Safari has no Google Cast Web Sender. Keep Chrome's direct Cast path, but
// teach Safari users the AirPlay route when direct casting is unavailable.
const isSafariDesktop = !isIosDevice
  && /^((?!chrome|android).)*safari/i.test(navigator.userAgent);

function applyIosGuidance() {
  if (!isIosDevice) return;
  els.castTvBtn?.setAttribute('aria-label', 'Get the game on a TV');
  els.castTvBtn?.setAttribute('title', 'Get the game on a TV');
  if (els.castIosTip) els.castIosTip.hidden = false;
  if (els.castDesktopTip) els.castDesktopTip.hidden = true;
}

function applyDesktopGuidance() {
  if (isIosDevice) return;
  if (els.castNoTvTip) els.castNoTvTip.hidden = false;
  if (!els.castDesktopTip) return;
  els.castDesktopTip.textContent = isSafariDesktop
    ? "Open the TV display in a new tab, then use Safari's AirPlay button (or Control Center → Screen Mirroring) to send it to an Apple TV."
    : "Open the TV display in a new tab, then use your browser's Cast menu (Chrome: ⋮ → Cast, save and share → Cast) to send that tab to your TV.";
}

// Cast state is reported by Chrome; a sender page cannot enumerate devices or
// start a session without opening Chrome's own picker. Watching the state lets
// us keep the spinner in our dialog and only hand off when a TV is available.
function castCastState() {
  const context = window.cast?.framework?.CastContext?.getInstance?.();
  return typeof context?.getCastState === 'function' ? String(context.getCastState() || '') : '';
}

function updateCastWatch() {
  const { CastState } = window.cast?.framework || {};
  const context = window.cast?.framework?.CastContext?.getInstance?.();
  const connected = castState === (CastState?.CONNECTED || 'CONNECTED')
    || Boolean(context?.getCurrentSession?.());
  const noDevices = castState === (CastState?.NO_DEVICES_AVAILABLE || 'NO_DEVICES_AVAILABLE');
  const watching = castWatchActive && !connected;
  const found = watching && !noDevices;
  if (els.castWatchRow) els.castWatchRow.hidden = !watching || found;
  if (els.castChromecastBtn) els.castChromecastBtn.hidden = !found;
}

function syncCastSearching() {
  if (els.castSearching) els.castSearching.hidden = !castWatchPending;
  if (els.castOptions) els.castOptions.hidden = castWatchPending;
}

function finishCastWatch() {
  if (castWatchTimer) {
    clearTimeout(castWatchTimer);
    castWatchTimer = null;
  }
  if (!castWatchPending) return;
  castWatchPending = false;
  syncCastSearching();
  updateCastWatch();
}

function startCastWatch(options = {}) {
  if (!castReady || isIosDevice) return;
  castWatchActive = true;
  castState = castCastState();
  if (castWatchTimer) clearTimeout(castWatchTimer);
  castWatchTimer = null;
  castWatchPending = Boolean(options.pending);
  if (castWatchPending) castWatchTimer = setTimeout(finishCastWatch, CAST_SEARCH_MS);
  syncCastSearching();
  updateCastWatch();
}

function stopCastWatch() {
  if (castWatchTimer) {
    clearTimeout(castWatchTimer);
    castWatchTimer = null;
  }
  castWatchPending = false;
  syncCastSearching();
  if (!castWatchActive) return;
  castWatchActive = false;
  updateCastWatch();
}

function tabPanelFor(tab) {
  return document.getElementById(tab.getAttribute('aria-controls'));
}

function selectHostTab(name, options = {}) {
  const tab = els.tabButtons.find((button) => button.dataset.tab === name) || els.tabButtons[0];
  if (!tab) return;

  for (const button of els.tabButtons) {
    const selected = button === tab;
    const selectedValue = String(selected);
    if (button.getAttribute('aria-selected') !== selectedValue) {
      button.setAttribute('aria-selected', selectedValue);
    }
    const nextTabIndex = selected ? 0 : -1;
    if (button.tabIndex !== nextTabIndex) button.tabIndex = nextTabIndex;

    const panel = tabPanelFor(button);
    if (panel && panel.hidden === selected) panel.hidden = !selected;
  }

  if (document.body.dataset.activeTab !== tab.dataset.tab) {
    document.body.dataset.activeTab = tab.dataset.tab;
  }
  if (options.focusTab) tab.focus();
  if (options.focusPanel) tabPanelFor(tab)?.focus();
}

function showError(element, message) {
  element.textContent = message;
  element.style.display = 'block';
}

function hideError(element) {
  element.textContent = '';
  element.style.display = 'none';
}

function showCommandError(message) {
  if (terminal) return;
  showError(els.commandError, message);
}

function clearCommandError() {
  hideError(els.commandError);
}

function showAddError(message) {
  if (terminal) return;
  hideError(els.addSuccess);
  showError(els.addError, message);
}

function showAddSuccess(message) {
  hideError(els.addError);
  els.addSuccess.textContent = message;
  els.addSuccess.style.display = 'block';
}

function showStarterStatus(message, isError = false) {
  els.starterStatus.textContent = message;
  els.starterStatus.className = `fine-print status-line${isError ? ' is-error' : ' is-success'}`;
}

function clearStarterStatus() {
  els.starterStatus.textContent = '';
  els.starterStatus.className = 'fine-print';
}

function setTvStatus(text, mode = '') {
  const nextConnected = mode === 'connected';
  const nextReady = mode === 'ready';
  if (els.tvStatusPill.classList.contains('connected') !== nextConnected) {
    els.tvStatusPill.classList.toggle('connected', nextConnected);
  }
  if (els.tvStatusPill.classList.contains('ready') !== nextReady) {
    els.tvStatusPill.classList.toggle('ready', nextReady);
  }
  if (els.tvStatusText.textContent !== text) {
    els.tvStatusText.textContent = text;
  }
}

function lockInterface() {
  for (const element of document.querySelectorAll('button, input, select')) {
    element.disabled = true;
  }
}

function closeSocket() {
  socketAuthenticated = false;
  if (!socket) return;
  const current = socket;
  socket = null;
  try {
    current.close();
  } catch {
    // The socket may already be closed.
  }
}

function enterTerminal(kind, message) {
  if (terminal) return;
  terminal = true;
  stopFallback();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  closeSocket();
  showError(els.hostAccessError, message);
  setTvStatus(kind === 'expired' ? 'Game Expired' : 'Host Access Lost');
  lockInterface();
}

function failAuth(message) {
  enterTerminal(
    'auth',
    message || 'Host authentication failed. Open the private host resume link from the home page or your saved bookmarks.'
  );
}

function failExpired() {
  enterTerminal(
    'expired',
    'This game has expired after one hour of inactivity. Create a new game from the home page.'
  );
}

function authHeaders(extra = {}) {
  return { ...extra, Authorization: `Bearer ${hostToken}` };
}

async function fetchStateOnce() {
  if (!hostToken || terminal || socketAuthenticated || stateRequestInFlight) return;
  stateRequestInFlight = true;
  try {
    const response = await fetch(`${apiBase}/state`, {
      headers: authHeaders(),
      cache: 'no-store',
    });
    if (response.status === 401) {
      failAuth();
      return;
    }
    if (response.status === 404) {
      failExpired();
      return;
    }
    if (!response.ok) return;
    renderState(await response.json());
  } catch {
    // Stay quiet while offline; the socket reconnect loop will retry.
  } finally {
    stateRequestInFlight = false;
  }
}

function stopFallback() {
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
}

function startFallback() {
  if (terminal || !hostToken || socketAuthenticated) return;
  if (!fallbackTimer) {
    fallbackTimer = setInterval(fetchStateOnce, 5000);
  }
  fetchStateOnce();
}

function scheduleReconnect() {
  if (terminal || !hostToken || reconnectTimer) return;
  const delay = Math.min(15000, 1000 * 2 ** Math.min(reconnectAttempts, 4));
  reconnectAttempts += 1;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectSocket();
  }, delay);
}

function connectSocket() {
  if (terminal || !hostToken) return;
  if (socket && (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING)) return;

  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  let current;
  try {
    current = new WebSocket(`${protocol}//${window.location.host}${apiBase}/events`);
  } catch {
    scheduleReconnect();
    startFallback();
    return;
  }
  socket = current;

  current.addEventListener('open', () => {
    if (socket !== current) return;
    current.send(JSON.stringify({ type: 'AUTH', token: hostToken, role: 'host' }));
  });

  current.addEventListener('message', (event) => {
    if (socket !== current) return;
    let message;
    try {
      message = JSON.parse(event.data);
    } catch {
      return;
    }
    if (message?.type !== 'state' || !message.state) return;

    socketAuthenticated = true;
    reconnectAttempts = 0;
    stopFallback();
    renderState(message.state);
  });

  current.addEventListener('close', (event) => {
    if (socket === current) socket = null;
    socketAuthenticated = false;
    if (terminal) return;

    if (event.code === 1000) {
      failExpired();
      return;
    }
    if (event.code === 4001) {
      failAuth();
      return;
    }

    startFallback();
    scheduleReconnect();
    updateConnectionStatus();
  });

  current.addEventListener('error', () => {
    // A close event follows and owns the reconnect/fallback behavior.
  });
}

function updateConnectionStatus() {
  if (terminal) return;
  if (!socketAuthenticated) {
    setTvStatus(reconnectAttempts > 0 ? 'Reconnecting to game…' : 'Connecting to game…');
    return;
  }

  const state = latestState;
  if (!state?.tvConnected) {
    setTvStatus('TV Not Connected');
  } else if (!state.tvAudioUnlocked) {
    setTvStatus('TV Tab Open — Enable audio in TV tab', 'connected');
  } else {
    setTvStatus('TV Tab Ready', 'ready');
  }
}

function renderPhaseLabel(phase) {
  switch (phase) {
    case 'IDLE':
      return 'Ready (Hidden)';
    case 'LOADING':
      return 'Loading Audio…';
    case 'PLAYING_SNIPPET':
      return 'Playing Snippet (Hidden)';
    case 'GUESSING':
      return 'Stopped — Guess the Song!';
    case 'REVEALED':
      return 'Song Revealed & Playing';
    default:
      return phase || 'IDLE';
  }
}

function thumbnailFor(song) {
  const thumbnail = typeof song?.thumbnail === 'string' ? song.thumbnail : '';
  if (/^https?:\/\//i.test(thumbnail)) return thumbnail;
  if (typeof song?.videoId === 'string' && /^[A-Za-z0-9_-]{6,20}$/.test(song.videoId)) {
    return `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`;
  }
  return '';
}

function createQueueButton(label, title, className, onClick, disabled = false) {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.textContent = label;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.disabled = disabled || terminal;
  button.addEventListener('click', onClick);
  return button;
}

function songInfo(song, fallback = 'Untitled song') {
  const info = document.createElement('div');
  info.className = 'queue-info';
  const title = document.createElement('div');
  title.className = 'queue-title';
  title.textContent = typeof song.title === 'string' ? song.title : fallback;
  const sub = document.createElement('div');
  sub.className = 'queue-sub';
  sub.textContent = song.addedBy ? `Added by ${String(song.addedBy)}` : String(song.author || '');
  info.append(title, sub);
  return info;
}

function appendThumbnail(row, song) {
  const thumbnailSrc = thumbnailFor(song);
  if (thumbnailSrc) {
    const thumb = document.createElement('img');
    thumb.className = 'queue-thumb';
    thumb.src = thumbnailSrc;
    thumb.alt = '';
    row.appendChild(thumb);
  }
}

function renderPlayed(played) {
  els.playedSummary.textContent = played.length === 1
    ? '1 song played'
    : `${played.length} songs played`;
  els.playedList.replaceChildren();

  if (played.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'played-empty';
    empty.textContent = 'No songs played yet.';
    els.playedList.appendChild(empty);
    return;
  }

  for (const song of played) {
    const row = document.createElement('div');
    row.className = 'queue-item played-item';
    appendThumbnail(row, song);
    row.appendChild(songInfo(song));
    els.playedList.appendChild(row);
  }
}

function renderQueue(state) {
  const queue = Array.isArray(state.queue) ? state.queue : [];
  const played = Array.isArray(state.played) ? state.played : [];
  const currentIndex = Number.isInteger(state.currentIndex) ? state.currentIndex : -1;

  renderPlayed(played);
  els.queueList.replaceChildren();

  if (queue.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'empty-queue';
    empty.textContent = 'Your queue is empty. Pick a starter playlist, search YouTube, or paste a link.';
    els.queueList.appendChild(empty);
    return;
  }

  // The current song leads the list; the rest of the playlist follows in order.
  const ordered = [];
  if (currentIndex >= 0 && queue[currentIndex]) ordered.push(queue[currentIndex]);
  queue.forEach((song, index) => {
    if (index !== currentIndex) ordered.push(song);
  });

  ordered.forEach((song, position) => {
    const item = document.createElement('div');
    item.className = `queue-item${position === 0 && currentIndex >= 0 ? ' active' : ''}`;

    const songTitle = typeof song.title === 'string' ? song.title : 'Untitled song';

    const number = document.createElement('div');
    number.className = 'queue-num';
    number.textContent = String(position + 1);

    appendThumbnail(item, song);
    const info = songInfo(song, songTitle);
    const actions = document.createElement('div');
    actions.className = 'queue-actions';

    const isSelected = position === 0 && currentIndex >= 0;
    actions.append(
      createQueueButton(
        '▶',
        isSelected ? 'Current song' : `Make ${songTitle} next`,
        'btn btn-sm queue-next',
        () => runCommand({ type: 'SELECT_SONG', id: song.id }),
        isSelected
      ),
      createQueueButton(
        '✕',
        `Remove ${songTitle} from queue`,
        'btn btn-sm btn-danger queue-remove',
        () => {
          if (window.confirm(`Remove “${songTitle}” from the queue?`)) {
            fireCommand({ type: 'REMOVE_SONG', id: song.id });
          }
        }
      )
    );

    item.append(number, info, actions);
    els.queueList.appendChild(item);
  });
}

function renderState(state) {
  if (!state || typeof state !== 'object') return;
  latestState = state;
  const queue = Array.isArray(state.queue) ? state.queue : [];

  if (typeof state.code === 'string') {
    els.roomCode.textContent = state.code;
  }

  if (typeof state.name === 'string' && state.name) {
    els.gameTitle.textContent = state.name;
    document.title = `${state.name} — Host Controller`;
    if (hostToken && rememberedGameName !== state.name) {
      rememberedGameName = state.name;
      rememberHostGame({ code: roomCode, name: state.name, hostToken });
    }
  }

  updateConnectionStatus();
  els.castTvBtn?.classList.toggle('is-ready', Boolean(state.tvConnected && state.tvAudioUnlocked));
  els.castTvBtn?.setAttribute(
    'aria-label',
    state.tvConnected
      ? 'TV connected — open TV setup'
      : isIosDevice ? 'Get the game on a TV' : 'Cast game to TV'
  );

  if (state.tvError) {
    showError(els.tvErrorBox, String(state.tvError));
  } else {
    hideError(els.tvErrorBox);
  }

  const count = queue.length;
  const countLabel = `${count} ${count === 1 ? 'song' : 'songs'}`;
  els.queueCounter.textContent = countLabel;
  els.tabQueueCount.textContent = String(count);
  els.tabPlaylist.setAttribute('aria-label', `Playlist, ${countLabel}`);

  // A brand-new game has no songs yet: point the host straight to the add flow.
  els.emptyQueueHint.hidden = count !== 0;
  els.hintAddSongsBtn.disabled = terminal || count !== 0;

  const currentIndex = Number.isInteger(state.currentIndex) ? state.currentIndex : -1;
  const current = currentIndex >= 0 ? queue[currentIndex] : null;
  if (current) {
    const thumbnailSrc = thumbnailFor(current);
    if (thumbnailSrc) {
      els.currentThumb.src = thumbnailSrc;
      els.currentThumb.style.display = 'block';
    } else {
      els.currentThumb.removeAttribute('src');
      els.currentThumb.style.display = 'none';
    }
    els.currentTitle.textContent = typeof current.title === 'string' ? current.title : 'Untitled song';
    els.currentSub.textContent = current.addedBy ? `Added by ${String(current.addedBy)}` : '';
  } else {
    els.currentThumb.removeAttribute('src');
    els.currentThumb.style.display = 'none';
    els.currentTitle.textContent = 'No song selected';
    els.currentSub.textContent = 'Add a starter playlist or YouTube link to start';
  }

  const next = queue[currentIndex + 1] || null;
  els.upNextCard.hidden = !next;
  if (next) {
    const nextSrc = thumbnailFor(next);
    if (nextSrc) {
      els.nextThumb.src = nextSrc;
      els.nextThumb.style.display = 'block';
    } else {
      els.nextThumb.removeAttribute('src');
      els.nextThumb.style.display = 'none';
    }
    els.nextTitle.textContent = typeof next.title === 'string' ? next.title : 'Untitled song';
  } else {
    els.nextThumb.removeAttribute('src');
    els.nextThumb.style.display = 'none';
    els.nextTitle.textContent = '';
  }

  const phase = typeof state.phase === 'string' ? state.phase : 'IDLE';
  els.phaseBadge.textContent = renderPhaseLabel(phase);
  els.phaseBadge.dataset.phase = phase;
  els.phaseTimer.textContent = `${Number(state.remainingSeconds) || 0}s`;

  const hasSong = Boolean(current);
  els.btnPlay.disabled = terminal || !hasSong;
  els.btnPlayAgain.disabled = terminal || !hasSong;
  els.btnReveal.disabled = terminal || !hasSong;
  els.btnStop.disabled = terminal || !hasSong;
  els.btnNext.disabled = terminal || !current;
  els.btnClearQueue.disabled = terminal || count === 0;

  if (document.activeElement !== els.durationSlider) {
    els.durationSlider.value = String(Number(state.durationSeconds) || 8);
  }
  els.durationLabel.textContent = `${Number(state.durationSeconds) || 8} seconds`;
  for (const button of els.presetBtns) {
    button.classList.toggle('active', Number(button.dataset.sec) === Number(state.durationSeconds));
    button.disabled = terminal;
  }
  els.revealVideoToggle.checked = Boolean(state.revealVideoOnTv);
  els.showGuestQrToggle.checked = Boolean(state.showGuestQrOnTv);

  renderQueue({ ...state, queue, currentIndex });

  if (terminal) {
    lockInterface();
  }
}

async function sendCommand(payload) {
  if (!hostToken) throw new Error('This page is missing the private host key.');
  if (terminal) throw new Error('This game is no longer available.');

  const response = await fetch(`${apiBase}/command`, {
    method: 'POST',
    headers: authHeaders({ 'Content-Type': 'application/json' }),
    body: JSON.stringify(payload),
  });
  const data = await response.json().catch(() => ({}));

  if (response.status === 401) {
    failAuth(data.error);
    throw new Error(data.error || 'Host authentication failed.');
  }
  if (response.status === 404) {
    failExpired();
    throw new Error(data.error || 'This game has expired.');
  }
  if (!response.ok) {
    throw new Error(data.error || 'Command failed.');
  }

  if (data.state) renderState(data.state);
  return data;
}

async function runCommand(payload) {
  clearCommandError();
  try {
    return await sendCommand(payload);
  } catch (error) {
    showCommandError(error.message);
    throw error;
  }
}

function fireCommand(payload) {
  void runCommand(payload).catch(() => {});
}

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    // Fall back for browsers without the Clipboard API.
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.opacity = '0';
    document.body.appendChild(textarea);
    textarea.select();
    const copied = document.execCommand('copy');
    textarea.remove();
    return copied;
  } catch {
    return false;
  }
}

function flashButton(button, message) {
  if (!button) return;
  const originalHtml = button.dataset.originalHtml || button.innerHTML;
  button.dataset.originalHtml = originalHtml;
  button.textContent = message;
  setTimeout(() => {
    button.innerHTML = originalHtml;
  }, 1600);
}

async function shareGuestLink(button) {
  if (!roomCode) return;
  if (navigator.share) {
    try {
      await navigator.share({
        title: latestState?.name || 'Guess Song Game',
        text: `Join room ${roomCode} and add a song to the party queue.`,
        url: guestUrl,
      });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
      // Fall back to copying when the share sheet is unavailable.
    }
  }
  const copied = await copyText(guestUrl);
  flashButton(button, copied ? 'Link copied!' : 'Copy failed');
}

function openTvWindow() {
  if (!hostToken) return;
  const tvWindow = window.open(tvUrl, `song_guesser_tv_${roomCode}`);
  if (tvWindow) {
    clearCommandError();
  } else {
    showCommandError('Your browser blocked the TV window. Allow pop-ups for this site and try again.');
  }
}

async function initCast() {
  applyIosGuidance();
  applyDesktopGuidance();
  if (isIosDevice) return;

  try {
    const response = await fetch('/api/config', { cache: 'no-store' });
    if (!response.ok) return;
    const config = await response.json().catch(() => ({}));
    castAppId = typeof config.castAppId === 'string' ? config.castAppId : '';
  } catch {
    // The TV link/QR flow stays available when config cannot be loaded.
    return;
  }
  if (!castAppId) return;

  // This callback must exist before the Cast SDK script is injected.
  window.__onGCastApiAvailable = (isAvailable) => {
    if (!isAvailable || !window.cast?.framework?.CastContext) return;
    try {
      const context = window.cast.framework.CastContext.getInstance();
      context.setOptions({
        receiverApplicationId: castAppId,
        autoJoinPolicy: window.chrome?.cast?.AutoJoinPolicy?.ORIGIN_SCOPED || 'ORIGIN_SCOPED',
      });
      context.addEventListener(
        window.cast.framework.CastContextEventType.SESSION_STATE_CHANGED,
        onCastSessionStateChanged
      );
      context.addEventListener(
        window.cast.framework.CastContextEventType.CAST_STATE_CHANGED,
        onCastStateChanged
      );
      castState = typeof context.getCastState === 'function' ? String(context.getCastState() || '') : '';
      castReady = true;
      updateCastWatch();
    } catch {
      castReady = false;
    }
  };

  const script = document.createElement('script');
  script.src = 'https://www.gstatic.com/cv/js/sender/v1/cast_sender.js?loadCastFramework=1';
  script.async = true;
  script.onerror = () => {
    castReady = false;
  };
  document.head.appendChild(script);
}

function joinCastSession(session) {
  if (!session || !roomCode || !hostToken || !castReady) return;
  try {
    session.sendMessage(CAST_JOIN_NAMESPACE, { type: 'JOIN', code: roomCode, hostKey: hostToken });
  } catch {
    // The receiver may still be starting; a later session state change retries.
  }
}

function onCastStateChanged(event) {
  if (!castReady || !event?.castState) return;
  castState = String(event.castState);
  const { CastState } = window.cast?.framework || {};
  if (castState === (CastState?.CONNECTED || 'CONNECTED')) castWatchActive = false;
  if (castWatchPending && castState !== (CastState?.NO_DEVICES_AVAILABLE || 'NO_DEVICES_AVAILABLE')) {
    finishCastWatch();
  }
  updateCastWatch();
}

function onCastSessionStateChanged(event) {
  if (!castReady || !event || !window.cast?.framework) return;
  const { SessionState, CastState } = window.cast.framework;
  if (event.sessionState !== SessionState?.SESSION_STARTED && event.sessionState !== SessionState?.SESSION_RESUMED) {
    return;
  }
  finishCastWatch();
  castState = CastState?.CONNECTED || 'CONNECTED';
  castWatchActive = false;
  updateCastWatch();
  joinCastSession(window.cast.framework.CastContext.getInstance().getCurrentSession());
}

const CAST_FALLBACK_TIP = 'You can still play: use this computer’s TV display as the shared screen and run the queue from your phone, or cast that tab manually using the steps below.';
const CAST_NO_DEVICE_TIP = 'Chrome did not detect a TV. This dialog will keep looking — you can wait for one, or use the TV display on this computer as the shared screen and run the queue from your phone.';

function openCastFallback(message, options = {}) {
  if (els.castFallbackNote) {
    els.castFallbackNote.textContent = message;
    els.castFallbackNote.hidden = false;
  }
  startCastWatch(options);
  openCastDialog();
}

async function requestCastSession() {
  if (!castReady || !window.cast?.framework) {
    openCastFallback(CAST_FALLBACK_TIP);
    return;
  }
  try {
    const context = window.cast.framework.CastContext.getInstance();
    const errorCode = await context.requestSession();
    if (errorCode) {
      if (errorCode === 'CANCEL') {
        openCastFallback(`No TV was selected. ${CAST_FALLBACK_TIP}`);
        return;
      }
      const message = `Could not start casting (${String(errorCode)}). ${CAST_FALLBACK_TIP}`;
      showCommandError(message);
      openCastFallback(message);
      return;
    }
    const session = context.getCurrentSession();
    if (!session) {
      openCastFallback(`No cast session started. ${CAST_FALLBACK_TIP}`);
      return;
    }
    clearCommandError();
    joinCastSession(session);
  } catch {
    const message = `Could not start casting. ${CAST_FALLBACK_TIP}`;
    showCommandError(message);
    openCastFallback(message);
  }
}

function handleCastClick() {
  if (castReady && !isIosDevice) {
    castState = castCastState();
    const { CastState } = window.cast.framework;
    if (castState === (CastState?.NO_DEVICES_AVAILABLE || 'NO_DEVICES_AVAILABLE')) {
      // Do not open Chrome's Cast UI when it has no devices: on macOS it can
      // surface as the media-controls bubble. Keep the choice in our dialog.
      openCastFallback(CAST_NO_DEVICE_TIP, { pending: true });
      return;
    }
    void requestCastSession();
  } else openCastDialog();
}

function openCastDialog() {
  if (!els.castDialog || !hostToken) return;
  if (typeof els.castDialog.showModal === 'function') {
    els.castDialog.showModal();
  } else {
    els.castDialog.setAttribute('open', '');
  }
  updateCastWatch();
}

function closeCastDialog() {
  if (!els.castDialog) return;
  stopCastWatch();
  if (els.castFallbackNote) els.castFallbackNote.hidden = true;
  if (typeof els.castDialog.close === 'function') {
    els.castDialog.close();
  } else {
    els.castDialog.removeAttribute('open');
  }
}

async function shareTvLink(button) {
  if (!hostToken || !roomCode) return;
  if (navigator.share) {
    try {
      await navigator.share({
        title: 'Open the Guess Song TV display',
        text: 'Open this link on the TV to show the game.',
        url: tvUrl,
      });
      return;
    } catch (error) {
      if (error?.name === 'AbortError') return;
      // Fall back to copying when the native share sheet is unavailable.
    }
  }
  const copied = await copyText(tvUrl);
  flashButton(button, copied ? 'TV link copied!' : 'Copy failed');
}

async function loadStarterPlaylists() {
  try {
    const response = await fetch('/api/starter-playlists', { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !Array.isArray(data.playlists)) throw new Error('Could not load starter playlists.');

    starterPlaylists = new Map();
    els.starterSelect.replaceChildren();

    if (data.playlists.length === 0) {
      const option = document.createElement('option');
      option.textContent = 'No starter playlists available';
      els.starterSelect.appendChild(option);
      els.btnLoadStarter.disabled = true;
      return;
    }

    for (const playlist of data.playlists) {
      if (!playlist || typeof playlist.id !== 'string') continue;
      const option = document.createElement('option');
      option.value = playlist.id;
      option.textContent = `${playlist.name || 'Playlist'} (${Number(playlist.songCount) || 0} songs)`;
      els.starterSelect.appendChild(option);
      starterPlaylists.set(playlist.id, playlist);
    }
    els.btnLoadStarter.disabled = terminal || starterPlaylists.size === 0;
    updateStarterDescription();
  } catch {
    els.starterSelect.replaceChildren();
    const option = document.createElement('option');
    option.textContent = 'Could not load starter playlists';
    els.starterSelect.appendChild(option);
    els.btnLoadStarter.disabled = true;
  }
}

function updateStarterDescription() {
  const playlist = starterPlaylists.get(els.starterSelect.value);
  els.starterDescription.textContent = playlist?.description || '';
}

async function loadPublicInfo() {
  if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
    enterTerminal('auth', 'This is not a valid game link. Open the private host resume link for your game.');
    return;
  }
  try {
    const response = await fetch(`${apiBase}/public`, { cache: 'no-store' });
    if (response.status === 404) {
      if (!terminal && hostToken) failExpired();
      return;
    }
    if (!response.ok) return;
    const data = await response.json();
    if (data.name) {
      els.gameTitle.textContent = data.name;
      document.title = `${data.name} — Host Controller`;
    }
  } catch {
    // The authenticated state fallback will report connection problems.
  }
}

async function loadStarter() {
  const playlistId = els.starterSelect.value;
  if (!playlistId || !starterPlaylists.has(playlistId)) {
    showStarterStatus('Choose a starter playlist first.', true);
    return;
  }

  els.btnLoadStarter.disabled = true;
  clearStarterStatus();
  try {
    const data = await sendCommand({ type: 'LOAD_STARTER_PLAYLIST', playlistId });
    const name = data.playlistName || starterPlaylists.get(playlistId)?.name || 'starter playlist';
    if (data.addedCount > 0) {
      showStarterStatus(`Added ${data.addedCount} ${data.addedCount === 1 ? 'song' : 'songs'} from “${name}”.`);
    } else {
      showStarterStatus(`All songs from “${name}” are already in the queue.`);
    }
  } catch (error) {
    if (!terminal) showStarterStatus(error.message, true);
  } finally {
    els.btnLoadStarter.disabled = terminal || starterPlaylists.size === 0;
  }
}

els.roomCode.textContent = roomCode || '------';
if (hostToken && roomCode) {
  if (els.castTvUrl) els.castTvUrl.textContent = tvUrl;
  if (els.castQr) {
    els.castQr.src = `https://api.qrserver.com/v1/create-qr-code/?size=220x220&data=${encodeURIComponent(tvUrl)}`;
  }
}
if (hostToken) {
  els.hostResumeInput.value = privateHostUrl;
} else {
  els.hostResumeInput.value = '';
  els.hostResumeInput.disabled = true;
  els.revealHostLinkBtn.disabled = true;
  els.copyHostLinkBtn.disabled = true;
}

if (!hostToken) {
  enterTerminal(
    'auth',
    'This page is missing the private host key. Open your host resume link, which includes the #hostKey=… fragment.'
  );
} else if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
  enterTerminal('auth', 'This is not a valid game link. Open the private host resume link for your game.');
}

els.castTvBtn?.addEventListener('click', handleCastClick);
els.tvLinkBtn?.addEventListener('click', openCastDialog);
els.castDialogClose?.addEventListener('click', closeCastDialog);
els.castDialog?.addEventListener('click', (event) => {
  if (event.target === els.castDialog) closeCastDialog();
});
els.castShareBtn?.addEventListener('click', () => {
  stopCastWatch();
  void shareTvLink(els.castShareBtn);
});
els.castCopyBtn?.addEventListener('click', async () => {
  stopCastWatch();
  const copied = await copyText(tvUrl);
  flashButton(els.castCopyBtn, copied ? 'Copied!' : 'Copy failed');
});
els.castChromecastBtn?.addEventListener('click', () => {
  stopCastWatch();
  void requestCastSession();
});
els.castShowOptionsBtn?.addEventListener('click', finishCastWatch);
els.castOpenHereSearchingBtn?.addEventListener('click', () => {
  closeCastDialog();
  openTvWindow();
});
els.castOpenHereBtn?.addEventListener('click', () => {
  closeCastDialog();
  openTvWindow();
});
els.hintAddSongsBtn?.addEventListener('click', () => {
  selectHostTab('playlist');
  requestAnimationFrame(() => {
    els.searchInput?.focus({ preventScroll: true });
    els.searchInput?.scrollIntoView({ block: 'center' });
  });
});

for (const tab of els.tabButtons) {
  tab.addEventListener('click', () => selectHostTab(tab.dataset.tab));
}

els.hostTabs?.addEventListener('keydown', (event) => {
  const currentIndex = els.tabButtons.indexOf(document.activeElement);
  if (currentIndex === -1) return;

  let nextIndex = null;
  if (event.key === 'ArrowRight') nextIndex = (currentIndex + 1) % els.tabButtons.length;
  else if (event.key === 'ArrowLeft') nextIndex = (currentIndex - 1 + els.tabButtons.length) % els.tabButtons.length;
  else if (event.key === 'Home') nextIndex = 0;
  else if (event.key === 'End') nextIndex = els.tabButtons.length - 1;
  else return;

  event.preventDefault();
  const nextTab = els.tabButtons[nextIndex];
  selectHostTab(nextTab.dataset.tab, { focusTab: true });
});

selectHostTab('play');
els.shareInviteBtn?.addEventListener('click', () => void shareGuestLink(els.shareInviteBtn));
els.helpBtn?.addEventListener('click', () => els.helpDialog?.showModal());
els.helpDialog?.querySelector('[data-dialog-close]')?.addEventListener('click', () => els.helpDialog.close());
els.helpDialog?.addEventListener('click', (event) => {
  if (event.target === els.helpDialog) els.helpDialog.close();
});
els.revealHostLinkBtn.addEventListener('click', () => {
  const revealed = els.hostResumeInput.type === 'text';
  els.hostResumeInput.type = revealed ? 'password' : 'text';
  els.revealHostLinkBtn.textContent = revealed ? 'Reveal' : 'Hide';
  els.revealHostLinkBtn.setAttribute('aria-pressed', String(!revealed));
});

els.btnPlay.addEventListener('click', () => fireCommand({ type: 'PLAY' }));
els.btnPlayAgain.addEventListener('click', () => fireCommand({ type: 'PLAY_AGAIN' }));
els.btnReveal.addEventListener('click', () => fireCommand({ type: 'REVEAL' }));
els.btnStop.addEventListener('click', () => fireCommand({ type: 'STOP' }));
els.btnNext.addEventListener('click', () => fireCommand({ type: 'NEXT' }));

els.durationSlider.addEventListener('input', (event) => {
  els.durationLabel.textContent = `${event.target.value} seconds`;
});
els.durationSlider.addEventListener('change', (event) => {
  fireCommand({ type: 'SET_DURATION', durationSeconds: Number(event.target.value) });
});

for (const button of els.presetBtns) {
  button.addEventListener('click', () => {
    fireCommand({ type: 'SET_DURATION', durationSeconds: Number(button.dataset.sec) });
  });
}

els.revealVideoToggle.addEventListener('change', (event) => {
  fireCommand({ type: 'SET_REVEAL_VIDEO', revealVideoOnTv: event.target.checked });
});

els.showGuestQrToggle.addEventListener('change', (event) => {
  fireCommand({ type: 'SET_SHOW_GUEST_QR', showGuestQrOnTv: event.target.checked });
});

els.btnClearQueue.addEventListener('click', () => {
  if (window.confirm('Clear all songs from the queue?')) {
    fireCommand({ type: 'CLEAR_QUEUE' });
  }
});

els.copyHostLinkBtn.addEventListener('click', async () => {
  if (!hostToken) return;
  const copied = await copyText(privateHostUrl);
  flashButton(els.copyHostLinkBtn, copied ? 'Copied!' : 'Copy failed');
});

els.starterSelect.addEventListener('change', () => {
  clearStarterStatus();
  updateStarterDescription();
});
els.btnLoadStarter.addEventListener('click', () => {
  void loadStarter();
});

els.searchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query || terminal) return;

  els.searchBtn.disabled = true;
  els.searchBtn.textContent = 'Searching…';
  els.searchResults.style.display = 'flex';
  els.searchResults.textContent = 'Searching YouTube…';

  try {
    const response = await fetch(`${apiBase}/search?q=${encodeURIComponent(query)}`, {
      headers: authHeaders(),
      cache: 'no-store',
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Search failed.');

    els.searchResults.replaceChildren();
    const results = Array.isArray(data.results) ? data.results : [];
    if (results.length === 0) {
      els.searchResults.textContent = 'No results found.';
      return;
    }

    for (const item of results) {
      const row = document.createElement('div');
      row.className = 'queue-item search-item host-search-item';

      if (typeof item.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)) {
        const thumb = document.createElement('img');
        thumb.className = 'queue-thumb';
        thumb.src = item.thumbnail;
        thumb.alt = '';
        row.appendChild(thumb);
      }

      const info = document.createElement('div');
      info.className = 'queue-info';
      const title = document.createElement('div');
      title.className = 'queue-title';
      title.textContent = typeof item.title === 'string' ? item.title : 'YouTube video';
      const sub = document.createElement('div');
      sub.className = 'queue-sub';
      sub.textContent = [item.author, item.duration].filter(Boolean).join(' • ');
      info.append(title, sub);

      const addButton = document.createElement('button');
      addButton.type = 'button';
      addButton.className = 'btn btn-sm btn-primary search-add-btn';
      addButton.textContent = '+';
      addButton.setAttribute('aria-label', `Add ${typeof item.title === 'string' ? item.title : 'this video'}`);
      addButton.addEventListener('click', async () => {
        addButton.disabled = true;
        try {
          await sendCommand({
            type: 'ADD_SONG',
            url: item.url,
            startSeconds: Number(els.startSecInput.value) || 0,
            customTitle: item.title,
          });
          // Adding a song returns the user to the search bar with a clean slate.
          els.searchResults.replaceChildren();
          els.searchResults.style.display = 'none';
          els.searchInput.value = '';
          els.searchBtn.textContent = 'Search';
          showAddSuccess(`Added “${item.title}” to the queue.`);
        } catch (error) {
          addButton.disabled = false;
          addButton.textContent = '+';
          if (!terminal) showAddError(error.message);
        }
      });

      row.append(info, addButton);
      els.searchResults.appendChild(row);
    }
  } catch (error) {
    els.searchResults.replaceChildren();
    const message = document.createElement('div');
    message.className = 'error-box';
    message.textContent = error.message;
    els.searchResults.appendChild(message);
  } finally {
    els.searchBtn.disabled = terminal;
    els.searchBtn.textContent = 'Search';
  }
});

els.addForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  if (terminal) return;
  hideError(els.addError);
  hideError(els.addSuccess);
  els.addSubmit.disabled = true;
  els.addSubmit.textContent = 'Adding…';

  try {
    const data = await sendCommand({
      type: 'ADD_SONG',
      url: els.ytUrlInput.value.trim(),
      startSeconds: Number(els.startSecInput.value) || 0,
      customTitle: els.customTitleInput.value.trim(),
    });

    if (data.playlistTitle) {
      const addedCount = Number(data.addedCount) || 1;
      showAddSuccess(`Added ${addedCount} ${addedCount === 1 ? 'song' : 'songs'} from “${data.playlistTitle}”.`);
    } else {
      showAddSuccess(`Added “${data.song?.title || 'the song'}” to the queue.`);
    }
    els.ytUrlInput.value = '';
    els.customTitleInput.value = '';
    els.startSecInput.value = '0';
  } catch (error) {
    if (!terminal) showAddError(error.message);
  } finally {
    els.addSubmit.disabled = terminal;
    els.addSubmit.textContent = 'Add to Queue';
  }
});

void loadPublicInfo();
void loadStarterPlaylists();
void initCast();

if (hostToken && /^[A-Z2-9]{6}$/.test(roomCode)) {
  startFallback();
  connectSocket();
} else {
  updateConnectionStatus();
}

window.addEventListener('online', () => {
  if (!terminal && hostToken && !socket) connectSocket();
});

let lastScrollY = window.scrollY;
let addAnchorY = window.scrollY;
let headerPeekTimer = 0;

const syncChromeOffsets = () => {
  const root = document.documentElement;
  if (els.hostHeader) root.style.setProperty('--header-h', `${els.hostHeader.offsetHeight}px`);
  const tabs = document.querySelector('.host-tabs-shell');
  if (tabs) root.style.setProperty('--tabs-h', `${tabs.offsetHeight}px`);
};
syncChromeOffsets();
window.addEventListener('resize', syncChromeOffsets, { passive: true });

const hideHeader = () => {
  document.body.classList.add('header-hidden');
  window.clearTimeout(headerPeekTimer);
  headerPeekTimer = 0;
};

const updateChromeOnScroll = () => {
  const y = window.scrollY;
  els.hostHeader?.classList.toggle('is-scrolled', y > 24);

  // Once scrolled, the header stays away. Pulling the page down (an upward
  // scroll) summons it briefly; scrolling down puts it away immediately.
  if (y <= 40) {
    window.clearTimeout(headerPeekTimer);
    headerPeekTimer = 0;
    document.body.classList.remove('header-hidden');
  } else if (y < lastScrollY - 10) {
    document.body.classList.remove('header-hidden');
    window.clearTimeout(headerPeekTimer);
    headerPeekTimer = window.setTimeout(() => {
      headerPeekTimer = 0;
      if (window.scrollY > 40) hideHeader();
    }, 3000);
  } else if (y > lastScrollY || !headerPeekTimer) {
    hideHeader();
  }

  // The add panel still collapses only after a deliberate down-scroll.
  if (y > 200 && y - addAnchorY > 90 && y > lastScrollY) {
    document.body.classList.add('chrome-hidden');
  } else if (y < 60 || y < lastScrollY - 10) {
    document.body.classList.remove('chrome-hidden');
    addAnchorY = y;
  }

  lastScrollY = y;
};
window.addEventListener('scroll', updateChromeOnScroll, { passive: true });
updateChromeOnScroll();
