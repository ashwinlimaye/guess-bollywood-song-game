import { forgetHostGame, hostResumeUrl, loadHostGames, rememberHostGame } from '/session.js';

const createForm = document.getElementById('create-game-form');
const createButton = document.getElementById('create-game-btn');
const createError = document.getElementById('create-error');
const gameNameInput = document.getElementById('game-name-input');
const continuePanel = document.getElementById('continue-game-panel');
const continueLink = document.getElementById('continue-game-link');
const continueMeta = document.getElementById('continue-game-meta');
const helpDialog = document.getElementById('help-dialog');

helpDialog?.querySelector('[data-dialog-close]')?.addEventListener('click', () => helpDialog.close());
helpDialog?.addEventListener('click', (event) => {
  if (event.target === helpDialog) helpDialog.close();
});
document.getElementById('home-help-btn')?.addEventListener('click', () => helpDialog?.showModal());

function showError(element, message) {
  element.textContent = message;
  element.style.display = 'block';
}

function hideError(element) {
  element.textContent = '';
  element.style.display = 'none';
}

async function findLiveGame() {
  const games = loadHostGames();
  for (const game of games) {
    if (!/^[A-Z2-9]{6}$/.test(game.code)) {
      forgetHostGame(game.code);
      continue;
    }
    try {
      const response = await fetch(`/api/games/${game.code}/public`, { cache: 'no-store' });
      if (response.ok) return game;
      if (response.status === 404) forgetHostGame(game.code);
    } catch {
      // Offline: leave the stored game alone and try the next one.
    }
  }
  return null;
}

void findLiveGame().then((game) => {
  if (!game) {
    continuePanel.hidden = true;
    return;
  }
  continueLink.href = hostResumeUrl(game);
  continueMeta.textContent = `${game.name || 'Bollywood Song Game'} · Room ${game.code}`;
  continuePanel.hidden = false;
});

let lastScrollY = window.scrollY;
let headerPeekTimer = 0;
window.addEventListener('scroll', () => {
  const y = window.scrollY;
  if (y <= 40) {
    window.clearTimeout(headerPeekTimer);
    headerPeekTimer = 0;
    document.body.classList.remove('header-hidden');
  } else if (y < lastScrollY - 10) {
    document.body.classList.remove('header-hidden');
    window.clearTimeout(headerPeekTimer);
    headerPeekTimer = window.setTimeout(() => {
      headerPeekTimer = 0;
      if (window.scrollY > 40) document.body.classList.add('header-hidden');
    }, 3000);
  } else if (y > lastScrollY || !headerPeekTimer) {
    document.body.classList.add('header-hidden');
  }
  document.querySelector('.host-header')?.classList.toggle('is-scrolled', y > 24);
  lastScrollY = y;
}, { passive: true });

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

    rememberHostGame({ code: data.code, name: data.name || 'Bollywood Song Game', hostToken: data.hostToken });
    window.location.assign(hostResumeUrl({ code: data.code, hostToken: data.hostToken }));
  } catch (error) {
    showError(createError, error.message || 'Could not create the game.');
    createButton.disabled = false;
    createButton.textContent = 'Create Game →';
  }
});
