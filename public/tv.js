const roomCode = (window.location.pathname.split('/')[2] || '').toUpperCase();
const apiBase = `/api/games/${encodeURIComponent(roomCode)}`;
const hostToken = new URLSearchParams(window.location.hash.slice(1)).get('hostKey') || '';
const autoUnlock = new URLSearchParams(window.location.search).get('cast') === '1';
const guestUrl = `${window.location.origin}/guest/${roomCode}`;

// Safari on iOS does not carry a click on this page into YouTube's
// cross-origin iframe, so a programmatic play can be blocked until the viewer
// taps the player itself. Keep the action armed instead of reporting a false
// failure, and tell the user what to do.
const isIosDevice = /iPad|iPhone|iPod/.test(navigator.userAgent)
  || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);

const els = {
  audioOverlay: document.getElementById('audio-unlock-overlay'),
  audioOverlayIosTip: document.getElementById('audio-overlay-ios-tip'),
  iosTapTip: document.getElementById('tv-ios-tap-tip'),
  statusOverlay: document.getElementById('tv-status-overlay'),
  statusTitle: document.getElementById('tv-status-title'),
  statusCopy: document.getElementById('tv-status-copy'),
  connectionBadge: document.getElementById('tv-connection-badge'),
  ytStage: document.getElementById('yt-stage'),
  tvCover: document.getElementById('tv-cover'),
  tvGameName: document.getElementById('tv-game-name'),
  viewIdle: document.getElementById('view-idle'),
  idleHeadline: document.getElementById('idle-headline'),
  idleSub: document.getElementById('idle-sub'),
  viewPlaying: document.getElementById('view-playing'),
  countdownNumber: document.getElementById('countdown-number'),
  countdownProgress: document.getElementById('countdown-progress'),
  viewGuessing: document.getElementById('view-guessing'),
  viewRevealedTitleOnly: document.getElementById('view-revealed-title-only'),
  revealTitleOnly: document.getElementById('reveal-title-only'),
  revealPickedByOnly: document.getElementById('reveal-picked-by-only'),
  revealTitle: document.getElementById('reveal-title'),
  revealPickedBy: document.getElementById('reveal-picked-by'),
  guestQrBadge: document.getElementById('tv-guest-qr-badge'),
  guestQrImg: document.getElementById('tv-guest-qr-img'),
};

const RADIUS = 120;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const REVEAL_PLAY_SECONDS = 60;

let player = null;
let playerReady = false;
let audioUnlocked = false;
let waitingForIosTap = false;
let playbackErrorReported = false;
let latestState = null;
let lastHandledNonce = -1;
let loadedVideoId = null;
let snippetMode = false;
let revealMode = false;
let countdownTimer = null;
let loadWatchdog = null;
let snippetStartTimeMs = 0;
let lastReportedSecond = null;

let socket = null;
let socketAuthenticated = false;
let reconnectTimer = null;
let reconnectAttempts = 0;
let fallbackTimer = null;
let stateRequestInFlight = false;
let terminal = false;

els.countdownProgress.style.strokeDasharray = `${CIRCUMFERENCE}`;
els.countdownProgress.style.strokeDashoffset = '0';

function currentSong(state) {
  if (!state || !Array.isArray(state.queue) || !Number.isInteger(state.currentIndex)) return null;
  return state.queue[state.currentIndex] || null;
}

function clearLoadWatchdog() {
  if (loadWatchdog) {
    clearTimeout(loadWatchdog);
    loadWatchdog = null;
  }
}

function startLoadWatchdog() {
  clearLoadWatchdog();
  loadWatchdog = setTimeout(() => {
    if (!snippetMode && !revealMode) return;
    loadWatchdog = null;

    if (isIosDevice) {
      // Keep the action armed: iOS Safari may just be waiting for a gesture
      // inside the YouTube iframe. A later PLAYING event completes the cue.
      waitingForIosTap = true;
      playbackErrorReported = true;
      showIosTapTip(true);
      void reportTvStatus({
        phase: 'LOADING',
        tvError: 'On iPhone or iPad, tap the video once to start playback; the song will continue from there.',
      });
      return;
    }

    snippetMode = false;
    revealMode = false;
    playbackErrorReported = true;
    stopCountdownTimer();
    setCoverView('IDLE');
    void reportTvStatus({
      phase: 'IDLE',
      tvError: 'Playback did not start within 10 seconds. Click inside the TV tab to unlock audio, or try another YouTube video.',
    });
  }, 10000);
}

