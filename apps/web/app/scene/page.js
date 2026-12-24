'use client';

import { useEffect, useRef, useState } from 'react';
import {Brand,CameraIcon,How} from '../brand';
import Alerts,{Restore} from './alerts';
import {inviteMessage} from './reminders.mjs';
import CameraCapture from './camera';
import FinalReveal from './final-reveal';
import { browserApiBase as apiBase, isPilot, betaBrowser, fetchPrivateMedia, sendDirectClip } from './api';

function sceneConsent(agreed){
  return {adult:agreed,permissions:agreed,combineAndDownload:agreed,externalSharing:agreed};
}
const scoped=(path,slot)=>path+'?slot='+slot;
async function request(path,options={}){
  const res=await fetch(apiBase()+path,{credentials:'include',cache:'no-store',...options});
  const data=await res.json().catch(()=>({}));
  if(!res.ok)throw new Error(data.code||'REQUEST_FAILED');
  return data;
}
async function post(path,body){
  const {csrfToken}=await request('/session');
  return request(path,{method:'POST',headers:{'Content-Type':'application/json',...(csrfToken?{'X-CSRF-Token':csrfToken}:{})},body:JSON.stringify(body)});
}
function sendClip(movie,blob,key,consent,onProgress){
  const form=new FormData();
  form.set('consent',JSON.stringify({...consent,version:'dev-1'}));
  form.set('clip',blob,'scene.'+(blob.type.includes('mp4')?'mp4':'webm'));
  return new Promise((resolve,reject)=>{
    const xhr=new XMLHttpRequest();
    xhr.open('POST',apiBase()+'/movies/'+encodeURIComponent(movie.publicId)+'/scenes/'+movie.mySlot+'/upload');
    xhr.withCredentials=true;xhr.timeout=60000;
    xhr.setRequestHeader('X-CSRF-Token',movie.csrfToken);xhr.setRequestHeader('Idempotency-Key',key);
    xhr.upload.onprogress=e=>{if(e.lengthComputable)onProgress(Math.round(e.loaded/e.total*100));};
    xhr.onload=()=>{let data={};try{data=JSON.parse(xhr.responseText);}catch{}if(xhr.status===202)resolve(data);else reject(Error(data.code||'UPLOAD_FAILED'));};
    xhr.onerror=xhr.ontimeout=()=>reject(Error('UPLOAD_INTERRUPTED'));
    xhr.send(form);
  });
}
function ownUrl(movie){
  const u=new URL('/scene',window.location.origin);
  u.searchParams.set('movie',movie.publicId);u.searchParams.set('slot',movie.mySlot);
  return u.pathname+u.search;
}
function linkFor(movie,kind,token){
  const u=new URL('/'+kind+'/'+encodeURIComponent(movie.publicId),window.location.origin);
  u.hash=token;return u.href;
}
function Clock({deadline}){
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),15000);return()=>clearInterval(t);},[]);
  const min=Math.max(0,Math.ceil((Date.parse(deadline)-now)/60000));
  return <time dateTime={deadline} className="clock">◷ {min?Math.floor(min/60)+'h '+min%60+'m left':'Time up'}</time>;
}
function Spinner(){
  return <span className="movie-spinner" aria-hidden="true"/>;
}
function Processing({scene,offline}){
  const [start]=useState(()=>Date.parse(scene.uploadedAt)||Date.now());
  const [now,tick]=useState(Date.now);
  useEffect(()=>{const t=setInterval(()=>tick(Date.now()),1000);return()=>clearInterval(t);},[]);
  const uploading=scene.status==='uploading';
  return <section className="glass text-center">
    <Spinner/>
    <h2 role="status">{uploading?'Finishing upload…':scene.processing==='waiting'?'Waiting for the server…':'Processing your scene…'}</h2>
    <p role="timer" className="my-2 text-xl font-bold tabular-nums">{Math.max(0,Math.floor((now-start)/1000))}s</p>
    <p>{offline?'Reconnecting to check your scene…':uploading?'Keep this tab open until the upload finishes.':'Uploaded. This page updates automatically.'}</p>
  </section>;
}
const serverFailure=scene=>['MEDIA_TIMEOUT','MEDIA_PROCESSING_RETRY'].includes(scene.errorCode);
export default function ScenePage(){
  const [movie,setMovie]=useState(null),[personal,setPersonal]=useState(''),[invite,setInvite]=useState(null),[join,setJoin]=useState(null),[consent,setConsent]=useState(()=>sceneConsent(false)),[blob,setBlob]=useState(null),[busy,setBusy]=useState(false),[loading,setLoading]=useState(true),[error,setError]=useState(''),[notice,setNotice]=useState(''),[progress,setProgress]=useState(null),[local,setLocal]=useState(false),[reference,setReference]=useState(null),[invalid,setInvalid]=useState(false),[removalRequested,setRemovalRequested]=useState(false),[beta,setBeta]=useState(false),[startKey,setStartKey]=useState('');
  const [pollOffline,setPollOffline]=useState(false);
  const [pilot,setPilot]=useState(false);
  const [fullFrame,setFullFrame]=useState(false);
  const [inCamera,setInCamera]=useState(false);
  const attempt=useRef(null),active=useRef(true);
  const path=movie?'/movies/'+encodeURIComponent(movie.publicId):null;
  const slot=movie?.mySlot,status=movie?.myScene.status;
  const waiting=status==='queued'||status==='uploading';
  const accepted=status==='accepted';
  const canPoll=!!movie&&!invalid&&['collecting','assembling','ready','failed'].includes(movie.status);
  function adopt(data){const {personalToken,...state}=data;setMovie(state);if(personalToken)setPersonal(personalToken);history.replaceState(null,'',ownUrl(state));setJoin(null);setInvalid(false);}
  useEffect(()=>{
    active.current=true;let cancelled=false;
    async function restore(){
      try{
        apiBase();setLocal(true);setBeta(betaBrowser());setPilot(isPilot());
        if(isPilot()){
          const key=location.hash.match(/^#test=([A-Za-z0-9_-]{43})$/)?.[1];
          if(key){
            setStartKey(key);
            try{sessionStorage.setItem('ptm-test',key);}catch{}
            history.replaceState(null,'',location.pathname+location.search);
          }else{
            try{setStartKey(sessionStorage.getItem('ptm-test')||'');}catch{}
          }
        }
        const loc=new URL(window.location.href),parts=loc.pathname.split('/').filter(Boolean),token=loc.hash.slice(1);
        const id=parts.length===2&&['join','access'].includes(parts[0])?parts[1]:loc.searchParams.get('movie');
        if(!id)return;
        if(parts[0]==='join'){
          if(!token)throw new Error('INVITE_INVALID');
          setJoin({id,token});return;
        }
        if(parts[0]==='access'&&!token)throw new Error('ACCESS_REQUIRED');
        const url='/movies/'+encodeURIComponent(id),selected=loc.searchParams.get('slot');
        const data=token?await post(url+'/access',{personalToken:token}):await request(selected?scoped(url,encodeURIComponent(selected)):url);
        if(cancelled)return;
        adopt(data);if(token)setPersonal(token);
      }catch(e){if(!cancelled){setError(e.message);setInvalid(true);}}
      finally{if(!cancelled)setLoading(false);}
    }
    restore();return()=>{cancelled=true;active.current=false;};
  },[]);
  useEffect(()=>{
    if(!path||!canPoll||busy)return;
    let cancelled=false,timer,inFlight=false,terminal=false,controller;
    async function refresh(){
      if(cancelled||document.hidden||inFlight||terminal)return;
      inFlight=true;
      controller=new AbortController();
      const timeout=setTimeout(()=>controller.abort(),12000);
      try{
        const data=await request(scoped(path,slot),{signal:controller.signal});
        if(!cancelled){setPollOffline(false);setMovie(data);setInvite(old=>data.canInvite&&old?.expiresAt===data.inviteDeadline?old:null);if(waiting)releaseTake(data.myScene);}
      }catch(e){
        if(!cancelled){setPollOffline(true);if(['NOT_FOUND','TURN_EXPIRED','MOVIE_EXPIRED','ACCESS_REQUIRED'].includes(e.message)){terminal=true;setError(e.message);setInvalid(true);setBlob(null);setInvite(null);setPersonal('');}}
      }finally{clearTimeout(timeout);inFlight=false;if(!cancelled&&!terminal)timer=setTimeout(refresh,waiting||movie.status==='assembling'?2500:15000);}
    }
    const focus=()=>{clearTimeout(timer);refresh();};
    timer=setTimeout(refresh,waiting||movie.status==='assembling'?1500:10000);
    window.addEventListener('focus',focus);document.addEventListener('visibilitychange',focus);
    return()=>{cancelled=true;controller?.abort();clearTimeout(timer);window.removeEventListener('focus',focus);document.removeEventListener('visibilitychange',focus);};
  },[path,slot,canPoll,waiting,busy,movie?.status]);
  const canReference=!!movie?.canReference&&!invalid;
  useEffect(()=>{
    if(!path||!canReference){setReference(null);return;}
    const controller=new AbortController();let url;
    setReference(null);
    (async()=>{
      try{
        const res=await fetchPrivateMedia(apiBase()+scoped(path+'/reference',slot),{signal:controller.signal});
        if(!res.ok||!res.headers.get('content-type')?.includes('image/jpeg'))throw new Error('REFERENCE_UNAVAILABLE');
        const image=await res.blob();if(controller.signal.aborted)return;
        url=URL.createObjectURL(image);setReference(url);
      }catch(e){if(!controller.signal.aborted)setError(e.message);}
    })();
    return()=>{controller.abort();if(url)URL.revokeObjectURL(url);};
  },[path,slot,canReference]);
  async function action(fn){
    if(busy)return;setBusy(true);setError('');setNotice('');
    try{await fn();}catch(e){if(active.current)setError(e.message);}
    finally{if(active.current)setBusy(false);}
  }
  function start(){if(consent.adult)action(async()=>{const data=await post('/movies',{adult:true,...((beta||pilot)?{betaStartKey:startKey}:{})});if(active.current){setStartKey('');adopt(data);}});}
  function accept(){if(join&&consent.adult)action(async()=>{
    const data=await post('/movies/'+encodeURIComponent(join.id)+'/claim',{adult:true,inviteToken:join.token});if(active.current)adopt(data);
  });}
  function onTake(take){setBlob(take);attempt.current=null;setError('');}
  function releaseTake(scene){
    if(scene.status==='accepted'||scene.status==='retryable'){
      attempt.current=null;
      if(scene.status==='accepted'||!serverFailure(scene)||scene.canRetake===false)setBlob(null);
    }
  }
  function applyUploadState(data){
    if(!active.current)return;
    setMovie(data);
    if(['accepted','queued','uploading','retryable'].includes(data.myScene.status))setInCamera(false);
    releaseTake(data.myScene);
  }
  async function submit(){
    if(!movie||!blob||!Object.values(consent).every(Boolean)||busy||waiting||accepted||invalid)return;
    await action(async()=>{
      setProgress(0);if(!attempt.current)attempt.current=crypto.randomUUID();
      try{
        const received=await (beta||process.env.NEXT_PUBLIC_PTM_DIRECT_UPLOADS==='true'?sendDirectClip:sendClip)(movie,blob,attempt.current,consent,p=>{if(active.current)setProgress(p);});
        // A queued receipt already confirms a durable upload. Let the
        // cancellable status poll handle any connection loss from here.
        if(received?.status==='queued'){
          applyUploadState({...movie,myScene:{status:'queued',processing:'waiting'}});
        }else applyUploadState(await request(scoped(path,slot)));
      }catch(e){
        try{applyUploadState(await request(scoped(path,slot)));}catch{}
        throw e;
      }finally{if(active.current)setProgress(null);}
    });
  }
  async function copy(text){await navigator.clipboard.writeText(text);setNotice('Link copied.');}
  async function shareInvite(item){
    if(Date.now()>=Date.parse(item.expiresAt)){
      setInvite(null);setNotice('This invitation expired. Invite another friend.');return;
    }
    const text=inviteMessage(item);
    if(navigator.share){
      try{
        await navigator.share({title:'Pass the Movie',text,url:item.url});
        setInvite({...item,sent:true,manual:false});return;
      }catch(e){if(e.name==='AbortError')return;}
    }
    try{
      await navigator.clipboard.writeText(text+' '+item.url);
      setInvite({...item,sent:true,manual:false});
      setNotice('Invitation copied. Paste it in a message to one friend.');
    }catch{
      // Some browsers require a fresh tap after the network request.
      setInvite({...item,manual:true});
      setNotice('Tap again to share, or copy the invitation below.');
    }
  }
  function inviteFriend(replaceLink=false){
    if(replaceLink&&!window.confirm('Replace the invitation? The old link will stop working.'))return;
    action(async()=>{
      if(!replaceLink&&invite&&Date.now()<Date.parse(invite.expiresAt))return shareInvite(invite);
      const data=await request(scoped(path+'/invite',slot),{method:'POST',
        headers:{'Content-Type':'application/json','X-CSRF-Token':movie.csrfToken},body:'{}'});
      if(!active.current)return;
      const item={url:linkFor(movie,'join',data.inviteToken),slot:data.slot,issuedAt:data.issuedAt,expiresAt:data.expiresAt};
      setMovie(m=>({...m,inviteDeadline:data.expiresAt,inviteExpired:false}));
      setInvite(item);
      await shareInvite(item);
    });
  }
  function replace(){if(window.confirm('Replace this unfinished turn? The previous link and any unfinished recording will be revoked.'))action(async()=>{
    const data=await post(scoped(path+'/replace-turn',slot),{confirm:true});if(active.current){setMovie(data);setInvite(null);setNotice('Turn reopened. Invite another friend.');}
  });}
  function abandon(){if(window.confirm('Abandon this unfinished scene? You will lose access to this turn.'))action(async()=>{
    await post(scoped(path+'/abandon',slot),{confirm:true});if(active.current){setInvalid(true);setBlob(null);setPersonal('');setInvite(null);setNotice('Turn abandoned.');}
  });}
  function deleteMovie(){if(window.confirm('Delete the entire movie for every contributor? Access will be revoked immediately and stored video scheduled for removal. Copies already saved by other people cannot be recalled.'))action(async()=>{
    const result=await request(scoped(path,slot),{method:'DELETE',headers:{'Content-Type':'application/json','X-CSRF-Token':movie.csrfToken},body:JSON.stringify({confirm:true})});
    if(active.current&&result.status==='deleting'){
      setRemovalRequested(true);setInvalid(true);setBlob(null);setPersonal('');setInvite(null);setReference(null);setMovie(null);
      setNotice('Access revoked. Stored media is scheduled for deletion.');
      history.replaceState(null,'','/scene');
    }
  });}
  const allConsent=Object.values(consent).every(Boolean);
  const title=removalRequested?'Movie removal requested':join?'Continue the movie':movie?.canViewFinal?'Your movie is ready!':accepted?'Scene saved!':movie?'Scene '+slot+' of 5':'Start a movie';
  const exhausted=status==='retryable'&&movie.myScene.canRetake===false;
  const canRecord=!exhausted&&local&&!invalid&&!beta&&movie&&!movie.canViewFinal&&!accepted&&!waiting&&allConsent&&(slot===1||reference);
  const checks=<label className="flex items-start gap-3 text-sm">
    <input className="mt-0.5" type="checkbox" checked={allConsent} disabled={busy} onChange={e=>{
      const agreed=e.target.checked;
      if(!agreed)onTake(null);
      setConsent(sceneConsent(agreed));
    }}/>
    <span>I’m 18 or older and have the rights to my clip and permission from everyone in it. I agree to include it in the movie, which other players can download and share outside the app.</span>
  </label>;
  const count=movie?.slots.filter(s=>s.status==='accepted').length||0;
  if(inCamera&&canRecord)return <main className="mx-auto flex min-h-dvh max-w-[440px] flex-col gap-2 px-4 py-3">
    <header className="flex min-h-11 items-center justify-between gap-2">
      <h1 className="text-2xl font-black">{title}</h1>
      <button className="min-h-11 px-2 text-sm underline" disabled={busy} onClick={()=>{if(!blob||window.confirm('Discard this take and return to scene details?')){onTake(null);setInCamera(false);}}}>Scene details</button>
    </header>
    {reference&&<details className="text-sm"><summary className="min-h-11 py-3 font-bold">Previous frame</summary><img src={reference} alt="Last frame of the previous scene" className="mx-auto max-h-[25dvh] rounded-xl"/></details>}
    <CameraCapture pilot={pilot} boundedCapture autoOpen onTake={onTake} disabled={busy}>
      <button className="ptm-primary" disabled={busy||!blob} onClick={submit}>Use this scene</button>
    </CameraCapture>
    {error&&<p role="alert" className="text-sm">Unable to continue: {error}</p>}
    {progress!==null&&<div role="status">Uploading… {progress}%<progress className="w-full" max="100" value={progress}/></div>}
  </main>;
  return <main className={movie?.canViewFinal?"stage final":"stage"}>
    <Brand/>
    {movie&&!invalid&&<div className="progress">
      <div>{accepted?count+' of 5 saved':'Scene '+slot+' of 5'}
        <ol className="segments" aria-label="Movie progress">{movie.slots.map(s=>
          <li key={s.number} className={s.status==='accepted'||(!accepted&&s.number===slot)?'lit':''}
              aria-label={'Scene '+s.number+' '+s.status}/>)}</ol>
      </div>
      {!waiting&&(movie.inviteDeadline||slot>1&&movie.turnExpiresAt)&&<Clock key={movie.inviteDeadline||movie.turnExpiresAt} deadline={movie.inviteDeadline||movie.turnExpiresAt}/>}
    </div>}
    {notice&&<p role="status">{notice}</p>}
    {pollOffline&&!waiting&&!invalid&&<p role="status">Reconnecting to check your movie…</p>}
    {error&&<p role="alert" className="rounded-xl border p-3 text-sm">{invalid?'Access unavailable. Try your private link or ask for a fresh invitation.':'Unable to continue · '+error}</p>}
    {loading?<p>Checking your session…</p>:!local?<p>This screen is not enabled on this host.</p>:invalid?<><h1>{removalRequested?'Movie removed':'Turn unavailable'}</h1>
      <p>{removalRequested?'Previously downloaded copies cannot be recalled.':'The link may have expired or been replaced.'}</p><Restore/></>:!movie?<>
      <h1>{join?'You’re up next':'Start a movie'}</h1>
      <p className="text-center">{join?'Accept to see the previous frame. The 24-hour clock starts when your friend creates the link.':'Make the first three seconds your own.'}</p>
      {pilot&&<p className="glass text-sm">Private test · Adults only. Use objects or scenery. Leave faces, personal details and private conversations out. Clips are stored temporarily in Frankfurt. <a className="underline" href="/privacy">Recording rules</a></p>}
      {pilot&&!join&&!startKey&&<p className="glass">Open your tester link to start a movie, or use your friend’s invitation to continue one.</p>}
      {(join||!pilot||startKey)&&checks}
      {beta&&!join&&<label className="grid gap-2 text-sm">Private beta start key<input type="password" autoComplete="off" value={startKey} onChange={e=>setStartKey(e.target.value)} maxLength={43}/></label>}
      <button className="ptm-primary" disabled={!allConsent||busy||((beta||pilot)&&!join&&startKey.length!==43)} onClick={join?accept:start}>{join?'Accept turn':'Start a movie'}</button>
      {!join&&<a className="text-center underline" href="/movies">My movies</a>}<How/>
    </>:<>
      {movie.canViewFinal?<><h1>Your movie is ready!</h1><FinalReveal movie={movie} apiOrigin={apiBase()}/></>:accepted?<section className="grid gap-4">
        {movie.status==='assembling'&&<Spinner/>}
        <h1 role="status">{movie.inviteExpired?'Time’s up':movie.status==='assembling'?'Making your movie':movie.status==='failed'?'Assembly failed':'Scene saved!'}</h1>
        <p className="text-center">{movie.status==='assembling'?'All five scenes are in. We’re joining them now.':movie.status==='failed'?'Your scenes remain saved. No partial movie has been published.':
          movie.inviteExpired?'Your friend missed the deadline. Pass this scene to someone else.':
          movie.canInvite&&(!movie.inviteDeadline||(invite&&!invite.sent))?'Choose one friend to continue. They’ll only see your last frame.':
          movie.inviteDeadline?'Waiting for scene '+movie.activeSlot+'.':'Come back when all five scenes are in.'}</p>
        {movie.canInvite&&(!movie.inviteDeadline||(invite&&!invite.sent))&&
          <button className="ptm-primary" disabled={busy} onClick={()=>inviteFriend()}>{movie.inviteExpired?'Invite another friend':'Invite a friend'}</button>}
        {movie.canInvite&&invite?.manual&&<textarea aria-label="Invitation to copy" readOnly rows={5}
          className="glass text-sm" onFocus={e=>e.target.select()} value={inviteMessage(invite)+' '+invite.url}/>}
        {['collecting','assembling'].includes(movie.status)&&<Alerts movie={movie} request={request} post={post}/>}
      </section>:waiting?<Processing scene={movie.myScene} offline={pollOffline}/>:<>
        {slot>1?(reference?<button type="button" className={'still reference'+(fullFrame?' full':'')} aria-label={fullFrame?'Return to close-up':'Show the full last frame'} aria-pressed={fullFrame} onClick={()=>setFullFrame(v=>!v)}>
          <img src={reference} alt="Last frame of the previous scene"/>
          <span aria-hidden="true">{fullFrame?'×':'⛶'}</span></button>:<p>Loading the previous frame…</p>):<div className="still poster"><img src="/night-shift.webp" alt=""/></div>}
        <div className="center"><h1 className="hero">{slot>1?'Your turn':'First take'}</h1>
          <p>{slot>1?'Continue from this frame.':'Start the story.'}<br/>You get 3 seconds.</p></div>
        {status==='retryable'&&<p role="alert">{exhausted?(slot===1?'Upload limit reached. Start a new movie.':'Upload limit reached. Ask for a new invitation.'):
          serverFailure(movie.myScene)?(blob?'The server couldn’t finish. Your take is still here.':'The server couldn’t finish. Please record again.'):'We couldn’t read this clip. Please record again.'}</p>}
        {status==='retryable'&&blob&&serverFailure(movie.myScene)&&!exhausted&&<button className="ptm-secondary" disabled={busy||!canRecord} onClick={submit}>Retry this take</button>}
        {progress!==null&&<p role="status">Uploading… {progress}%</p>}
        {!allConsent&&checks}
        {exhausted?(slot===1?<a className="ptm-primary" href="/scene">Start a new movie</a>:null):beta?<p role="status" className="glass">Cloud recording is disabled until the hosting and media security checks pass.</p>:
          <button className="ptm-primary" disabled={!canRecord||busy} onClick={()=>{setInCamera(true);window.scrollTo(0,0);}}><CameraIcon/>Open camera</button>}
        <How/>
      </>}
      {accepted&&<a href="/movies" className="text-center underline">My movies</a>}
      <details className="text-sm"><summary>Settings</summary>
        <div className="grid gap-3 mt-3">
          {movie.canInvite&&movie.inviteDeadline&&<>
            {invite?.sent&&<button className="ptm-secondary" disabled={busy} onClick={()=>inviteFriend()}>Share invitation again</button>}
            <button className="ptm-secondary" disabled={busy} onClick={()=>inviteFriend(true)}>Replace invitation</button>
          </>}
          {movie.canReplace&&!movie.canInvite&&<button className="ptm-secondary" disabled={busy} onClick={replace}>Replace unfinished turn</button>}
          <p>This browser remembers your movie. To open it elsewhere, use a private recovery link. Keep it for yourself.</p>
          {personal?<button className="ptm-secondary" disabled={busy} onClick={()=>action(()=>copy(linkFor(movie,'access',personal)))}>Copy recovery link</button>:
            <button className="ptm-secondary" disabled={busy} onClick={()=>{
              if(!window.confirm('Create a new recovery link? Your previous recovery link will stop working.'))return;
              action(async()=>{const data=await post(scoped(path+'/access/rotate',slot),{});setPersonal(data.personalToken);setNotice('Recovery link ready to copy in Settings.');});
            }}>Create new recovery link</button>}
          <p>Movie expires {new Date(movie.expiresAt).toLocaleString()}.</p>
        {movie.canDelete&&<button className="ptm-secondary danger" disabled={busy} onClick={deleteMovie}>Delete entire movie</button>}
        {movie.canAbandon&&movie.role!=='creator'&&<button className="ptm-secondary" disabled={busy} onClick={abandon}>Abandon unfinished turn</button>}
        </div>
      </details>
    </>}
    <footer className="flex gap-4"><a href="/privacy">Privacy and rules</a><a href={movie?'/report?movie='+encodeURIComponent(movie.publicId):'/report'}>Report a concern</a></footer>
    <small className="text-center">{pilot?'Private test · Videos expire automatically':beta?'Private staging · Recording disabled':'Local test · Synthetic recordings only'}</small>
  </main>;
}
