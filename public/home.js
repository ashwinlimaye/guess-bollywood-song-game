import { forgetHostGame, hostResumeUrl, loadHostGames, rememberHostGame } from '/session.js';

const createForm = document.getElementById('create-game-form');
const createButton = document.getElementById('create-game-btn');
const createError = document.getElementById('create-error');
const gameNameInput = document.getElementById('game-name-input');
const resumeForm = document.getElementById('resume-game-form');
const resumeInput = document.getElementById('resume-url-input');
const resumeError = document.getElementById('resume-error');
const recentPanel = document.getElementById('recent-games-panel');
const recentGamesList = document.getElementById('recent-games');
const continuePanel = document.getElementById('continue-game-panel');
const continueLink = document.getElementById('continue-game-link');
const continueMeta = document.getElementById('continue-game-meta');

function showError(element, message) {
  element.textContent = message;
  element.style.display = 'block';
}

function hideError(element) {
  element.textContent = '';
  element.style.display = 'none';
}

function renderRecentGames() {
  const games = loadHostGames();
  recentPanel.style.display = games.length ? 'flex' : 'none';
  recentGamesList.replaceChildren();

  const newest = games[0];
  if (newest) {
    continueLink.href = hostResumeUrl(newest);
    continueMeta.textContent = `${newest.name || 'Bollywood Song Game'} · Room ${newest.code}`;
    continuePanel.style.display = 'flex';
  } else {
    continuePanel.style.display = 'none';
  }

  for (const game of games) {
    const row = document.createElement('div');
    row.className = 'recent-game-row';

    const link = document.createElement('a');
    link.href = hostResumeUrl(game);
    link.className = 'recent-game-link';

    const name = document.createElement('strong');
    name.textContent = game.name || 'Bollywood Song Game';
    const code = document.createElement('span');
    code.textContent = `Room ${game.code}`;
    link.append(name, code);

    const forget = document.createElement('button');
    forget.type = 'button';
    forget.className = 'btn btn-sm btn-danger';
    forget.textContent = 'Forget';
    forget.setAttribute('aria-label', `Forget ${game.name || 'game'} room ${game.code}`);
    forget.addEventListener('click', () => {
      forgetHostGame(game.code);
      renderRecentGames();
    });

    row.append(link, forget);
    recentGamesList.appendChild(row);
  }
}

createForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  hideError(createError);
  createButton.disabled = true;
  createButton.textContent = 'Creating…';

  try {
    const response = await fetch('/api/games', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: gameNameInput.value.trim() }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Could not create the game.');
    if (!data.code || !data.hostToken) throw new Error('The game was created without host credentials. Please try again.');

    const game = { code: data.code, name: data.name || 'Bollywood Song Game', hostToken: data.hostToken };
    rememberHostGame(game);
    window.location.assign(hostResumeUrl(game));
  } catch (error) {
    showError(createError, error.message || 'Could not create the game.');
    createButton.disabled = false;
    createButton.textContent = 'Create Game →';
  }
});

resumeForm.addEventListener('submit', (event) => {
  event.preventDefault();
  hideError(resumeError);

  try {
    let url;
    try {
      url = new URL(resumeInput.value.trim());
    } catch {
      throw new Error('Paste a complete private host resume link for this site.');
    }

    if (url.origin !== window.location.origin) {
      throw new Error('Paste a private host resume link for this site.');
    }

    const match = url.pathname.match(/^\/control\/([A-Za-z0-9]{6})\/?$/);
    const hostToken = new URLSearchParams(url.hash.slice(1)).get('hostKey');
    if (!match || !hostToken) {
      throw new Error('Paste a complete private host resume link that includes #hostKey=…');
    }

    const game = { code: match[1].toUpperCase(), hostToken, name: 'Bollywood Song Game' };
    rememberHostGame(game);
    window.location.assign(hostResumeUrl(game));
  } catch (error) {
    showError(resumeError, error.message);
  }
});

renderRecentGames();