function reportTvStatus(payload) {
  if (!hostToken || terminal) return Promise.resolve();
  return fetch(`${apiBase}/tv-status`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${hostToken}`,
    },
    body: JSON.stringify(payload),
  })
    .then((response) => {
      if (response.status === 401) failAuth();
      if (response.status === 404) failExpired();
    })
    .catch(() => {
      // Keep the TV UI running; the socket reconnect loop handles connectivity.
    });
}

function stopCountdownTimer() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

function setCoverView(mode) {
  if (mode === 'REVEALED_VIDEO') {
    els.tvCover.classList.add('hidden');
    els.ytStage.classList.add('is-revealed');
    return;
  }

  els.ytStage.classList.remove('is-revealed');
  els.tvCover.classList.remove('hidden');
  els.viewIdle.style.display = mode === 'IDLE' || mode === 'LOADING' ? 'block' : 'none';
  els.viewPlaying.style.display = mode === 'PLAYING_SNIPPET' ? 'flex' : 'none';
  els.viewGuessing.style.display = mode === 'GUESSING' ? 'block' : 'none';
  els.viewRevealedTitleOnly.style.display = mode === 'REVEALED_TITLE_ONLY' ? 'flex' : 'none';

  if (mode === 'IDLE') {
    els.idleHeadline.textContent = 'Get Ready!';
    els.idleSub.textContent = 'Waiting for host to start the next song…';
  } else if (mode === 'LOADING') {
    els.idleHeadline.textContent = 'Loading…';
    els.idleSub.textContent = 'Cueing up the next track';
  }
}

function showIosTapTip(show) {
  if (!isIosDevice || !els.iosTapTip) return;
  els.iosTapTip.style.display = show ? 'block' : 'none';
}

function clearIosWait() {
  waitingForIosTap = false;
  showIosTapTip(false);
}

function updateCountdownVisual(remainingMs, totalMs) {
  const clampedRemaining = Math.max(0, remainingMs);
  const secondsLeft = Math.ceil(clampedRemaining / 1000);
  els.countdownNumber.textContent = String(secondsLeft);

  const fraction = totalMs > 0 ? clampedRemaining / totalMs : 0;
  els.countdownProgress.style.strokeDashoffset = String(CIRCUMFERENCE * (1 - fraction));

  if (secondsLeft !== lastReportedSecond) {
    lastReportedSecond = secondsLeft;
    void reportTvStatus({ remainingSeconds: secondsLeft });
  }
}

function startSnippetCountdown(durationSeconds) {
  if (countdownTimer) return;
  const totalMs = Math.max(1, Number(durationSeconds) || 8) * 1000;
  snippetStartTimeMs = performance.now();
  lastReportedSecond = null;

  setCoverView('PLAYING_SNIPPET');
  void reportTvStatus({ phase: 'PLAYING_SNIPPET', remainingSeconds: Math.ceil(totalMs / 1000) });
  updateCountdownVisual(totalMs, totalMs);

  countdownTimer = setInterval(() => {
    const elapsed = performance.now() - snippetStartTimeMs;
    const remaining = totalMs - elapsed;

    if (remaining <= 0) {
      stopCountdownTimer();
      snippetMode = false;
      if (player && playerReady) player.pauseVideo();
      setCoverView('GUESSING');
      void reportTvStatus({ phase: 'GUESSING', remainingSeconds: 0 });
    } else {
      updateCountdownVisual(remaining, totalMs);
    }
  }, 100);
}

function startRevealCountdown(durationSeconds) {
  if (countdownTimer) return;
  const totalMs = Math.max(1, Number(durationSeconds) || REVEAL_PLAY_SECONDS) * 1000;
  const startMs = performance.now();
  let lastSec = Math.ceil(totalMs / 1000);
  void reportTvStatus({ phase: 'REVEALED', remainingSeconds: lastSec });

  countdownTimer = setInterval(() => {
    const remaining = totalMs - (performance.now() - startMs);
    if (remaining <= 0) {
      stopCountdownTimer();
      revealMode = false;
      if (player && playerReady) player.pauseVideo();
      void reportTvStatus({ phase: 'REVEALED', remainingSeconds: 0 });
    } else {
      const secondsLeft = Math.ceil(remaining / 1000);
      if (secondsLeft !== lastSec) {
        lastSec = secondsLeft;
        void reportTvStatus({ remainingSeconds: secondsLeft });
      }
    }
  }, 100);
}

function updateRevealText(state) {
  const song = currentSong(state);
  const title = typeof song?.title === 'string' && song.title ? song.title : 'Song Title';
  els.revealTitle.textContent = title;
  els.revealTitleOnly.textContent = title;

  const pickedBy = song?.addedBy && song.addedBy !== 'Host' ? `Picked by ${String(song.addedBy)}` : '';
  els.revealPickedBy.textContent = pickedBy;
  els.revealPickedBy.style.display = pickedBy ? 'block' : 'none';
  els.revealPickedByOnly.textContent = pickedBy;
  els.revealPickedByOnly.style.display = pickedBy ? 'block' : 'none';
}

function initYouTubePlayer() {
  if (player || !window.YT?.Player) return;
  player = new window.YT.Player('yt-player', {
    host: 'https://www.youtube-nocookie.com',
    width: '100%',
    height: '100%',
    playerVars: {
      autoplay: 0,
      controls: 1,
      rel: 0,
      modestbranding: 1,
      iv_load_policy: 3,
      playsinline: 1,
      origin: window.location.origin,
    },
    events: {
      onReady: () => {
        playerReady = true;
        if (autoUnlock) unlockAudio();
        if (!latestState) {
          setCoverView('IDLE');
          return;
        }
        if (latestState.phase === 'GUESSING') {
          setCoverView('GUESSING');
        } else if (latestState.phase === 'IDLE') {
          setCoverView('IDLE');
        } else {
          handleStateUpdate(latestState, true);
        }
      },
      onStateChange: (event) => {
        if (event.data === window.YT.PlayerState.CUED && (snippetMode || revealMode)) {
          player.playVideo();
        }
        if (event.data === window.YT.PlayerState.PLAYING) {
          clearLoadWatchdog();
          clearIosWait();
          if (isIosDevice || playbackErrorReported) {
            // The iframe produced sound, so any earlier "tap to play" hint is
            // no longer accurate and the host can show TV Ready.
            playbackErrorReported = false;
            void reportTvStatus({ tvConnected: true, tvAudioUnlocked: true, tvError: null });
          }
          if (snippetMode && !countdownTimer) {
            startSnippetCountdown(latestState?.durationSeconds || 8);
          } else if (revealMode && !countdownTimer) {
            startRevealCountdown(REVEAL_PLAY_SECONDS);
          }
        }
        if (event.data === window.YT.PlayerState.ENDED) {
          if (snippetMode) {
            snippetMode = false;
            stopCountdownTimer();
            setCoverView('GUESSING');
            void reportTvStatus({ phase: 'GUESSING', remainingSeconds: 0 });
          } else if (revealMode) {
            revealMode = false;
            stopCountdownTimer();
            void reportTvStatus({ phase: 'REVEALED', remainingSeconds: 0 });
          }
        }
      },
      onError: (event) => {
        clearLoadWatchdog();
        clearIosWait();
        playbackErrorReported = true;
        stopCountdownTimer();
        snippetMode = false;
        revealMode = false;
        let message = `YouTube Player Error (code ${event.data}).`;
        if (event.data === 101 || event.data === 150) {
          message = 'This video owner disabled embedding. Please try another YouTube upload (for example, a lyric video).';
        } else if (event.data === 100) {
          message = 'Video not found or private.';
        }
        setCoverView('IDLE');
        void reportTvStatus({ phase: 'IDLE', tvError: message });
      },
    },
  });
}

window.onYouTubeIframeAPIReady = initYouTubePlayer;
if (window.YT?.Player) initYouTubePlayer();

function handleAction(state) {
  if (!playerReady || !player) return;
  const song = currentSong(state);

  if (state.lastAction === 'RESET' || !song) {
    clearLoadWatchdog();
    clearIosWait();
    stopCountdownTimer();
    snippetMode = false;
    revealMode = false;
    player.pauseVideo();
    setCoverView('IDLE');
    return;
  }

  if (state.lastAction === 'STOP') {
    clearLoadWatchdog();
    clearIosWait();
    stopCountdownTimer();
    snippetMode = false;
    revealMode = false;
    player.pauseVideo();
    if (state.phase === 'REVEALED') {
      updateRevealText(state);
      setCoverView(state.revealVideoOnTv ? 'REVEALED_VIDEO' : 'REVEALED_TITLE_ONLY');
    } else {
      setCoverView('IDLE');
    }
    return;
  }

  if (state.lastAction === 'PLAY' || state.lastAction === 'PLAY_AGAIN') {
    stopCountdownTimer();
    snippetMode = true;
    revealMode = false;
    setCoverView('LOADING');
    startLoadWatchdog();
    player.unMute();
    player.setVolume(100);

    const startSeconds = Number(song.startSeconds) || 0;
    if (loadedVideoId === song.videoId && state.lastAction === 'PLAY_AGAIN') {
      player.seekTo(startSeconds, true);
      player.playVideo();
      if (player.getPlayerState?.() === window.YT.PlayerState.PLAYING) {
        startSnippetCountdown(Number(state.durationSeconds) || 8);
      }
    } else {
      loadedVideoId = song.videoId;
      player.loadVideoById({ videoId: song.videoId, startSeconds });
    }
    return;
  }

  if (state.lastAction === 'REVEAL') {
    stopCountdownTimer();
    snippetMode = false;
    revealMode = true;
    updateRevealText(state);
    setCoverView(state.revealVideoOnTv ? 'REVEALED_VIDEO' : 'REVEALED_TITLE_ONLY');
    player.unMute();
    player.setVolume(100);

    if (loadedVideoId !== song.videoId) {
      loadedVideoId = song.videoId;
      startLoadWatchdog();
      const resumeAt = (Number(song.startSeconds) || 0) + (Number(state.durationSeconds) || 8);
      player.loadVideoById({ videoId: song.videoId, startSeconds: resumeAt });
    } else {
      player.playVideo();
      if (player.getPlayerState?.() === window.YT.PlayerState.PLAYING) {
        startRevealCountdown(REVEAL_PLAY_SECONDS);
      }
    }
  }
}

function showConnectionBadge(text) {
  els.connectionBadge.textContent = text;
  els.connectionBadge.style.display = 'block';
}

function hideConnectionBadge() {
  els.connectionBadge.style.display = 'none';
}

function handleStateUpdate(state, force = false) {
  if (!state || typeof state !== 'object') return;
  latestState = state;

  if (state.phase === 'REVEALED') {
    updateRevealText(state);
    setCoverView(state.revealVideoOnTv ? 'REVEALED_VIDEO' : 'REVEALED_TITLE_ONLY');
  }

  els.guestQrBadge.style.display = state.showGuestQrOnTv ? 'flex' : 'none';

  if (force || state.actionNonce !== lastHandledNonce) {
    lastHandledNonce = state.actionNonce;
    if (force && state.phase === 'GUESSING') {
      setCoverView('GUESSING');
    } else if (force && state.phase === 'IDLE') {
      setCoverView('IDLE');
    } else {
      handleAction(state);
    }
  }
}

function failAuth() {
  showTerminal(
    'TV Link Invalid',
    'This TV link is missing a valid host key. Open the TV Display from the private host controller link.'
  );
}

function failExpired() {
  showTerminal(
    'Game Expired',
    'This room closed after one hour of inactivity. Ask the host to create a new game and reopen the TV display.'
  );
}

function showTerminal(title, copy) {
  if (terminal) return;
  terminal = true;
  socketAuthenticated = false;
  stopFallback();
  if (reconnectTimer) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
  hideConnectionBadge();
  closeSocket();
  clearLoadWatchdog();
  clearIosWait();
  playbackErrorReported = false;
  stopCountdownTimer();
  snippetMode = false;
  revealMode = false;
  if (player && playerReady) {
    try {
      player.pauseVideo();
    } catch {
      // The player may already be disposed.
    }
  }
  els.guestQrBadge.style.display = 'none';
  els.statusTitle.textContent = title;
  els.statusCopy.textContent = copy;
  els.statusOverlay.style.display = 'flex';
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

function stopFallback() {
  if (fallbackTimer) {
    clearInterval(fallbackTimer);
    fallbackTimer = null;
  }
}

async function fetchStateOnce() {
  if (!hostToken || terminal || socketAuthenticated || stateRequestInFlight) return;
  stateRequestInFlight = true;
  try {
    const response = await fetch(`${apiBase}/state`, {
      headers: { Authorization: `Bearer ${hostToken}` },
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
    handleStateUpdate(await response.json());
  } catch {
    // Socket reconnect will retry.
  } finally {
    stateRequestInFlight = false;
  }
}

function startFallback() {
  if (terminal || !hostToken || socketAuthenticated) return;
  if (!fallbackTimer) fallbackTimer = setInterval(fetchStateOnce, 5000);
  void fetchStateOnce();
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

  showConnectionBadge(reconnectAttempts > 0 ? 'Reconnecting…' : 'Connecting…');
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  let current;
  try {
    current = new WebSocket(`${protocol}//${window.location.host}${apiBase}/events`);
  } catch {
    showConnectionBadge('Reconnecting…');
    scheduleReconnect();
    startFallback();
    return;
  }
  socket = current;

  current.addEventListener('open', () => {
    if (socket !== current) return;
    current.send(JSON.stringify({ type: 'AUTH', token: hostToken, role: 'tv' }));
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

    const firstAuthenticatedMessage = !socketAuthenticated;
    socketAuthenticated = true;
    reconnectAttempts = 0;
    stopFallback();
    hideConnectionBadge();
    handleStateUpdate(message.state);

    if (firstAuthenticatedMessage) {
      void reportTvStatus({ tvConnected: true, tvAudioUnlocked: audioUnlocked });
    }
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

    showConnectionBadge(reconnectAttempts > 0 ? 'Reconnecting…' : 'Connection lost — reconnecting…');
    startFallback();
    scheduleReconnect();
  });

  current.addEventListener('error', () => {
    // The following close event owns reconnect/fallback behavior.
  });
}

