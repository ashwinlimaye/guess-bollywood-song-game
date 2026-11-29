const roomCode = window.location.pathname.split('/')[2]?.toUpperCase();
const API = `/api/games/${roomCode}`;
const els = {
  searchForm: document.getElementById('guest-search-form'),
  searchInput: document.getElementById('guest-search-input'),
  searchBtn: document.getElementById('guest-search-btn'),
  searchResults: document.getElementById('guest-search-results'),
  form: document.getElementById('guest-form'),
  nameInput: document.getElementById('guest-name'),
  urlInput: document.getElementById('guest-url'),
  startInput: document.getElementById('guest-start'),
  submitBtn: document.getElementById('guest-submit-btn'),
  errorBox: document.getElementById('guest-error'),
  successBox: document.getElementById('guest-success'),
  submissions: document.getElementById('my-submissions'),
};
const STORAGE_NAME_KEY = 'song_guesser_guest_name';
const STORAGE_LIST_KEY = `song_guesser_guest_submissions_${roomCode}`;

els.nameInput.value = localStorage.getItem(STORAGE_NAME_KEY) || '';
document.getElementById('guest-room-code').textContent = roomCode || '------';

function loadSubmissions() {
  try {
    const submissions = JSON.parse(localStorage.getItem(STORAGE_LIST_KEY) || '[]');
    return Array.isArray(submissions) ? submissions : [];
  } catch {
    return [];
  }
}

function renderSubmissions() {
  const list = loadSubmissions();
  els.submissions.replaceChildren();
  if (!list.length) {
    els.submissions.textContent = 'No songs submitted from this phone yet.';
    return;
  }
  list.slice().reverse().forEach((item) => {
    const row = document.createElement('div');
    row.className = 'queue-item';
    const info = document.createElement('div');
    info.className = 'queue-info';
    const title = document.createElement('div');
    title.className = 'queue-title';
    title.textContent = item.title || 'YouTube video';
    const sub = document.createElement('div');
    sub.className = 'queue-sub';
    sub.textContent = `Submitted as ${item.addedBy}`;
    info.append(title, sub);
    row.appendChild(info);
    els.submissions.appendChild(row);
  });
}

function showError(message) {
  els.errorBox.textContent = message;
  els.errorBox.style.display = 'block';
}

async function submitGuestMedia(url, startSeconds = 0) {
  els.errorBox.style.display = 'none';
  els.successBox.style.display = 'none';
  const guestName = els.nameInput.value.trim() || 'Guest';
  localStorage.setItem(STORAGE_NAME_KEY, els.nameInput.value.trim());

  const response = await fetch(`${API}/guest-add`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ guestName, url, startSeconds: Number(startSeconds) || 0 }),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'Could not add to the queue.');

  const addedCount = data.addedCount || 1;
  const isPlaylist = Boolean(data.playlistTitle);
  const title = isPlaylist
    ? `${data.playlistTitle} (${addedCount} ${addedCount === 1 ? 'song' : 'songs'})`
    : data.title || 'YouTube video';
  const list = loadSubmissions();
  list.push({ title, addedBy: data.addedBy });
  localStorage.setItem(STORAGE_LIST_KEY, JSON.stringify(list.slice(-100)));
  renderSubmissions();
  els.successBox.textContent = isPlaylist
    ? `Added ${addedCount} ${addedCount === 1 ? 'song' : 'songs'} from “${data.playlistTitle}” to the party queue!`
    : `Added “${data.title || 'the song'}” to the party queue!`;
  els.successBox.style.display = 'block';
  return addedCount;
}

els.searchForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const query = els.searchInput.value.trim();
  if (!query) return;
  els.searchBtn.disabled = true;
  els.searchBtn.textContent = '…';
  els.searchResults.style.display = 'flex';
  els.searchResults.textContent = 'Searching YouTube…';
  try {
    const response = await fetch(`${API}/search?q=${encodeURIComponent(query)}`);
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Search failed.');
    els.searchResults.replaceChildren();
    if (!data.results?.length) {
      els.searchResults.textContent = 'No results found.';
      return;
    }
    data.results.forEach((item) => {
      const row = document.createElement('button');
      row.type = 'button';
      row.className = 'queue-item search-item search-result';
      row.setAttribute('aria-label', `Add ${item.title} to the party queue`);

      if (typeof item.thumbnail === 'string' && /^https?:\/\//i.test(item.thumbnail)) {
        const thumb = document.createElement('img');
        thumb.className = 'queue-thumb';
        thumb.src = item.thumbnail;
        thumb.alt = '';
        row.appendChild(thumb);
      }

      const info = document.createElement('span');
      info.className = 'queue-info';
      const title = document.createElement('span');
      title.className = 'queue-title';
      title.textContent = item.title;
      const sub = document.createElement('span');
      sub.className = 'queue-sub';
      sub.textContent = [item.author, item.duration].filter(Boolean).join(' • ');
      info.append(title, sub);

      const cta = document.createElement('span');
      cta.className = 'search-result-cta';
      cta.textContent = 'Add +';

      row.append(info, cta);
      row.addEventListener('click', async () => {
        if (row.disabled) return;
        row.disabled = true;
        cta.textContent = 'Adding…';
        try {
          await submitGuestMedia(item.url, els.startInput.value);
          cta.textContent = 'Added ✓';
        } catch (error) {
          row.disabled = false;
          cta.textContent = 'Add +';
          showError(error.message);
        }
      });
      els.searchResults.appendChild(row);
    });
  } catch (error) {
    els.searchResults.textContent = error.message;
  } finally {
    els.searchBtn.disabled = false;
    els.searchBtn.textContent = 'Search';
  }
});

els.form.addEventListener('submit', async (event) => {
  event.preventDefault();
  els.submitBtn.disabled = true;
  els.submitBtn.textContent = 'Adding…';
  try {
    await submitGuestMedia(els.urlInput.value, els.startInput.value);
    els.urlInput.value = '';
    els.startInput.value = '0';
  } catch (error) {
    showError(error.message);
  } finally {
    els.submitBtn.disabled = false;
    els.submitBtn.textContent = '+ Add to Party Queue';
  }
});

async function loadRoom() {
  try {
    const response = await fetch(`${API}/public`, { cache: 'no-store' });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Game not found.');
    document.getElementById('guest-game-title').textContent = data.name || 'Guess Bollywood Song Game';
    document.title = `${data.name || 'Guess Bollywood Song Game'} — Add Songs`;
  } catch (error) {
    const box = document.getElementById('room-error');
    box.textContent = `${error.message} Ask the host for a current guest link.`;
    box.style.display = 'block';
    for (const element of [els.nameInput, els.searchForm, els.form]) {
      element.disabled = true;
    }
    for (const element of [els.searchInput, els.searchBtn, els.urlInput, els.startInput, els.submitBtn]) {
      element.disabled = true;
    }
  }
}

renderSubmissions();
loadRoom();
