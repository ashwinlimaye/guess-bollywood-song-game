const YOUTUBE_HOSTS = new Set(['youtube.com', 'm.youtube.com', 'music.youtube.com', 'youtube-nocookie.com']);
const VIDEO_ID_PATTERN = /^[a-zA-Z0-9_-]{11}$/;
const MAX_URL_LENGTH = 2048;

function textValue(value) {
  if (!value) return '';
  if (typeof value === 'string') return value;
  if (typeof value.content === 'string') return value.content;
  if (typeof value.simpleText === 'string') return value.simpleText;
  if (Array.isArray(value.runs)) {
    return value.runs.map((run) => (typeof run?.text === 'string' ? run.text : '')).join('');
  }
  return '';
}

export function extractYouTubeId(input) {
  if (!input || typeof input !== 'string' || input.length > MAX_URL_LENGTH) return null;
  const trimmed = input.trim();
  if (VIDEO_ID_PATTERN.test(trimmed)) return trimmed;

  try {
    const parsed = new URL(trimmed);
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (host === 'youtu.be') {
      const id = parsed.pathname.slice(1).split('/')[0];
      return VIDEO_ID_PATTERN.test(id) ? id : null;
    }
    if (YOUTUBE_HOSTS.has(host)) {
      const queryId = parsed.searchParams.get('v');
      if (VIDEO_ID_PATTERN.test(queryId || '')) return queryId;
      const parts = parsed.pathname.split('/').filter(Boolean);
      if (['embed', 'shorts', 'live', 'v'].includes(parts[0])) {
        const id = parts[1] || '';
        return VIDEO_ID_PATTERN.test(id) ? id : null;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export function extractYouTubePlaylistId(input) {
  if (!input || typeof input !== 'string' || input.length > MAX_URL_LENGTH) return null;
  try {
    const parsed = new URL(input.trim());
    if (!['http:', 'https:'].includes(parsed.protocol)) return null;
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    if (!YOUTUBE_HOSTS.has(host)) return null;
    const id = parsed.searchParams.get('list') || '';
    if (!/^[a-zA-Z0-9_-]{2,150}$/.test(id) || ['WL', 'LL'].includes(id)) return null;
    return id;
  } catch {
    return null;
  }
}

export async function fetchYouTubeMeta(videoId) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  try {
    const response = await fetch(
      `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!response.ok) throw new Error(`oEmbed status ${response.status}`);
    const data = await response.json();
    return {
      title: String(data.title || `YouTube Video (${videoId})`).slice(0, 300),
      author: String(data.author_name || '').slice(0, 200),
      thumbnail: String(data.thumbnail_url || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`),
    };
  } catch {
    return {
      title: `YouTube Video (${videoId})`,
      author: '',
      thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    };
  }
}

function parseObjectAt(html, start) {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let index = start; index < html.length; index += 1) {
    const character = html[index];
    if (inString) {
      if (escaped) escaped = false;
      else if (character === '\\') escaped = true;
      else if (character === '"') inString = false;
      continue;
    }
    if (character === '"') inString = true;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, index + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

export function extractInitialData(html) {
  if (typeof html !== 'string') return null;
  const markers = ['var ytInitialData = ', 'window["ytInitialData"] = ', 'window.ytInitialData = ', 'ytInitialData = '];
  for (const marker of markers) {
    let markerIndex = html.indexOf(marker);
    while (markerIndex !== -1) {
      const start = html.indexOf('{', markerIndex + marker.length);
      if (start !== -1) {
        const parsed = parseObjectAt(html, start);
        if (parsed) return parsed;
      }
      markerIndex = html.indexOf(marker, markerIndex + marker.length);
    }
  }
  return null;
}

function videoFromRenderer(video) {
  if (!video || !VIDEO_ID_PATTERN.test(video.videoId || '')) return null;
  return {
    videoId: video.videoId,
    url: `https://www.youtube.com/watch?v=${video.videoId}`,
    title: (textValue(video.title) || `YouTube Video (${video.videoId})`).slice(0, 300),
    author: (textValue(video.ownerText) || textValue(video.longBylineText) || textValue(video.shortBylineText)).slice(0, 200),
    duration: textValue(video.lengthText).slice(0, 20),
    thumbnail: `https://i.ytimg.com/vi/${video.videoId}/hqdefault.jpg`,
  };
}

function durationFromLockup(lockup) {
  const overlays = lockup.contentImage?.thumbnailViewModel?.overlays;
  if (!Array.isArray(overlays)) return '';
  for (const overlay of overlays) {
    const badges = overlay?.thumbnailBottomOverlayViewModel?.badges;
    if (!Array.isArray(badges)) continue;
    for (const badge of badges) {
      const text = textValue(badge?.thumbnailBadgeViewModel?.text);
      if (/^\d{1,2}(?::\d{2}){1,2}$/.test(text)) return text;
    }
  }
  return '';
}

function videoFromLockup(lockup) {
  if (!lockup || typeof lockup !== 'object') return null;
  const contentType = typeof lockup.contentType === 'string' ? lockup.contentType : '';
  if (contentType && contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO') return null;

  const endpointId = lockup.rendererContext?.commandContext?.onTap?.innertubeCommand?.watchEndpoint?.videoId;
  const videoId = VIDEO_ID_PATTERN.test(lockup.contentId || '')
    ? lockup.contentId
    : VIDEO_ID_PATTERN.test(endpointId || '')
      ? endpointId
      : '';
  if (!videoId) return null;

  const metadata = lockup.metadata?.lockupMetadataViewModel;
  const rows = metadata?.metadata?.contentMetadataViewModel?.metadataRows;
  const author = Array.isArray(rows) ? textValue(rows[0]?.metadataParts?.[0]?.text) : '';
  const title = textValue(metadata?.title) || `YouTube Video (${videoId})`;
  return {
    videoId,
    url: `https://www.youtube.com/watch?v=${videoId}`,
    title: title.slice(0, 300),
    author: author.slice(0, 200),
    duration: durationFromLockup(lockup).slice(0, 20),
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
  };
}

function collectVideos(node, results, seen, limit) {
  if (!node || typeof node !== 'object' || results.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideos(item, results, seen, limit);
    return;
  }

  const video = videoFromRenderer(node.videoRenderer);
  if (video && !seen.has(video.videoId)) {
    seen.add(video.videoId);
    results.push(video);
    if (results.length >= limit) return;
  }

  const lockupVideo = videoFromLockup(node.lockupViewModel);
  if (lockupVideo && !seen.has(lockupVideo.videoId)) {
    seen.add(lockupVideo.videoId);
    results.push(lockupVideo);
    if (results.length >= limit) return;
  }

  for (const value of Object.values(node)) collectVideos(value, results, seen, limit);
}

function collectPlaylistVideos(node, results, seen, limit) {
  if (!node || typeof node !== 'object' || results.length >= limit) return;
  if (Array.isArray(node)) {
    for (const item of node) collectPlaylistVideos(item, results, seen, limit);
    return;
  }

  const renderer = node.playlistVideoRenderer;
  if (renderer?.videoId && renderer.isPlayable !== false && VIDEO_ID_PATTERN.test(renderer.videoId) && !seen.has(renderer.videoId)) {
    seen.add(renderer.videoId);
    results.push({
      videoId: renderer.videoId,
      url: `https://www.youtube.com/watch?v=${renderer.videoId}`,
      title: (textValue(renderer.title) || `YouTube Video (${renderer.videoId})`).slice(0, 300),
      author: (textValue(renderer.shortBylineText) || textValue(renderer.longBylineText)).slice(0, 200),
      duration: textValue(renderer.lengthText).slice(0, 20),
      thumbnail: `https://i.ytimg.com/vi/${renderer.videoId}/hqdefault.jpg`,
    });
    if (results.length >= limit) return;
  }

  const lockupVideo = videoFromLockup(node.lockupViewModel);
  if (lockupVideo && !seen.has(lockupVideo.videoId)) {
    seen.add(lockupVideo.videoId);
    results.push(lockupVideo);
    if (results.length >= limit) return;
  }

  for (const value of Object.values(node)) collectPlaylistVideos(value, results, seen, limit);
}

function playlistTitle(data) {
  return textValue(data.metadata?.playlistMetadataRenderer?.title)
    || textValue(data.header?.playlistHeaderRenderer?.title)
    || textValue(data.header?.pageHeaderRenderer?.pageTitle)
    || textValue(data.header?.pageHeaderRenderer?.content?.pageHeaderViewModel?.title?.dynamicTextViewModel?.text)
    || 'YouTube playlist';
}

export async function fetchYouTubePlaylist(playlistId, limit = 25) {
  if (typeof playlistId !== 'string' || !/^[a-zA-Z0-9_-]{2,150}$/.test(playlistId)) {
    throw new Error('Invalid YouTube playlist URL.');
  }
  const requestedLimit = Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 25;
  const resultLimit = Math.max(1, Math.min(25, requestedLimit));
  const response = await fetch(`https://www.youtube.com/playlist?list=${encodeURIComponent(playlistId)}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(12000),
  });
  if (!response.ok) throw new Error(`YouTube playlist request failed (${response.status})`);
  const data = extractInitialData(await response.text());
  if (!data) throw new Error('Could not read this YouTube playlist. It may be private or unavailable.');
  const results = [];
  collectPlaylistVideos(data, results, new Set(), resultLimit);
  if (results.length === 0) throw new Error('No playable videos were found in this playlist.');
  return { title: playlistTitle(data).slice(0, 200), videos: results };
}

export async function searchYouTube(query, limit = 3) {
  if (typeof query !== 'string') return [];
  const trimmed = query.trim().slice(0, 120);
  if (!trimmed) return [];
  const resultLimit = Math.max(1, Math.min(25, Number.isFinite(Number(limit)) ? Math.floor(Number(limit)) : 3));
  const response = await fetch(`https://www.youtube.com/results?search_query=${encodeURIComponent(trimmed)}`, {
    headers: {
      'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
      'Accept-Language': 'en-US,en;q=0.9',
    },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error(`YouTube search failed (${response.status})`);
  const data = extractInitialData(await response.text());
  if (!data) return [];
  const results = [];
  collectVideos(data, results, new Set(), resultLimit);
  return results;
}
