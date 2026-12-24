import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createApp} from './app.mjs';
import {portableMedia} from '../worker/portable.mjs';

// Opt-in browser test. Build the pilot export first. Requires Playwright,
// Chromium and ffprobe. Only synthetic devices and local stub requests are used.
test('Android capture resamples the sensor to a portrait clip the pilot accepts',
  {skip:process.env.PTM_BROWSER_TEST!=='1',timeout:60000},async t=>{
    const {chromium}=createRequire(import.meta.url)('playwright');
    const server=createApp({config:{mode:'pilot'},collections:{}}).listen(4000,'127.0.0.1');
    await once(server,'listening');
    t.after(()=>server.close());
    const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH,
      args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream','--disable-gpu']});
    t.after(()=>browser.close());
    const page=await browser.newPage({viewport:{width:390,height:815},isMobile:true,hasTouch:true,
      permissions:['camera','microphone'],userAgent:'Mozilla/5.0 (Linux; Android 17) AppleWebKit/537.36 Chrome/150.0 Mobile Safari/537.36'});
    const id='00000000-0000-4000-8000-000000000001';
    const state={publicId:id,mySlot:1,status:'collecting',myScene:{status:'claimed'},
      slots:Array.from({length:5},(_,i)=>({number:i+1,status:i?'locked':'claimed'}))};
    const attempts=[];
    await page.route('**/v1/**',route=>{
      const request=route.request();
      if(request.url().endsWith('/upload')){
        attempts.push(request.headers()['idempotency-key']);
        assert.ok(request.postDataBuffer().includes(bytes));
        state.myScene=attempts.length===1?{status:'retryable',errorCode:'MEDIA_TIMEOUT',canRetake:true}:{status:'accepted'};
        return route.fulfill({status:202,json:{status:'queued'}});
      }
      return route.fulfill({json:state});
    });
    await page.addInitScript(()=>{
      const Native=window.VideoEncoder;
      window.VideoEncoder=class extends Native{
        configure(settings){window.androidCodec=settings.codec;return super.configure(settings);}
      };
    });
    await page.goto('http://127.0.0.1:4000/scene#test='+'a'.repeat(43));
    await page.waitForSelector('input[type=checkbox]');
    for(const c of await page.locator('input[type=checkbox]').all())await c.check();
    const click=name=>page.getByRole('button',{name,exact:true}).click();
    await click('Start a movie');await click('Open camera');await click('Record 3 seconds');
    const video=page.getByLabel('Recorded scene');
    await video.waitFor();
    const usedAndroid=await page.evaluate(()=>window.androidCodec==='vp8');
    assert.ok(usedAndroid,'test must exercise Android WebCodecs capture');
    const bytes=Buffer.from(await video.evaluate(async el=>Array.from(new Uint8Array(await (await fetch(el.src)).arrayBuffer()))));
    const dir=await mkdtemp(join(tmpdir(),'ptm-android-'));
    t.after(()=>rm(dir,{recursive:true,force:true}));
    const input=join(dir,'raw.clip');await writeFile(input,bytes);
    const {streams,format}=JSON.parse(execFileSync('ffprobe',['-v','error','-show_streams','-show_format','-of','json',input]));
    const v=streams.find(s=>s.codec_type==='video');
    assert.deepEqual([v.width,v.height],[540,960]);
    assert.ok(streams.some(s=>s.codec_name==='opus'));
    assert.ok(Math.abs(Number(format.duration)-3)<0.1);
    const out=await portableMedia().normalizeScene(input,dir,1);
    assert.equal(out.summary.frames,90);
    await click('Use this scene');
    await page.getByRole('timer').waitFor();
    await click('Retry this take');
    await page.getByText('Scene saved!',{exact:true}).first().waitFor();
    assert.equal(attempts.length,2);
    assert.ok(attempts[0]&&attempts[1]&&attempts[0]!==attempts[1]);
  });