async function loadRoomInfo() {
  if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
    showTerminal('TV Link Invalid', 'This is not a valid game link. Ask the host for the current TV display link.');
    return;
  }

  els.guestQrImg.src = `https://api.qrserver.com/v1/create-qr-code/?size=160x160&data=${encodeURIComponent(guestUrl)}`;

  try {
    const response = await fetch(`${apiBase}/public`, { cache: 'no-store' });
    if (response.status === 404) {
      failExpired();
      return;
    }
    if (!response.ok) return;
    const data = await response.json();
    if (data.name) {
      els.tvGameName.textContent = data.name;
      document.title = `${data.name} — TV Display`;
    }
  } catch {
    // The state socket/fallback will report connectivity.
  }
}

function unlockAudio() {
  if (audioUnlocked) return;
  try {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (AudioContextClass) {
      const context = new AudioContextClass();
      if (context.state === 'suspended') void context.resume();
    }
  } catch {
    // AudioContext is optional; the click still unlocks video autoplay.
  }

  audioUnlocked = true;
  els.audioOverlay.style.display = 'none';
  if (player && playerReady) {
    player.unMute();
    player.setVolume(100);
  }
  if (isIosDevice) {
    // The click unlocked this page, but not YouTube's cross-origin iframe.
    // Wait for a PLAYING event before telling the host the TV is ready.
    showIosTapTip(true);
    void reportTvStatus({ tvConnected: true, tvAudioUnlocked: false });
  } else {
    void reportTvStatus({ tvConnected: true, tvAudioUnlocked: true });
  }
}

els.audioOverlay.addEventListener('click', unlockAudio);

if (isIosDevice && els.audioOverlayIosTip) els.audioOverlayIosTip.hidden = false;

if (!hostToken) {
  showTerminal(
    'TV Link Invalid',
    'This TV link is missing its private host key. Open the TV Display from the host controller.'
  );
  void loadRoomInfo();
} else if (!/^[A-Z2-9]{6}$/.test(roomCode)) {
  showTerminal('TV Link Invalid', 'This is not a valid game link. Ask the host for the current TV display link.');
} else {
  void loadRoomInfo();
  startFallback();
  connectSocket();
  if (autoUnlock) unlockAudio();
}

window.addEventListener('online', () => {
  if (!terminal && hostToken && !socket) connectSocket();
});

window.addEventListener('pagehide', () => {
  if (!hostToken || terminal) return;
  try {
    void fetch(`${apiBase}/tv-status`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({ tvConnected: false, tvAudioUnlocked: false }),
      keepalive: true,
    });
  } catch {
    // The Durable Object also marks the TV disconnected when the socket closes.
  }
});
