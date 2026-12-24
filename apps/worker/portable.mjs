import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stat,copyFile,mkdir} from 'node:fs/promises';
import {MediaError} from './media.mjs';
const run=promisify(execFile);
const worker=fileURLToPath(new URL('.',import.meta.url));
const base=resolve(worker,'../..');
export function portableMedia(signal){
  async function encode(dir,task){
    const started=Date.now();
    // Keep compilation bounded on shared hosts with many visible CPUs.
    try {
      await run(process.execPath,['--wasm-num-compilation-tasks=1','--wasm-max-mem-pages=3072','--max-old-space-size=72','--permission',
        ...[worker,join(base,'packages/shared'),join(base,'node_modules/@ffmpeg/core'),dir].map(d=>'--allow-fs-read='+d),
        '--allow-fs-write='+dir,join(worker,'portable.cjs'),task],
        {cwd:dir,env:{},timeout:task==='assemble'?135000:75000,signal,killSignal:'SIGKILL',maxBuffer:8192});
    } catch(e){
      if(signal?.aborted)throw new MediaError('MEDIA_CANCELLED');
      const code=e.killed&&e.signal==='SIGKILL'&&task!=='assemble'?'MEDIA_TIMEOUT':
        e.code===1?'MEDIA_INVALID':'MEDIA_PROCESSING_RETRY';
      console.warn('PILOT_MEDIA',task,code,Date.now()-started);
      throw new MediaError(code);
    }
    console.info('PILOT_MEDIA',task,'OK',Date.now()-started);
    if(task==='handoff'){
      const staged=join(dir,'take.webm');
      const exists=await stat(staged).catch(e=>{if(e.code!=='ENOENT')throw e;return null;});
      if(exists)return {staged,still:join(dir,'last.jpg')};
    }
    const path=join(dir,task==='assemble'?'final.mp4':'scene.mp4');
    const duration=task==='assemble'?15:3;
    const summary={duration,bytes:(await stat(path)).size,width:540,height:960,frames:duration*30,codec:'h264',audioCodec:'aac'};
    return duration===15?{final:path,summary}:{scene:path,still:join(dir,'last.jpg'),summary};
  }
  async function finishStaged(input,dir,slot){
    const work=join(dir,'staged-'+slot);
    await mkdir(work);
    await copyFile(input,join(work,'raw.clip'));
    return encode(work,'normal');
  }
  return {withSignal:portableMedia,finishStaged,
    prepareHandoff:(input,dir)=>encode(dir,'handoff'),
    normalizeScene:(input,dir,slot)=>encode(dir,slot===5?'last':'normal'),
    assembleMovie:(inputs,dir)=>encode(dir,'assemble')};
}
