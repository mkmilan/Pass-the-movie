'use client';
import {useEffect,useState} from 'react';
import {reminder} from './reminders.mjs';

export default function Alerts({movie,request,post}){
  const path='/movies/'+movie.publicId+'/alerts?slot='+movie.mySlot;
  const [settings,set]=useState(null),[note,say]=useState(''),[busy,wait]=useState(false);
  const [ios,showIOS]=useState(false),[url,save]=useState('');
  const [time,at]=useState(null);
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
      if(!('Notification' in window&&'PushManager' in window&&'serviceWorker' in navigator)){
        say('Push is unavailable here. Try the calendar reminder.');return;
      }
      if(await Notification.requestPermission()!=='granted'){
        say('Notifications are off. You can still add a calendar reminder.');return;
      }
      await navigator.serviceWorker.register('/sw.js');
      const {pushManager}=await navigator.serviceWorker.ready;
      const encoded=settings.publicKey.replace(/-/g,'+').replace(/_/g,'/');
      const key=Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0));
      const sub=await pushManager.getSubscription()||await pushManager.subscribe({userVisibleOnly:true,applicationServerKey:key});
      await post(path,{subscription:sub.toJSON()});
      set({...settings,enabled:true});say('Alerts are on for this movie.');
    }catch{say('Could not change alerts. Try again or use the calendar.');}
    finally{wait(false);}
  }
  return <section className="glass grid gap-3 text-sm">
    <h2 className="font-bold text-lg">Stay in the loop</h2>
    <p>Get an alert if your invitation expires or the movie is ready.</p>
    {ios&&<p>On iPhone, copy your private link, then tap Share → Add to Home Screen. Open the icon, restore your link and enable alerts there.</p>}
    {settings?.enabled||(!ios&&settings?.publicKey)?
      <button className="ptm-secondary" disabled={busy} onClick={toggle}>{settings.enabled?'Turn off movie alerts':'Notify me'}</button>:
      settings&&!settings.publicKey&&<p>Push alerts aren’t connected on this server.</p>}
    {note&&<p role="status">{note}</p>}
    {url&&<><a className="ptm-secondary" download="pass-the-movie.ics" href={url}>{movie.inviteDeadline?'Remind me at the deadline':'Remind me in 24 hours'}</a>
      <small>Save the event for {time.toLocaleString()} in your calendar. It stays scheduled even if your friend finishes early.</small></>}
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
    set('Paste the private access link you saved after recording.');
  }
  return <details className="glass"><summary>Restore my movie</summary>
    <form onSubmit={open} className="grid gap-2 mt-3">
      <input type="password" autoComplete="off" name="link" required aria-label="Private link" placeholder="Paste your private link"/>
      <button className="ptm-secondary">Open my movie</button>
      {message&&<p role="alert">{message}</p>}
    </form>
  </details>;
}
