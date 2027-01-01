import {sfxAssets} from './sfxhome.mjs'
// A source archive for Git-connected Netlify builds, never a dump of the worktree.
import {readdir,readFile,mkdir,writeFile} from 'node:fs/promises'
import JSZip from 'jszip'
import {join} from 'node:path'
import {tracks} from '../site/tracks.js'
const media = new Set([...sfxAssets.map(name=>'site/sfxhome/'+name),
  'site/assets/ipcontrol.jpg','site/assets/ipcontrol.mp4','site/assets/ip-desk.jpg','site/assets/ip-dusk.jpg',
  ...['title.png','air.m4a','pv-15.mp4','pv-20.mp4'].map(name=>'site/fengsha/assets/'+name),
  ...tracks.flatMap(({file})=>['mp3','jpg'].map(ext=>'site/assets/music/'+file+'.'+ext))])
const zip=new JSZip()
async function include(path){
  const files=await readdir(path,{withFileTypes:true})
  for(const item of files){
    const name=join(path,item.name)
    if(item.name.startsWith('.')||item.isSymbolicLink()) continue
    if(item.isDirectory()) await include(name)
    else if(media.has(name)||/\.(?:toml|md|html|m?js|css|txt|svg|woff2|webp)$/i.test(name)){
      zip.file(name,await readFile(name))
    }
  }
}
for(const dir of ['site','netlify/functions','backend','scripts','agents','.codex/agents','docs']) await include(dir)
for(const file of ['.gitignore','package.json','package-lock.json','README.md','netlify.toml','index.html']){
  zip.file(file,await readFile(file))
}
const dest='release/Huaben1.6-Crous.zip'
await mkdir('release',{recursive:true})
const archive=await zip.generateAsync({type:'nodebuffer',compression:'DEFLATE',platform:'UNIX'})
await JSZip.loadAsync(archive,{checkCRC32:true})
await writeFile(dest,archive)
console.log(dest,archive.byteLength,'bytes')
