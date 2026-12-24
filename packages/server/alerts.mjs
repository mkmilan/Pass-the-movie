import { ECDH } from 'node:crypto';
import { activeSlot, grantMatches } from './turns.mjs';
import { isMovieAccessible } from '../shared/movie-state.mjs';

// A subscription is a delivery capability. Never accept an arbitrary URL
// as a worker destination or persist client-supplied extra fields.
export function subscriptionFor(input) {
  try {
    const {endpoint,keys:{auth,p256dh}}=input;
    if(typeof endpoint!=='string'||endpoint.length>1600)return null;
    const url=new URL(endpoint);
    if(url.href!==endpoint||url.protocol!=='https:'||url.username||url.password||
       url.port||url.hash||url.search||!['fcm.googleapis.com','updates.push.services.mozilla.com',
         'web.push.apple.com'].includes(url.hostname)||url.pathname.length<8)return null;
    const valid=(v,size)=>typeof v==='string'&&Buffer.from(v,'base64url').length===size&&
      Buffer.from(v,'base64url').toString('base64url')===v;
    if(!valid(auth,16)||!valid(p256dh,65))return null;
    ECDH.convertKey(Buffer.from(p256dh,'base64url'),'prime256v1');
    return {endpoint,keys:{auth,p256dh}};
  }catch{return null;}
}

export function alertFor(movie,grant,now){
  if(!movie||!isMovieAccessible(movie,now)||!grantMatches(movie,grant)||
     movie.slots[grant.slotNumber-1].status!=='accepted')return null;
  const current=activeSlot(movie);
  const ready=movie.status==='ready'&&movie.final?.key;
  const missed=movie.status==='collecting'&&current?.status==='open'&&current.expiredAt&&
    !current.inviteHash&&current.inviteIssuerGrantId===grant.grantId;
  if(!ready&&!missed)return null;
  const event=ready?'ready':'missed-'+current.number+'-'+current.generation;
  if(grant.push?.sent===event)return null;
  return {event,payload:{kind:ready?'ready':'missed',id:movie.publicId,slot:grant.slotNumber}};
}
