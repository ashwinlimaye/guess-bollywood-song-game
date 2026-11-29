import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractInitialData,
  extractYouTubeId,
  extractYouTubePlaylistId,
  fetchYouTubePlaylist,
  searchYouTube,
} from '../src/lib/youtube.js';

function htmlWithInitialData(data, marker = 'var ytInitialData = ') {
  return `<!doctype html><html><body><script>${marker}${JSON.stringify(data)};</script></body></html>`;
}

function withFetch(t, handler) {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = handler;
  t.after(() => {
    globalThis.fetch = originalFetch;
  });
}

test('extractYouTubeId accepts common public YouTube URL forms', () => {
  const id = 'dQw4w9WgXcQ';
  assert.equal(extractYouTubeId(id), id);
  assert.equal(extractYouTubeId(`https://www.youtube.com/watch?v=${id}`), id);
  assert.equal(extractYouTubeId(`https://youtube.com/watch?v=${id}&list=PL1234567890`), id);
  assert.equal(extractYouTubeId(`https://youtu.be/${id}?t=12`), id);
  assert.equal(extractYouTubeId(`https://m.youtube.com/watch?v=${id}`), id);
  assert.equal(extractYouTubeId(`https://music.youtube.com/watch?v=${id}`), id);
  assert.equal(extractYouTubeId(`https://www.youtube-nocookie.com/embed/${id}`), id);
  assert.equal(extractYouTubeId(`https://www.youtube.com/shorts/${id}`), id);
  assert.equal(extractYouTubeId(`https://www.youtube.com/live/${id}`), id);
});

