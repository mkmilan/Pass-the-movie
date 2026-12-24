'use client';
import {useEffect,useState} from 'react';
import {Brand} from '../brand';
import {Restore} from '../scene/alerts';
import {browserApiBase} from '../scene/api';

function nextStep(movie){
  if(movie.status==='ready')return 'Watch movie';
  if(movie.status==='assembling')return 'Finishing movie…';
  if(movie.status==='failed')return 'Check movie';
  if(movie.needsInvite)return 'Invite a friend';
  if(movie.myScene==='accepted')return 'Waiting for a friend';
  if(['queued','uploading'].includes(movie.myScene))return 'Processing…';
  return 'Your turn';
}

export default function MyMovies(){
  const [movies,setMovies]=useState(null),[error,setError]=useState(false);
  useEffect(()=>{
    let controller,timer,closed=false;
    async function refresh(){
      clearTimeout(timer);
      controller?.abort();
      if(document.hidden||closed)return;
      controller=new AbortController();
      const {signal}=controller;
      try{
        const res=await fetch(browserApiBase()+'/movies',{credentials:'include',cache:'no-store',signal});
        if(!res.ok)throw Error();
        const data=await res.json();
        if(!signal.aborted){setMovies(data.movies);setError(false);}
      }catch{if(!signal.aborted)setError(true);}
      finally{if(!signal.aborted&&!closed)timer=setTimeout(refresh,15000);}
    }
    refresh();
    document.addEventListener('visibilitychange',refresh);
    window.addEventListener('pageshow',refresh);
    return ()=>{closed=true;controller?.abort();clearTimeout(timer);document.removeEventListener('visibilitychange',refresh);window.removeEventListener('pageshow',refresh);};
  },[]);
  return <main className="stage">
    <Brand/>
    <h1>My movies</h1>
    {error?<p role="alert">Couldn’t refresh your movies. Reconnecting…</p>:
      !movies?<p role="status">Checking this browser…</p>:
      !movies.length?<p className="glass text-center">No movies here yet. Movies you start or join in this browser will appear here.</p>:
      movies.map(m=><a key={m.publicId} className="glass grid gap-2" href={'/scene?movie='+encodeURIComponent(m.publicId)+'&slot='+m.mySlot}>
        <small>{new Date(m.createdAt).toLocaleString(undefined,{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})} · Your scene {m.mySlot}</small>
        <div className="flex items-center justify-between gap-2"><strong>{nextStep(m)}</strong><span aria-hidden="true">→</span></div>
        <div className="progress text-sm"><ol className="segments" aria-hidden="true">
          {[1,2,3,4,5].map(i=><li key={i} className={i<=m.progress?'lit':''}/>)}
        </ol>{m.progress} of 5</div>
      </a>)}
    <Restore/>
    <a className="ptm-secondary" href="/">Back home</a>
  </main>;
}
