import type { AppCtl } from './panel';

// 把常用操作放到圆屏旁边。调试视图仍可展开，字幕只显示在设备画面之外。
export function setupPreview({avatar, store}:AppCtl) {
  const $ = (s:string)=>document.querySelector<HTMLElement>(s)!;
  const panel=$('#panel'), screen=$('#app>.col'), current=screen.querySelector('.cap')!;
  const picker=$('#btn-idle').closest('section')!, status=$('#sel-mode').closest('section')!;
  const voice=$('#voice'), events=$('#ev-log').closest('section')!, lips=$('#lip-vis').closest('section')!;
  const subtitle=document.createElement('div');
  subtitle.id='subtitle';
  subtitle.setAttribute('aria-live','polite');
  screen.append(subtitle);
  const heading=document.createElement('header');
  heading.innerHTML='<h1>Moe-X 表情预览</h1><span>PAOPAO　/　360 × 360</span>';
  document.body.prepend(heading);
  const inspect=document.createElement('details');
  inspect.innerHTML='<summary>检查视图与调试设置</summary>';
  const extras=Array.from(panel.children).filter(el=>![voice,picker,status,events,lips].includes(el as HTMLElement));
  inspect.append($('#inspector').parentNode!,status,...extras);
  panel.replaceChildren(voice,picker,events,lips,inspect);
  if (!store.readyCount('formal')) {
    const option=status.querySelector<HTMLOptionElement>('[value=formal]')!;
    option.disabled=true;
    option.textContent='正式分层素材（未附带）';
  }

  const em=avatar.emotions;
  const hold=picker.querySelector<HTMLInputElement>('input[type=checkbox]')!;
  const toggle=document.createElement('button');
  toggle.id='autoplay';
  picker.querySelector('h2')!.append(toggle);
  let auto=true, next=0, gap=0;
  function setAuto(enabled:boolean) {
    auto=enabled;
    gap=0;
    toggle.textContent=auto?'停止轮播':'自动轮播';
    toggle.setAttribute('aria-pressed',String(auto));
  }
  setAuto(true);
  toggle.onclick=()=>{
    if(!auto){
      avatar.lip.stop();
      if(hold.checked) hold.click();
    }
    setAuto(!auto);
  };
  panel.addEventListener('click',event=>{
    const target=event.target as HTMLElement;
    if(target.matches('[data-emo], [data-ev], #btn-idle, #btn-babble, #btn-blink, #voice-scene') || (target===hold&&hold.checked)){
      setAuto(false);
      if(target.dataset.emo){
        next=(em.list.findIndex(x=>x.id===target.dataset.emo)+1)%em.list.length;
        em.stop(avatar.simNow);
      }
    }
  },true);
  $('#audio-file').addEventListener('change',()=>setAuto(false));
  return function update(){
    const now=avatar.simNow;
    if(auto && avatar.speaking) setAuto(false);
    if(auto){
      if(em.current){
        gap=0;
        if(em.phase==='loop'&&now-em.phaseStart>(avatar.charging?2600:2150))em.stop(now);
      }else{
        if(!gap)gap=now+350;
        if(now>=gap){
          avatar.playEmotion(em.list[next].id); next=(next+1)%em.list.length; gap=0;
        }
      }
    }
    const title=avatar.speaking?'正在说话':em.current?.name ?? '待机';
    if(current.textContent!==title)current.textContent=title;
    const text=avatar.caption;
    if(subtitle.textContent!==text)subtitle.textContent=text;
  };
}
