import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, rename, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'
import { ipControlVersion } from '../site/projects.js'

// Keep all installers out of Git. Only exact, reviewed releases can enter the
// public directory. A source checkout with no optional binaries still builds.
const windows = {
  id: 'sfxhome', name: 'SFXhome-v1.2.0-20260714-Setup.exe', version: 'v1.2.0',
  bytes: 232734693, sha256: '050a177348c60fe8c92143cd2d041912ab90e455d5be0139387406c509d92523'
}
const releases = [windows, {
  id: 'league-cooldown', name: 'LeagueCooldown-v2.2.zip',
  bytes: 82379661, sha256: '736c4ae0aeb0f88c5a97393c85875f7be7ae6a207dd664c59be76c5732828219'
}, {
  id: 'ysmpro', name: 'YSMpro.zip', version: 'v2.1',
  bytes: 91693191, sha256: '22f2d3edcd18a093ac0689df2fbf8efa01ff2003d4c0daadbf7785815e4df876'
}]

// Pin the release and checksum together. A Git checkout has no local installers.
const github = 'https://github.com/CrimeCarnival/'
function release(url, { version, bytes, sha256 }) {
  return { url, version, size: Number((bytes / 1048576).toFixed(1)) + ' MiB', sha256 }
}
function ipControlPackage(platform, bytes, sha256) {
  const version = 'v' + ipControlVersion
  const url = github + 'IPControl/releases/download/' + version + '/IPControl-' + ipControlVersion + '-' + platform + '.zip'
  return release(url, { version, bytes, sha256 })
}
const published = {
  ipcontrol: {
    windows: ipControlPackage('win-x64', 70271841, 'bfe5f8db3084728b02412f5a91087b3914b53471eb9571bef9c951c73409178e'),
    apple: ipControlPackage('macos-arm64', 29357884, 'a6926753214a7e24ea74ef108675f28c42a81eb419569c0812e22476c4e060ee'),
    intel: ipControlPackage('macos-x64', 31137152, '05c10b3d1062154ffe28589ab28ab407f8903577fd744f2986980d6834298f68')
  },
  sfxhome: release(github + 'SFXhome/releases/download/win-' + windows.version + '/' + windows.name, windows),
  ysmpro: release(github + 'YSMpro/releases/download/v2.3/YSMpro_v2.3.zip', {
    version: 'v2.3', bytes: 94497429, sha256: 'ffaa1336e1b86effc4d94e1800a126375b2cd674729b09cd5b30644ecf488e84'
  })
}

async function available() {
  const list = []
  for (const item of releases) {
    const path = 'installers/' + item.name
    const file = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!file) continue
    if (!file.isFile() || file.size !== item.bytes) throw Error('分发文件类型或大小不符 ' + item.name)
    list.push({ ...item, path })
  }
  return list
}

async function* verified({ path, sha256 }) {
  const digest = createHash('sha256')
  for await (const part of createReadStream(path)) {
    digest.update(part)
    yield part
  }
  if (digest.digest('hex') !== sha256) throw Error('SHA-256 校验失败 ' + path)
}

// Rename only after the entire stream and all its checks have completed.
async function save(stream, target) {
  const temp = target + '.' + randomUUID() + '.partial'
  try {
    await pipeline(stream, createWriteStream(temp, { flags: 'wx' }))
    await rename(temp, target)
  } finally {
    await rm(temp, { force: true })
  }
}

export async function prepareInstallers() {
  const items = await available()
  const downloads = { ...published }
  if (items.length) await mkdir('dist/downloads', { recursive: true })
  for (const item of items) {
    const url = '/downloads/' + item.name
    await save(verified(item), 'dist' + url)
    downloads[item.id] = release(url, item)
  }
  return downloads
}

// Run separately with "node scripts/installers.mjs". The source archive and
// this supplementary download archive can be unpacked into the same directory.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const items = await available()
  if (items.length !== releases.length) throw Error('生成完整分发包前，请备齐三个已核验的安装文件')
  const zip = new JSZip()
  for (const item of items) {
    const stream = Readable.from(verified(item), { objectMode: false })
    zip.file(item.path, stream, { binary: true })
  }
  zip.file('installers/SHA256SUMS.txt', items.map(item => item.sha256 + '  ' + item.path + '\n').join(''))
  const path = 'release/独立分发包.zip'
  await mkdir('release', { recursive: true })
  await save(zip.generateNodeStream({ streamFiles: true, compression: 'STORE' }), path)
  console.log('校验并打包完成', path, (await lstat(path)).size, 'bytes')
}
