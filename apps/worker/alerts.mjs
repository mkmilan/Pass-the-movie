import webpush from 'web-push';
import {randomUUID} from 'node:crypto';
import {alertFor,subscriptionFor} from '../../packages/server/alerts.mjs';

export function configureDelivery(env){
  const {PTM_VAPID_PUBLIC_KEY:publicKey,PTM_VAPID_PRIVATE_KEY:privateKey,PTM_VAPID_SUBJECT:subject}=env;
  if(!publicKey&&!privateKey&&!subject)return null;
  if(!publicKey||!privateKey||!subject?.startsWith('https://'))throw Error('VAPID_CONFIG_INVALID');
  webpush.setVapidDetails(subject,publicKey,privateKey);
  return (subscription,payload)=>webpush.sendNotification(subscription,JSON.stringify(payload),
    {TTL:3600,timeout:8000,urgency:'normal'});
}

// One opt-in device per participant grant. Atomically lease a bounded batch,
// re-read the movie for each attempt and discard stale events after rotation.
export async function deliverAlerts(c,send,clock=()=>new Date()){
  if(!send)return;
  async function processNext(){
    const at=clock(),lease=randomUUID();
    const g=await c.grants.findOneAndUpdate({status:'active','push.nextAt':{$lte:at}},
      {$set:{'push.lease':lease,'push.nextAt':new Date(+at+60000)}},
      {sort:{'push.nextAt':1},returnDocument:'after'});
    if(!g)return false;
    const scope={_id:g._id,'push.lease':lease};
    const remove=()=>c.grants.updateOne(scope,{$unset:{push:''}});
    const movie=await c.movies.findOne({_id:g.movieId});
    const sub=subscriptionFor(g.push.subscription);
    if(!sub||!movie||movie.expiresAt<=at||!['collecting','assembling','ready'].includes(movie.status)){
      await remove();return true;
    }
    const notice=alertFor(movie,g,at);
    const set={'push.nextAt':new Date(+at+30000),'push.failures':0};
    if(notice){
      try{
        if(!await c.grants.findOne({...scope,status:'active'},{projection:{_id:1}}))return true;
        await send(sub,notice.payload);
        if(notice.event==='ready'){await remove();return true;}
        set['push.sent']=notice.event;
      }catch(err){
        if([404,410].includes(err.statusCode)){await remove();return true;}
        const failures=Math.min((g.push.failures||0)+1,6);
        set['push.failures']=failures;
        set['push.nextAt']=new Date(+at+30000*2**failures);
        console.warn('PUSH_RETRY');
      }
    }
    await c.grants.updateOne(scope,{$set:set,$unset:{'push.lease':''}});
    return true;
  }
  await Promise.all(Array.from({length:4},async()=>{
    for(let i=0;i<8;i++)if(!await processNext())break;
  }));
}
