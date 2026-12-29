// Only these exported tracks and their artwork are included in the source package.
export const tracks = [
  { title: '今日阳光正好', file: 'daylight' },
  { title: '风停了半拍', file: 'half-beat' }
]

// A saved playlist replaces these defaults, including when every song was removed.
export const defaultMusic = tracks.map(({file,title}) => ({
  id: file, title, published: true,
  url: '/assets/music/' + file + '.mp3',
  cover: '/assets/music/' + file + '.jpg'
}))
