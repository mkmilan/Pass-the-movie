import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {stat} from 'node:fs/promises';
import {MediaError} from './media.mjs';
const run=promisify(execFile);
const worker=fileURLToPath(new URL('.',import.meta.url));
const base=resolve(worker,'../..');
export function portableMedia(signal){
  async function encode(dir,task){
    try {
      await run(process.execPath,['--wasm-max-mem-pages=3072','--max-old-space-size=72','--permission',
        ...[worker,join(base,'packages/shared'),join(base,'node_modules/@ffmpeg/core'),dir].map(d=>'--allow-fs-read='+d),
        '--allow-fs-write='+dir,join(worker,'portable.cjs'),task],
        {cwd:dir,env:{},timeout:135000,signal,killSignal:'SIGKILL',maxBuffer:8192});
    } catch(e){throw new MediaError(e.code===1?'MEDIA_INVALID':'MEDIA_PROCESSING_RETRY');}
    const path=join(dir,task==='assemble'?'final.mp4':'scene.mp4');
    const duration=task==='assemble'?15:3;
    const summary={duration,bytes:(await stat(path)).size,width:540,height:960,frames:duration*30,codec:'h264',audioCodec:'aac'};
    return duration===15?{final:path,summary}:{scene:path,still:join(dir,'last.jpg'),summary};
  }
  return {withSignal:portableMedia,normalizeScene:(input,dir,slot)=>encode(dir,slot===5?'last':'normal'),
    assembleMovie:(inputs,dir)=>encode(dir,'assemble')};
}
