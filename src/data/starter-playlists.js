// Curated from public YouTube uploads. No local queue or guest data is included.
export const STARTER_PLAYLISTS = [
  {
    id: 'bollywood-party',
    name: 'Bollywood Party Hits',
    description: 'Four dancefloor favourites to get a party started quickly.',
    songs: [
      {
        videoId: 'k4yXQkG2s1E',
        title: 'Kala Chashma | Baar Baar Dekho',
        author: 'Zee Music Company',
      },
      {
        videoId: 'udra3Mfw2oo',
        title: 'London Thumakda | Queen',
        author: 'T-Series',
      },
      {
        videoId: 'II2EO3Nw4m0',
        title: 'Badtameez Dil | Yeh Jawaani Hai Deewani',
        author: 'T-Series',
      },
      {
        videoId: 'jCEdTq3j-0U',
        title: 'Gallan Goodiyaan | Dil Dhadakne Do',
        author: 'T-Series',
      },
    ],
  },
  {
    id: 'nineties-favourites',
    name: '90s Bollywood Favourites',
    description: 'Four nostalgic classics from the 1990s.',
    songs: [
      {
        videoId: 'iSUK1QoK9-E',
        title: 'Pehla Nasha | Jo Jeeta Wohi Sikandar',
        author: 'Saregama Music',
      },
      {
        videoId: 'cNV5hLSa9H8',
        title: 'Tujhe Dekha Toh | Dilwale Dulhania Le Jayenge',
        author: 'YRF',
      },
      {
        videoId: 'Yqj1_V90KJo',
        title: 'Chura Ke Dil Mera | Main Khiladi Tu Anari',
        author: 'Ishtar Music',
      },
      {
        videoId: 'lZ2PhyBF3GQ',
        title: 'Dil To Pagal Hai | Dil To Pagal Hai',
        author: 'YRF',
      },
    ],
  },
  {
    id: 'two-thousands-classics',
    name: '2000s Bollywood Classics',
    description: 'Four sing-along hits from the 2000s.',
    songs: [
      {
        videoId: 'g0eO74UmRBs',
        title: 'Kal Ho Naa Ho | Kal Ho Naa Ho',
        author: 'Sony Music India',
      },
      {
        videoId: 'IBvg3WeqP1U',
        title: 'Bole Chudiyan | Kabhi Khushi Kabhie Gham',
        author: 'Sony Music India',
      },
      {
        videoId: 'M03GOY5eINg',
        title: "It's the Time to Disco | Kal Ho Naa Ho",
        author: 'SonyMusicIndiaVEVO',
      },
      {
        videoId: '1BWdglekty0',
        title: 'Maahi Ve | Kal Ho Naa Ho',
        author: 'Sony Music India',
      },
    ],
  },
];

export function starterPlaylistSummaries() {
  return STARTER_PLAYLISTS.map(({ id, name, description, songs }) => ({
    id,
    name,
    description,
    songCount: songs.length,
  }));
}