test('extractYouTubeId rejects lookalike hosts, bad protocols, and oversized input', () => {
  assert.equal(extractYouTubeId(''), null);
  assert.equal(extractYouTubeId(null), null);
  assert.equal(extractYouTubeId(42), null);
  assert.equal(extractYouTubeId('short'), null);
  assert.equal(extractYouTubeId('https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubeId('javascript:alert(1)'), null);
  assert.equal(extractYouTubeId(`https://www.youtube.com/watch?v=${'x'.repeat(3000)}`), null);
  assert.equal(extractYouTubeId('https://example.com/watch?v=dQw4w9WgXcQ'), null);
});

test('extractYouTubePlaylistId reads playlist links and rejects invalid lists', () => {
  assert.equal(extractYouTubePlaylistId('https://www.youtube.com/playlist?list=PL1234567890'), 'PL1234567890');
  assert.equal(
    extractYouTubePlaylistId('https://music.youtube.com/playlist?list=OLAK5uy_abcdef'),
    'OLAK5uy_abcdef'
  );
  assert.equal(
    extractYouTubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PL1234567890'),
    'PL1234567890'
  );
  assert.equal(extractYouTubePlaylistId('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), null);
  assert.equal(extractYouTubePlaylistId('https://www.youtube.com/playlist?list=WL'), null);
  assert.equal(extractYouTubePlaylistId('https://www.youtube.com/playlist?list=LL'), null);
  assert.equal(extractYouTubePlaylistId('https://youtube.com.evil.example/playlist?list=PL123'), null);
  assert.equal(extractYouTubePlaylistId('not a url'), null);
});

test('extractInitialData handles the common page assignment forms', () => {
  const expected = { contents: [{ value: 1 }] };
  assert.deepEqual(extractInitialData(htmlWithInitialData(expected)), expected);
  assert.deepEqual(
    extractInitialData(htmlWithInitialData(expected, 'window["ytInitialData"] = ')),
    expected
  );
  assert.equal(extractInitialData('<html>no data</html>'), null);
  assert.equal(extractInitialData('var ytInitialData = {broken: true;'), null);
});

test('searchYouTube parses video renderer results with no API key', async (t) => {
  let requestedUrl = '';
  withFetch(t, async (url) => {
    requestedUrl = String(url);
    return new Response(htmlWithInitialData({
      contents: [{
        videoRenderer: {
          videoId: 'aaaaaaaaaaa',
          title: { runs: [{ text: 'First result' }] },
          ownerText: { runs: [{ text: 'First channel' }] },
          lengthText: { simpleText: '3:01' },
        },
      }, {
        videoRenderer: {
          videoId: 'aaaaaaaaaaa',
          title: { runs: [{ text: 'Duplicate result' }] },
          ownerText: { runs: [{ text: 'Ignored' }] },
        },
      }, {
        videoRenderer: {
          videoId: 'bbbbbbbbbbb',
          title: { simpleText: 'Second result' },
          longBylineText: { runs: [{ text: 'Second channel' }] },
        },
      }], limit: 99
    }), { status: 200 });
  });

  const results = await searchYouTube('Kala Chashma', 2);
  assert.match(requestedUrl, /^https:\/\/www\.youtube\.com\/results\?search_query=Kala%20Chashma$/);
  assert.equal(results.length, 2);
  assert.deepEqual(results.map((item) => item.videoId), ['aaaaaaaaaaa', 'bbbbbbbbbbb']);
  assert.equal(results[0].title, 'First result');
  assert.equal(results[0].author, 'First channel');
  assert.equal(results[0].duration, '3:01');
  assert.equal(results[1].title, 'Second result');
  assert.equal(results[1].author, 'Second channel');
});

test('searchYouTube parses newer lockupViewModel results and skips playlist lockups', async (t) => {
  withFetch(t, async () => new Response(htmlWithInitialData({
    contents: [{
      lockupViewModel: {
        contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
        contentId: 'PL1234567890',
        metadata: { lockupMetadataViewModel: { title: { content: 'A playlist, not a video' } } },
      },
    }, {
      lockupViewModel: {
        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentId: 'ccccccccccc',
        metadata: {
          lockupMetadataViewModel: {
            title: { content: 'Lockup result' },
            metadata: {
              contentMetadataViewModel: {
                metadataRows: [{ metadataParts: [{ text: { content: 'Lockup channel' } }] }],
              },
            },
          },
        },
        contentImage: {
          thumbnailViewModel: {
            overlays: [{
              thumbnailBottomOverlayViewModel: {
                badges: [{ thumbnailBadgeViewModel: { text: '4:02' } }],
              },
            }],
          },
        },
      },
    }],
  }), { status: 200 }));

  const results = await searchYouTube('test', 5);
  assert.equal(results.length, 1);
  assert.equal(results[0].videoId, 'ccccccccccc');
  assert.equal(results[0].title, 'Lockup result');
  assert.equal(results[0].author, 'Lockup channel');
  assert.equal(results[0].duration, '4:02');
  assert.equal(results[0].url, 'https://www.youtube.com/watch?v=ccccccccccc');
});

test('fetchYouTubePlaylist parses the first 25 playable items and skips unplayable videos', async (t) => {
  let requestedUrl = '';
  const items = [{
    playlistVideoRenderer: {
      videoId: 'zzzzzzzzzzz',
      isPlayable: false,
      title: { simpleText: 'Deleted video' },
    },
  }];
  for (let index = 0; index < 30; index += 1) {
    items.push({
      playlistVideoRenderer: {
        videoId: `video${String(index).padStart(6, '0')}`,
        isPlayable: true,
        title: { runs: [{ text: `Song ${index}` }] },
        shortBylineText: { runs: [{ text: `Artist ${index}` }] },
        lengthText: { simpleText: '5:00' },
      },
    });
  }

  withFetch(t, async (url) => {
    requestedUrl = String(url);
    return new Response(htmlWithInitialData({
      metadata: { playlistMetadataRenderer: { title: 'Test playlist' } },
      contents: items,
    }), { status: 200 });
  });

  const playlist = await fetchYouTubePlaylist('PLtest123', 100);
  assert.match(requestedUrl, /^https:\/\/www\.youtube\.com\/playlist\?list=PLtest123$/);
  assert.equal(playlist.title, 'Test playlist');
  assert.equal(playlist.videos.length, 25);
  assert.equal(playlist.videos[0].videoId, 'video000000');
  assert.equal(playlist.videos[24].videoId, 'video000024');
  assert.ok(playlist.videos.every((video) => video.videoId !== 'zzzzzzzzzzz'));
});

test('fetchYouTubePlaylist parses newer lockupViewModel playlist pages', async (t) => {
  withFetch(t, async () => new Response(htmlWithInitialData({
    metadata: { playlistMetadataRenderer: { title: 'New style playlist' } },
    contents: [{
      lockupViewModel: {
        contentType: 'LOCKUP_CONTENT_TYPE_VIDEO',
        contentId: 'ddddddddddd',
        metadata: {
          lockupMetadataViewModel: {
            title: { content: 'New style song' },
            metadata: {
              contentMetadataViewModel: {
                metadataRows: [{ metadataParts: [{ text: { content: 'New style artist' } }] }],
              },
            },
          },
        },
      },
    }, {
      lockupViewModel: {
        contentType: 'LOCKUP_CONTENT_TYPE_PLAYLIST',
        contentId: 'PLshouldnotappear',
        metadata: { lockupMetadataViewModel: { title: { content: 'Nested playlist' } } },
      },
    }],
  }), { status: 200 }));

  const playlist = await fetchYouTubePlaylist('PLtest123', 25);
  assert.equal(playlist.title, 'New style playlist');
  assert.equal(playlist.videos.length, 1);
  assert.equal(playlist.videos[0].videoId, 'ddddddddddd');
  assert.equal(playlist.videos[0].title, 'New style song');
  assert.equal(playlist.videos[0].author, 'New style artist');
});

test('YouTube helpers return friendly failures for bad pages and responses', async (t) => {
  withFetch(t, async () => new Response('not html', { status: 500 }));
  await assert.rejects(() => fetchYouTubePlaylist('PLtest123', 25), /request failed \(500\)/);
  await assert.rejects(() => searchYouTube('query', 3), /search failed \(500\)/);

  withFetch(t, async () => new Response('<html>no initial data</html>', { status: 200 }));
  assert.deepEqual(await searchYouTube('query', 3), []);
  await assert.rejects(() => fetchYouTubePlaylist('PLtest123', 25), /private or unavailable/);

  withFetch(t, async () => new Response(htmlWithInitialData({ contents: [] }), { status: 200 }));
  await assert.rejects(() => fetchYouTubePlaylist('PLtest123', 25), /No playable videos/);
});

test('searchYouTube handles missing or empty input without fetching', async () => {
  assert.deepEqual(await searchYouTube(null), []);
  assert.deepEqual(await searchYouTube('   '), []);
});
