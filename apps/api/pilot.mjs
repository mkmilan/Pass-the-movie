import {randomUUID} from 'node:crypto';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createSceneWorker} from '../worker/scene-worker.mjs';
import {createRetentionWorker} from '../worker/retention.mjs';
import {configureDelivery,deliverAlerts} from '../worker/alerts.mjs';
import {portableMedia} from '../worker/portable.mjs';
import {pilotStore} from './pilot-store.mjs';
import {sceneCollections,ensureSceneIndexes} from '../../packages/server/scene-db.mjs';

// Optional idle work. Neither handoff nor assembly depends on the cache.
// Swapping one immutable accepted input is independent of the active turn:
// never overwrite the turn lease or bump the revision behind its back.
export async function cacheOneScene(movies,storage,media){
  const pending={status:'accepted',stagedKey:{$type:'string'},cacheAttempted:{$ne:true}};
  const movie=await movies.findOneAndUpdate({status:'collecting',expiresAt:{$gt:new Date()},slots:{$elemMatch:pending}},
    {$set:{'slots.$.cacheAttempted':true}},{returnDocument:'before'});
  if(!movie)return false;
  const s=movie.slots.find(x=>x.status==='accepted'&&x.stagedKey&&!x.cacheAttempted);
  const p='slots.'+(s.number-1)+'.';
  const key='movies/'+movie.publicId+'/normalized/'+s.number+'/'+randomUUID()+'.mp4';
  const dir=await mkdtemp(join(tmpdir(),'ptm-cache-'));
  try{
    const input=join(dir,'raw.clip');
    await storage.get(s.stagedKey,input);
    const out=await media.normalizeScene(input,dir,s.number);
    await storage.put(key,out.scene,'video/mp4');
    const result=await movies.updateOne({_id:movie._id,status:'collecting',expiresAt:{$gt:new Date()},
      [p+'status']:'accepted',[p+'stagedKey']:s.stagedKey,[p+'normalizedKey']:null},{
      $set:{[p+'normalizedKey']:key,[p+'mediaSummary']:out.summary},
      $unset:{[p+'stagedKey']:''},$addToSet:{cleanupPending:s.stagedKey}});
    // Never remove the output on an ambiguous database error. The orphan
    // sweep will reconcile it. A definite lost race is safe to clean up.
    if(!result.matchedCount)await storage.remove(key);
  }finally{await rm(dir,{recursive:true,force:true});}
  return true;
}

export async function pilot(connection,config,env){
  const db=connection.db,client=connection.getClient();
  const url=new URL(config.mongodbUri);
  const testing=config.nodeEnv==='test'&&config.host==='127.0.0.1'&&url.hostname==='127.0.0.1';
  if(!testing && (config.nodeEnv!=='production'||config.apiOrigin!=='https://pass-the-movie-api.onrender.com'||
     config.webOrigin!==config.apiOrigin||url.protocol!=='mongodb+srv:'||url.hostname!=='pass-the-movie.ksvwy7n.mongodb.net'||
     [...url.searchParams.keys()].some(k=>!['authSource','retryWrites','w'].includes(k))))throw Error('PILOT_HOST');
  if(db.databaseName!=='pass_the_movie_beta'||!(/^[0-9a-f]{64}$/.test(env.PTM_BETA_START_KEY_HASH||'')))throw Error('PILOT_CONFIG');
  const collections=sceneCollections(db);
  await ensureSceneIndexes(collections);
  const storage=await pilotStore(db,client);
  const media=portableMedia();
  const worker=createSceneWorker({collections,storage,media});
  const retention=createRetentionWorker({collections,storage});
  const send=configureDelivery(env);
  let timer,working=false,closed=false,nextSweep=0,nextPush=0;
  async function tick(){
    if(closed||working)return;
    working=true;
    let delay=3500;
    try{
      if(Date.now()>=nextSweep){
        await retention.tick();
        nextSweep=Date.now()+30000;
      }
      if(await worker.runOne()||await cacheOneScene(collections.movies,storage,media))delay=50;
      if(send&&Date.now()>=nextPush){nextPush=Date.now()+15000;await deliverAlerts(collections,send);}
    }catch{console.warn('PILOT_RETRY');}
    finally{
      working=false;
      if(!closed)timer=setTimeout(tick,delay);
    }
  }
  function wake(){if(!closed&&!working){clearTimeout(timer);timer=setTimeout(tick,25);}}
  storage.close=()=>{closed=true;clearTimeout(timer);};
  wake();
  return {collections,client,storage,wake,config:{...config,mode:'pilot',secureCookies:!testing,
    newMoviesPaused:env.NEW_MOVIES_PAUSED!=='false',startKeyHash:env.PTM_BETA_START_KEY_HASH,pushKey:env.PTM_VAPID_PUBLIC_KEY}};
}
