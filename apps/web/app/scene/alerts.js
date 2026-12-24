'use client';
import {useEffect,useState} from 'react';
import {reminder} from './reminders.mjs';

export default function Alerts({movie,request,post}){
  const path='/movies/'+movie.publicId+'/alerts?slot='+movie.mySlot;
  const [settings,set]=useState(null),[note,say]=useState(''),[busy,wait]=useState(false);
  const [ios,showIOS]=useState(false),[url,save]=useState('');
  const [time,at]=useState(null),[fallback,useCalendar]=useState(false);
  useEffect(()=>{
    let active=true;
    const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1);
    showIOS(apple&&!navigator.standalone&&!matchMedia('(display-mode: standalone)').matches);
    request(path).then(data=>{if(active)set(data);}).catch(()=>{if(active)set({});});
    return ()=>{active=false;};
  },[path,request]);
  useEffect(()=>{
    const data=reminder(movie,location.origin);
    if(!data){save('');return;}
    const href=URL.createObjectURL(new Blob([data.content],{type:'text/calendar;charset=utf-8'}));
    save(href);at(new Date(data.when));
    return ()=>URL.revokeObjectURL(href);
  },[movie.publicId,movie.mySlot,movie.inviteDeadline,movie.expiresAt]);
  async function toggle(){
    wait(true);say('');
    try{
      if(settings.enabled){
        await post(path,{enabled:false});
        set({...settings,enabled:false});say('Alerts stopped for this movie.');
        return;
      }
      if(await Notification.requestPermission()!=='granted'){
        useCalendar(true);say('Notifications are off. You can use your calendar instead.');return;
      }
      await navigator.serviceWorker.register('/sw.js');
      const {pushManager}=await navigator.serviceWorker.ready;
      const encoded=settings.publicKey.replace(/-/g,'+').replace(/_/g,'/');
      const key=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
      const sub=await pushManager.getSubscription()||await pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await post(path,{subscription:sub.toJSON()});
      set({...settings,enabled:true});say('Alerts are on for this movie.');
    }catch{
      if(settings.enabled)say('Could not turn off alerts. Try again.');
      else{useCalendar(true);say('Couldn’t enable alerts. You can use your calendar instead.');}
    }
    finally{wait(false);}
  }
  if(!settings)return null;
  const push=settings.enabled||(!ios&&!fallback&&settings.publicKey&&
    'Notification' in window&&Notification.permission!=='denied'&&'PushManager' in window&&'serviceWorker' in navigator);
  if(!push&&!url)return null;
  return <section className="grid gap-2 text-center text-sm">
    {push?<button className="ptm-secondary" disabled={busy} onClick={toggle}>
      {settings.enabled?'Turn off notifications':'Notify me'}
    </button>:<a className="ptm-secondary" download="pass-the-movie.ics" href={url}
      onClick={()=>say('Open the downloaded event and save it in your calendar.')}>Notify me</a>}
    {note?<p role="status">{note}</p>:<small>{push?'Get an alert when the movie is ready or an invitation expires.':
      'Downloads a calendar reminder for '+time.toLocaleString()+'.'}</small>}
  </section>;
}

export function Restore(){
  const [message,set]=useState('');
  function open(event){
    event.preventDefault();
    try{
      const u=new URL(event.currentTarget.elements.link.value.trim());
      if(u.origin===location.origin&&/^\/access\/[a-f0-9-]{36}$/.test(u.pathname)&&/^#[A-Za-z0-9_-]{43}$/.test(u.hash)){
        location.replace(u.pathname+u.hash);return;
      }
    }catch{}
    set('Paste your private recovery link.');
  }
  return <details className="glass"><summary>Use a recovery link</summary>
    <form onSubmit={open} className="grid gap-2 mt-3">
      <input type="password" autoComplete="off" name="link" required aria-label="Private link" placeholder="Paste your private link"/>
      <button className="ptm-secondary">Open my movie</button>
      {message&&<p role="alert">{message}</p>}
    </form>
  </details>;
}
