import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import {mkdtemp,rm,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {pilotStore} from './pilot-store.mjs';

test('pilot store serializes uploads at the byte cap, expires data and limits prefix cleanup',{skip:process.env.PTM_INTEGRATION_TEST!=='1'},async t=>{
  const client=await new mongoose.mongo.MongoClient('mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true').connect();
  const db=client.db('pilot_test_'+randomUUID());
  const dir=await mkdtemp(join(tmpdir(),'ptm-store-test-'));
  t.after(async()=>{await db.dropDatabase();await client.close();await rm(dir,{recursive:true,force:true});});
  const store=await pilotStore(db,client,8);
  const path=join(dir,'clip'),prefix='movies/'+randomUUID()+'/';
  await writeFile(path,'123456');
  const attempts=await Promise.allSettled(['raw/a','raw/b'].map(name=>store.put(prefix+name,path,'video/mp4')));
  assert.equal(attempts.filter(a=>a.status==='fulfilled').length,1);
  const page=await store.listPage({prefix});assert.equal(page.objects.length,1);
  const key=page.objects[0].key;
  await store.get(key,path+'2');assert.equal(await readFile(path+'2','utf8'),'123456');
  assert.equal((await store.listPage({prefix:'movies/'+randomUUID()+'/'})).objects.length,0);
  const collection=db.collection('pilot_media');
  assert.ok((await collection.indexes()).some(x=>x.key.purgeAt===1&&x.expireAfterSeconds===0));
  await collection.updateOne({_id:key},{$set:{purgeAt:new Date(0)}});
  await assert.rejects(store.get(key,path+'3'),/OBJECT_UNAVAILABLE/);
  await store.remove(key);await store.remove(key);
  assert.equal((await store.listPage({prefix})).objects.length,0);
});

test('verified handoff survives interrupted background conversion and assembly cleans both formats',
  {skip:process.env.PTM_INTEGRATION_TEST!=='1',timeout:120000},async t=>{
    const {execFileSync}=await import('node:child_process');
    const {cacheOneScene}=await import('./pilot.mjs');
    const {portableMedia}=await import('../worker/portable.mjs');
    const {protectedKeys}=await import('../worker/retention.mjs');
    const {createAssemblyWorker}=await import('../worker/assembly-worker.mjs');
    const client=await new mongoose.mongo.MongoClient('mongodb://127.0.0.1:27017/?replicaSet=rs0&directConnection=true').connect();
    const db=client.db('pilot_cache_'+randomUUID()),movies=db.collection('movies');
    const dir=await mkdtemp(join(tmpdir(),'ptm-handoff-'));
    t.after(async()=>{await db.dropDatabase();await client.close();await rm(dir,{recursive:true,force:true});});
    const storage=await pilotStore(db,client),media=portableMedia();
    const publicId=randomUUID(),prefix='movies/'+publicId+'/';
    const raw=join(dir,'raw.clip');
    execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','testsrc2=size=540x960:rate=24',
      '-an','-t','3','-threads','2','-c:v','libvpx','-deadline','realtime','-b:v','1600k','-f','webm',raw]);
    const first=await media.prepareHandoff(raw,dir);
    assert.ok(first.staged);
    assert.equal((await readFile(first.still)).readUInt16BE(0),0xffd8);
    const slots=Array.from({length:5},(_,i)=>({number:i+1,status:'accepted',normalizedKey:null}));
    for(const s of slots.slice(0,2)){
      s.stagedKey=prefix+'staged/'+s.number+'.webm';
      await storage.put(s.stagedKey,first.staged,'video/webm');
    }
    const movie={publicId,slots,revision:1,status:'collecting',activeSlot:3,expiresAt:new Date(Date.now()+600000)};
    await movies.insertOne(movie);
    assert.ok(protectedKeys(movie).has(slots[1].stagedKey));
    assert.equal(await cacheOneScene(movies,storage,media),true);
    await assert.rejects(cacheOneScene(movies,storage,{normalizeScene:async()=>{throw Error('INTERRUPTED');}}),/INTERRUPTED/);
    const cached=await movies.findOne({publicId});
    assert.equal(cached.revision,1);
    assert.ok(cached.slots[0].normalizedKey);
    assert.equal(cached.slots[1].stagedKey,slots[1].stagedKey);
    const patch={activeSlot:null,status:'assembling',work:{type:'assemble',status:'pending',jobId:randomUUID(),attempt:0,nextRunAt:new Date()}};
    for(let i=2;i<5;i++)patch['slots.'+i+'.normalizedKey']=cached.slots[0].normalizedKey;
    await movies.updateOne({publicId},{$set:patch});
    const fresh=createAssemblyWorker({collections:{movies},storage,media:portableMedia()});
    assert.equal(await fresh.runOne(),true);
    const ready=await movies.findOne({publicId});
    assert.equal(ready.status,'ready');
    assert.equal(ready.final.frames,450);
    assert.ok(ready.cleanupPending.includes(slots[1].stagedKey));
    assert.ok(ready.slots.every(s=>!s.normalizedKey&&!s.stagedKey));
  });
