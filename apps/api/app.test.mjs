import test from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createApp } from './app.mjs';

test('health route is minimal and unfinished routes are unavailable', async t => {
  const server = createApp().listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const health = await fetch(base + '/healthz');
  assert.equal(health.status, 200);
  assert.equal(health.headers.get('cache-control'), 'no-store');
  assert.equal(health.headers.get('x-powered-by'), null);
  assert.deepEqual(await health.json(), { ok: true });
  const movie = await fetch(base + '/v1/movies', { method: 'POST' });
  assert.equal(movie.status, 404);
  assert.deepEqual(await movie.json(), { code: 'NOT_FOUND' });
});

test('database probe fails closed and recovers without exposing driver errors', async t => {
  let ready = false;
  const server = createApp(null, async () => {
    if (!ready) throw new Error('internal connection details');
    return true;
  }).listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise(resolve => server.close(resolve)));
  const base = 'http://127.0.0.1:' + server.address().port;
  const down = await fetch(base + '/readyz');
  assert.equal(down.status, 503);
  assert.deepEqual(await down.json(), { ok: false });
  ready = true;
  const up = await fetch(base + '/readyz');
  assert.equal(up.status, 200);
  assert.deepEqual(await up.json(), { ok: true });
  assert.equal((await fetch(base + '/v1/movies', {method:'POST'})).status, 404);
});

test('My movies only lists accessible turns in the current session and omits private fields',async t=>{
  const now=new Date(),future=new Date(+now+60000),past=new Date(+now-1);
  const grants=[],movies=[];
  function add(id,slot=1){
    const grant={grantId:'grant-'+id,movieId:id,slotNumber:slot,generation:0,status:'active',role:slot===1?'creator':'contributor'};
    const movie={_id:id,publicId:id,createdAt:now,expiresAt:future,creatorGrantId:grant.grantId,activeSlot:slot,
      status:'collecting',slots:[{number:1,status:'accepted'},{number:2,status:'open'}]};
    movie.slots[slot-1]={number:slot,grantId:grant.grantId,generation:0,status:'claimed',reservationUntil:future,rawKey:'private'};
    grants.push(grant);movies.push(movie);return movie;
  }
  const mine=add('mine');
  mine.slots[0].status='accepted';mine.activeSlot=2;
  add('expired').expiresAt=past;
  add('expired-turn',2).slots[1].reservationUntil=past;
  add('replaced',2).slots[1].generation++;
  add('deleted').status='deleting';
  add('revoked');grants.at(-1).status='revoked';
  const grantIds=grants.map(g=>g.grantId);
  add('other');
  const collections={
    sessions:{findOne:async()=>({grantIds})},
    grants:{find:q=>({toArray:async()=>grants.filter(g=>q.grantId.$in.includes(g.grantId)&&g.status===q.status)})},
    movies:{find:q=>({sort:()=>({toArray:async()=>movies.filter(m=>q._id.$in.includes(m._id))})})}
  };
  const origin='http://127.0.0.1:4000';
  const server=createApp({config:{mode:'local',webOrigin:origin},collections,now:()=>now}).listen(0,'127.0.0.1');
  await once(server,'listening');t.after(()=>server.close());
  const url='http://127.0.0.1:'+server.address().port+'/v1/movies';
  const Cookie='ptm-dev='+'a'.repeat(43);
  assert.equal((await fetch(url,{headers:{Origin:'https://other.example',Cookie}})).status,403);
  assert.deepEqual(await (await fetch(url,{headers:{Origin:origin}})).json(),{movies:[]});
  const response=await fetch(url,{headers:{Origin:origin,Cookie}});
  assert.equal(response.headers.get('cache-control'),'no-store');
  assert.deepEqual(await response.json(),{movies:[{publicId:'mine',createdAt:now.toISOString(),status:'collecting',mySlot:1,
    progress:1,myScene:'accepted',needsInvite:true}]});
});
