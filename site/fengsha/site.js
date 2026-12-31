(() => {
  "use strict";
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const on = (el,type,fn) => el.addEventListener(type,fn);
  const mast = $('#mast'), menu = $('#menu');
  const navLinks = $$('#nav a'), chapters = navLinks.map(el => $(el.hash));
  const vertical = matchMedia('(max-aspect-ratio: 9/10)');
  const cinema = $('#cinema'), box = $('#lightbox'), player = $('video');
  const audio = $('#outdoor'), toggleSound = $('#ambience');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  const plates = [
    ['01','陆师傅的委托','地图上的红点，离树还有一段距离。','影像馆里，陆师傅指着旧地图上的红点，许照和童晓林在一旁看着。'],
    ['02','桐韵流过长街','制琴师把耳朵贴近琴面，轻轻拨了一根弦。','许照背着双反走出影像馆，桐花下的制琴师在调弦。'],
    ['04','快门','一片桐花擦过镜头。许照抬起头。','许照在老泡桐下抬头看去，双手捧着一台双反相机。'],
    ['06','海鸥时痕','两枚镜片，各自留住了一点春天。','海鸥双反的两枚镜片里，上面映着桐花，下面映着一株新芽。']
  ];
  const shotTitles = [plates[2][1],plates[1][1],plates[3][1]];
  const wrap = (i,count) => (i+count)%count;
  let heroIndex=0, artIndex=0, wantsSound=false, noticeTimeout;
  function pressed(list,i) {list.forEach((item,k)=>item.setAttribute('aria-pressed',String(k===i)))}
  function notice(message) {
    const feedback=$('.notice');
    feedback.textContent=message;
    clearTimeout(noticeTimeout);
    noticeTimeout=setTimeout(()=>{ feedback.textContent='' },3200);
  }
  function menuState(open) {
    mast.classList.toggle('open',open);
    menu.setAttribute('aria-expanded',String(open));
    menu.setAttribute('aria-label',open?'关闭导航':'打开导航');
  }
  on(menu,'click',()=>menuState(!mast.classList.contains('open')));
  on(document,'click',e=>{ if(!menu.contains(e.target)) menuState(false) });
  on(document,'focusin',e=>{if(!mast.contains(e.target)) menuState(false)});
  on(document,'keydown',e=>{
    if(e.key==='Escape'&&mast.classList.contains('open')) {menuState(false);menu.focus()}
    if(e.metaKey||e.ctrlKey||e.altKey||cinema.open) return;
    const shift=e.key==='ArrowLeft'?-1:e.key==='ArrowRight'?1:0;
    if(!shift) return;
    if(box.open){e.preventDefault(); showArt(artIndex+shift)}
    else if(scrollY<innerHeight*.48&&!mast.classList.contains('open')) {e.preventDefault();showShot(heroIndex+shift)}
  });
  function refreshNav(){
    const atEnd = innerHeight+scrollY>=document.documentElement.scrollHeight-4;
    const active = atEnd ? chapters.length-1 : chapters.reduce((n,item,i)=>
      item.getBoundingClientRect().top<innerHeight*.39 ? i:n,0);
    navLinks.forEach((link,i)=>{
      if(active===i) link.setAttribute('aria-current','location'); else link.removeAttribute('aria-current');
    });
    mast.classList.toggle('solid',scrollY>30);
  }
  let ticking=false;
  on(window,'scroll',()=>{
    if(ticking) return;
    ticking=true;
    requestAnimationFrame(()=>{refreshNav();ticking=false});
  });
  function fit() {
    refreshNav();
    const time=$('.auto-time'),sec=vertical.matches?'15':'20';
    time.textContent='00:'+sec;time.dateTime='PT'+sec+'S';
    if(innerWidth>700) menuState(false);
  }
  on(window,'resize',fit);
  fit();
  function showShot(n){
    heroIndex=wrap(n,3);
    $$('.shot').forEach((el,i)=>el.classList.toggle('current',i===heroIndex));
    $('#shot-label').textContent=shotTitles[heroIndex];
    $('#film').textContent='0'+(heroIndex+1);
    pressed($$('[data-shot]'),heroIndex);
  }
  $$('[data-shot]').forEach((b,i)=>on(b,'click',()=>showShot(i)));
  on($('.chooser .prev'),'click',()=>showShot(heroIndex-1));
  on($('.chooser .next'),'click',()=>showShot(heroIndex+1));
  function swipe(el,fn){
    let start;
    el.addEventListener('touchstart', e=>{start=e.touches.length===1 ? e.touches[0] : null},{passive:true});
    el.addEventListener('touchend',e=>{
      if(!start||e.touches.length) return;
      const end=e.changedTouches[0],x=end.clientX-start.clientX,y=end.clientY-start.clientY;
      if(Math.abs(x)>45&&Math.abs(x)>1.6*Math.abs(y)) fn(x<0?1:-1);
      start=null;
    },{passive:true});
  }
  swipe($('.hero'),d=>showShot(heroIndex+d));
  swipe(box,d=>showArt(artIndex+d));
  if(!reduce.matches) {
    const wind=$('.breeze');
    for(let i=0;i<26;i++){
      const dot=document.createElement('i');
      dot.style.cssText='--x:'+((i*39)%95)+'%;--y:'+(18+(i*51)%68)+'%;--time:'+(4+(i%7))+'s;--delay:-'+(i*.84)+'s;--particle:'+(1.55+i%3*.62)+'px';
      wind.append(dot);
    }
  }
  function setAudioUI() {
    toggleSound.setAttribute('aria-pressed',String(wantsSound));
    toggleSound.title=wantsSound?'关闭环境声':'开启环境声';
    toggleSound.setAttribute('aria-label',toggleSound.title);
    $('.onoff').textContent=wantsSound?'开':'关';
  }
  function ambient(){
    if(!wantsSound||cinema.open||document.hidden){audio.pause();return}
    audio.volume=.55;
    audio.play().catch(err=>{
      if(err.name==='AbortError')return;
      wantsSound=false;
      setAudioUI();
      notice('环境声暂时无法播放');
    });
  }
  on(toggleSound,'click',()=>{wantsSound=!wantsSound;setAudioUI();ambient()});
  on(document,'visibilitychange',ambient);
  function open(d){
    menuState(false);
    document.documentElement.classList.add('modal-up');
    d.showModal();
    d.querySelector('.close').focus({preventScroll:true});
  }
  [box,cinema].forEach(d=>{
    on(d.querySelector('.close'),'click',()=>d.close());
    on(d,'click',e=>{ if(e.target===d||e.target.classList.contains('film-box')) d.close() });
    on(d,'close',()=>{
      document.documentElement.classList.remove('modal-up');
      if(d===cinema) {
        player.pause();player.removeAttribute('src');player.load();ambient();
      }
    });
  });
  function showArt(index){
    artIndex=wrap(index,plates.length);
    const [num,title,text,alt]=plates[artIndex];
    $('.preview').src='assets/art-'+num+'.webp';
    $('.preview').alt=alt;
    $('.art-note h3').textContent=title;
    $('.art-note p').textContent=text;
    $('.art-count').textContent='0'+(artIndex+1)+' / 04';
    pressed($$('.bullets button'),artIndex);
  }
  plates.forEach((p,i)=>{
    const b=document.createElement('button');
    b.type='button';b.setAttribute('aria-label','查看'+p[1]);
    on(b,'click',()=>showArt(i));
    $('.bullets').append(b);
  });
  $$('[data-art]').forEach(el=>on(el,'click',()=>{showArt(Number(el.dataset.art)); open(box)}));
  on($('.light-body .prev'),'click',()=>showArt(artIndex-1));
  on($('.light-body .next'),'click',()=>showArt(artIndex+1));
  function cut(s) {
    const seconds=s==='auto'?(vertical.matches?'15':'20'):s;
    const source='assets/pv-'+seconds+'.mp4';
    if(player.getAttribute('src')!==source){
      player.classList.toggle('portrait',seconds==='15');
      player.poster=seconds==='15'?'assets/art-04.webp':'assets/poster.webp';
      player.src=source;
      $('.open-film').href=source;
      pressed($$('[data-cut]'),seconds==='15'?1:0);
      $('#movie-label').textContent='第一集 · 风痕　/　'+seconds+' 秒预告';
    } else player.currentTime=0;
    player.play().catch(()=>{});
  }
  $$('[data-pv]').forEach(btn=>on(btn,'click',()=>{audio.pause(); open(cinema);cut(btn.dataset.pv)}));
  $$('[data-cut]').forEach(btn=>on(btn,'click',()=>cut(btn.dataset.cut)));
})();
