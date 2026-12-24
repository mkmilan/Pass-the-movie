import test from 'node:test';
import assert from 'node:assert/strict';
import {randomBytes,createECDH} from 'node:crypto';
import {subscriptionFor,alertFor} from './alerts.mjs';
import {inviteMessage,reminder} from '../../apps/web/app/scene/reminders.mjs';

const now=Date.UTC(2026,11,31,12),end=new Date(now+86400000);
const movie={publicId:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',mySlot:1,inviteDeadline:end.toISOString(),
  expiresAt:new Date(+end+3600000),status:'collecting',activeSlot:2,creatorGrantId:'one',
  slots:[{number:1,status:'accepted',grantId:'one',generation:0},
    {number:2,status:'open',expiredAt:end,inviteIssuerGrantId:'one',generation:3}]};
const grant={slotNumber:1,grantId:'one',generation:0,role:'creator',status:'active'};
test('calendar is UTC, folded, session-only and matches the actual deadline',()=>{
  const {content,when}=reminder(movie,'https://example.test/access/id#secret',now);
  assert.equal(when,+end);
  assert.ok(content.includes('DTSTART:20270101T120000Z'));
  assert.match(content.replaceAll('\r\n ',''),/URL:https:\/\/example.test\/scene\?movie=[a-f0-9-]+&slot=1/);
  assert.ok(!content.includes('secret'));
  assert.ok(content.split('\r\n').every(s=>s.length<=75));
  assert.ok(content.includes('TRIGGER:PT0S'));
  assert.equal(reminder(movie,'https://example.test',+end),null);
  assert.match(inviteMessage({slot:2,expiresAt:movie.inviteDeadline,issuedAt:new Date(now).toISOString()}),/24 hours/);
});
test('missed alerts suppressed on rotation, revocation, deletion and successful delivery',()=>{
  const check=(m={},g={})=>alertFor({...movie,...m},{...grant,...g},end);
  assert.equal(check().event,'missed-2-3');
  assert.equal(check({},{push:{sent:'missed-2-3'}}),null);
  assert.equal(check({},{status:'revoked'}),null);
  assert.equal(check({status:'deleting'}),null);
  assert.equal(check({slots:[movie.slots[0],{...movie.slots[1],inviteHash:'new'}]}),null);
  assert.equal(check({status:'ready',final:{key:'final'}}).event,'ready');
});
test('only known HTTPS browser push services and valid subscription keys',()=>{
  const keys={p256dh:createECDH('prime256v1').generateKeys('base64url'),auth:randomBytes(16).toString('base64url')};
  for(const endpoint of ['https://fcm.googleapis.com/fcm/send/some-sub','https://web.push.apple.com/some-sub'])
    assert.deepEqual(subscriptionFor({endpoint,keys,extra:true}),{endpoint,keys});
  for(const endpoint of ['http://fcm.googleapis.com/fcm/send/abcd','https://example.org','https://web.push.apple.com.example.org/a-long-path','https://localhost/private'])
    assert.equal(subscriptionFor({endpoint,keys}),null);
});
