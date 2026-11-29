const STORAGE_GAMES_KEY = 'bollywood_song_guesser_host_games';
const MAX_REMEMBERED_GAMES = 12;

export function loadHostGames() {
  try {
    const games = JSON.parse(localStorage.getItem(STORAGE_GAMES_KEY) || '[]');
    if (!Array.isArray(games)) return [];
    return games.filter(
      (game) => game && typeof game.code === 'string' && typeof game.hostToken === 'string'
    );
  } catch {
    return [];
  }
}

export function rememberHostGame(game) {
  if (!game || !game.code || !game.hostToken) return;
  try {
    const games = loadHostGames().filter((item) => item.code !== game.code);
    games.unshift({
      code: game.code,
      name: game.name || 'Bollywood Song Game',
      hostToken: game.hostToken,
      lastUsed: Date.now(),
    });
    localStorage.setItem(STORAGE_GAMES_KEY, JSON.stringify(games.slice(0, MAX_REMEMBERED_GAMES)));
  } catch {
    // Recent games are a convenience; private browsing may reject storage.
  }
}

export function forgetHostGame(code) {
  try {
    const games = loadHostGames().filter((item) => item.code !== code);
    localStorage.setItem(STORAGE_GAMES_KEY, JSON.stringify(games));
  } catch {
    // Ignore storage failures.
  }
}

export function hostResumeUrl(game) {
  return `${window.location.origin}/control/${game.code}#hostKey=${encodeURIComponent(game.hostToken)}`;
}
