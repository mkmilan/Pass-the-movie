import {readFile,writeFile} from 'node:fs/promises';
import {GAME_RULES as R} from '../../packages/shared/rules.mjs';

// One isolated beta collection. A transaction serializes quota checks across
// deployments. Recompute from live objects so TTL deletes also release space.
export async function pilotStore(db,client,limit=160*1024*1024){
  const data=db.collection('pilot_media'),locks=db.collection('budgets');
  await data.createIndex({purgeAt:1},{expireAfterSeconds:0});
  await locks.updateOne({_id:'media-lock'},{$setOnInsert:{sequence:0}},{upsert:true});
  return {
    async put(key,path,type){
      const bytes=await readFile(path);
      if(bytes.length>R.maxUploadBytes||!/^movies\/[a-f0-9-]{36}\//.test(key))throw Error('INVALID_OBJECT');
      const now=new Date();
      const ttl=key.includes('/raw/')?3600000:R.readyLifetimeMs+3600000;
      await client.withSession(session=>session.withTransaction(async()=>{
        await locks.updateOne({_id:'media-lock'},{$inc:{sequence:1}},{session});
        const total=await data.aggregate([{$group:{_id:null,size:{$sum:'$size'}}}],{session}).next();
        if((total?.size||0)+bytes.length>limit)throw Error('PILOT_LIMIT');
        await data.insertOne({_id:key,type,bytes,size:bytes.length,lastModified:now,purgeAt:new Date(+now+ttl)},{session});
      }));
    },
    async get(key,path){
      const file=await data.findOne({_id:key,purgeAt:{$gt:new Date()}});
      if(!file||file.bytes.buffer.length!==file.size)throw Error('OBJECT_UNAVAILABLE');
      await writeFile(path,file.bytes.buffer,{flag:'wx',mode:0o600});
    },
    async remove(key){await data.deleteOne({_id:key});},
    async listPage({prefix='',cursor}={}){
      if(prefix&&!/^movies\/[a-f0-9-]{36}\/$/.test(prefix))throw Error('INVALID_PREFIX');
      const match={_id:cursor?{$gt:cursor}:{$gte:prefix}};
      if(prefix)match._id.$lt=prefix+'\uffff';
      const files=await data.find(match,{projection:{lastModified:1}}).sort({_id:1}).limit(40).toArray();
      return {objects:files.map(f=>({key:f._id,lastModified:f.lastModified})),cursor:files.length===40?files.at(-1)._id:undefined};
    },
    close(){}
  };
}
