import { createHash, randomUUID } from 'node:crypto'
import { createReadStream, createWriteStream } from 'node:fs'
import { lstat, mkdir, rename, rm } from 'node:fs/promises'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import JSZip from 'jszip'

// Keep all installers out of Git. Only exact, reviewed releases can enter the
// public directory. A source checkout with no optional binaries still builds.
const releases = [
  ['sfxhome', 'SFXhome-v1.2.0-20260714-Setup.exe', 232734693, '050a177348c60fe8c92143cd2d041912ab90e455d5be0139387406c509d92523'],
  ['league-cooldown', 'LeagueCooldown-v2.2.zip', 82379661, '736c4ae0aeb0f88c5a97393c85875f7be7ae6a207dd664c59be76c5732828219'],
  ['ysmpro', 'YSMpro.zip', 91693191, '22f2d3edcd18a093ac0689df2fbf8efa01ff2003d4c0daadbf7785815e4df876']
]

async function available() {
  const list = []
  for (const [id, name, bytes, sha256] of releases) {
    const path = 'installers/' + name
    const file = await lstat(path).catch(error => {
      if (error.code !== 'ENOENT') throw error
    })
    if (!file) continue
    if (!file.isFile() || file.size !== bytes) throw Error('分发文件类型或大小不符 ' + name)
    list.push({ id, name, path, bytes, sha256 })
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
  const downloads = {}
  if (items.length) await mkdir('dist/downloads', { recursive: true })
  for (const item of items) {
    const url = '/downloads/' + item.name
    const size = Number((item.bytes / 1048576).toFixed(1)) + ' MiB'
    await save(verified(item), 'dist' + url)
    downloads[item.id] = { url, size, sha256: item.sha256 }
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
