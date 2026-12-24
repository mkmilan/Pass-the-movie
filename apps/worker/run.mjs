import mongoose from 'mongoose';
import { cloudConfig } from '../../packages/server/cloud-config.mjs';
import { singleSceneConfig } from '../../packages/server/single-scene-config.mjs';
import { createStorage } from '../../packages/server/storage.mjs';
import { sceneCollections, ensureSceneIndexes } from '../../packages/server/scene-db.mjs';
import { createMediaProcessor } from './media.mjs';
import { createSceneWorker } from './scene-worker.mjs';
import { createRetentionWorker } from './retention.mjs';
import { setTimeout as sleep } from 'node:timers/promises';

import {configureDelivery,deliverAlerts} from './alerts.mjs';
let stopping=false, storage, pending;
process.once('SIGINT',()=>{stopping=true;});
process.once('SIGTERM',()=>{stopping=true;});
try{
  const config=cloudConfig(process.env)||singleSceneConfig(process.env);
  if(!config)throw new Error('SINGLE_SCENE_DEV_ONLY');
  await mongoose.connect(config.mongodbUri,{serverSelectionTimeoutMS:5000,maxPoolSize:5});
  const collections=sceneCollections(mongoose.connection.db);
  await ensureSceneIndexes(collections);
  storage=createStorage(config);await storage.ready();
  const media=createMediaProcessor({ffmpeg:process.env.FFMPEG_PATH||'ffmpeg',ffprobe:process.env.FFPROBE_PATH||'ffprobe'});
  const worker=createSceneWorker({collections,storage,media});
  const retention=createRetentionWorker({collections,storage});
  let nextRetention=0, nextPush=0;
  const send=configureDelivery(process.env);
  const canProcess=config.mode!=='beta';
  console.log(canProcess?'Local movie worker started':'Cloud staging retention-only worker started');
  while(!stopping){
    try{
      if(send&&!pending&&Date.now()>=nextPush){
        nextPush=Date.now()+5000;
        pending=deliverAlerts(collections,send).catch(()=>console.warn('ALERT_RETRY')).finally(()=>{pending=null;});
      }
      if(Date.now()>=nextRetention){nextRetention=Date.now()+30000;await retention.tick();}
      if(!canProcess||!await worker.runOne())await sleep(1000);
    }
    catch{console.error('WORKER_RETRY');await sleep(2000);}
  }
}catch{
  console.error('WORKER_STARTUP_FAILED');
  process.exitCode=1;
}finally{
  await pending;
  storage?.close();
  await mongoose.disconnect().catch(()=>{});
}
