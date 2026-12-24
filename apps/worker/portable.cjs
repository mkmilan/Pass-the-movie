// Process one job in a fresh WebAssembly instance. FFmpeg sees only MEMFS.
// No host mounts, database, network APIs, environment credentials or user arguments.
const fs=require('node:fs');
global.self={location:{href:'file:///encoder.js'}};
const factory=require('@ffmpeg/core');
const common=['-protocol_whitelist','file','-format_whitelist','mov,matroska,webm','-max_alloc','50331648','-probesize','5000000','-analyzeduration','5000000','-threads','1'];
const metadata=['-map_metadata','-1','-map_chapters','-1','-movflags','+faststart'];
// Use fixed MJPEG Huffman tables for both still paths. The WASM optimal
// table search can hang on individual frames (covered by the silent VP8 test).
const audio=['-c:a','aac','-aac_coder','fast','-b:a','96k','-ar','48000','-ac','2'];
const check=ok=>{if(!ok)throw Error('MEDIA_INVALID')};
async function encode(){
  const {validateSource}=await import('./media.mjs');
  const core=await factory({wasmBinary:fs.readFileSync(require.resolve('@ffmpeg/core/wasm'))});
  let text='';
  core.setLogger(({message,type})=>{
    if(type==='stdout'&&text.length<1000000)text+=message+'\n';
    if(process.env.DEBUG_ENCODER&&type==='stderr')console.error(message.slice(0,100));
  });
  const load=name=>core.FS.writeFile(name,fs.readFileSync(name));
  const run=(...args)=>{
    core.reset();
    check(core.exec('-hide_banner','-v','error','-xerror',...args)===0);
  };
  const probe=(name,...args)=>{
    text='';core.reset();
    core.ffprobe('-v','error',...common,...args,'-of','json',name);
    return JSON.parse(text);
  };
  const output=(name,limit)=>{
    const bytes=core.FS.readFile(name);
    check(bytes.length>12&&bytes.length<=limit);
    fs.writeFileSync(name,bytes,{flag:'wx',mode:0o600});
  };
  const assembly=process.argv[2]==='assemble';
  const result=assembly?'final.mp4':'scene.mp4';
  if(!assembly){
    const raw='raw.clip';load(raw);
    const info=probe(raw,'-show_streams','-show_format');
    const v=info.streams?.find(x=>x.codec_type==='video');
    check(v&&v.width*v.height<=2100000);
    const frames=probe(raw,'-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,duration_time,pkt_duration_time,width,height,pix_fmt').frames;
    const source=validateSource(info,frames);
    const rot=Number(v.side_data_list?.find(s=>s.rotation!=null)?.rotation||0);
    check(Math.abs(rot)%180===90?v.width>v.height:v.height>v.width);
    // The pilot captures at the delivery size. Only resize older or rotated clips.
    const resize=v.width===540&&v.height===960&&rot===0&&v.pix_fmt==='yuv420p'&&v.color_range!=='pc'?'':
      'scale=540:960:flags=fast_bilinear:force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv,pad=540:960:(ow-iw)/2:(oh-ih)/2,';
    const filter='setpts=PTS-STARTPTS,fps=30,'+resize+'setsar=1,format=yuv420p,tpad=stop_mode=clone:stop_duration=0.5,trim=end_frame=90,setpts=PTS-STARTPTS';
    const af='asetpts=PTS-STARTPTS,aresample=48000:async=1:first_pts=0,aformat=sample_rates=48000:channel_layouts=stereo,apad=whole_len=144000,atrim=end_sample=144000,asetpts=N/SR/TB';
    const mark=process.argv[2]==='last';
    if(mark)core.FS.writeFile('brand.png',fs.readFileSync(__dirname+'/brand.png'));
    // The first four phones only need a verified last frame to pass the turn.
    // Keep the original compressed packets in a private, stripped WebM until
    // the background MP4 conversion succeeds. Decode audio too, even though
    // only the still is served. Other inputs keep the full conversion path.
    if(process.argv[2]==='handoff'&&v.codec_name==='vp8'&&v.width===540&&v.height===960&&rot===0&&v.pix_fmt==='yuv420p'&&
       (!source.hasAudio||info.streams.some(s=>s.codec_name==='opus'))&&
       source.duration>=2.95&&source.duration<=3.06&&+info.format.size<=2*1024*1024){
      run(...common,'-i',raw,
        '-map','0:v:0','-map','0:a:0?','-map_metadata','-1','-map_chapters','-1','-c','copy','take.webm',
        '-map','0:v:0','-vf',filter.replace(resize,'')+',trim=start_frame=89:end_frame=90,setpts=PTS-STARTPTS',
        '-map_metadata','-1','-frames:v','1','-huffman','default','-q:v','3','last.jpg',
        ...(source.hasAudio?['-map','0:a:0','-af',af,'-t','3','-f','null','-']:[]));
      const saved=probe('take.webm','-show_streams','-show_format');
      const timestamps=probe('take.webm','-select_streams','v:0','-show_frames','-show_entries','frame=best_effort_timestamp_time,duration_time,pkt_duration_time,width,height,pix_fmt').frames;
      const checked=validateSource(saved,timestamps);
      check(checked.frames===source.frames&&checked.hasAudio===source.hasAudio);
      output('last.jpg',900000);
      output('take.webm',3*1024*1024);
      return;
    }
    // Take frame 90 after composing the scene, without decoding the MP4 again.
    const overlay=mark?'[bg];[bg]['+(source.hasAudio?1:2)+':v]overlay=(W-w)/2:68:format=yuv420':'';
    const graph='[0:v]'+filter+overlay+',split=2[v][copy];[copy]trim=start_frame=89:end_frame=90,setpts=PTS-STARTPTS[jpg]';
    run(...common,'-i',raw,...(source.hasAudio?[]:['-f','lavfi','-i','anullsrc=r=48000:cl=stereo:d=3']),
      ...(mark?['-i','brand.png']:[]),'-filter_complex',graph,'-map','[v]',
      '-map',source.hasAudio?'0:a:0':'1:a:0','-af',af,'-r','30','-t','3','-c:v','libx264','-preset','ultrafast','-crf','24','-maxrate','2200k','-bufsize','2200k','-threads','1','-pix_fmt','yuv420p',...audio,...metadata,result,
      '-map','[jpg]','-map_metadata','-1','-frames:v','1','-huffman','default','-q:v','3','last.jpg');
    output('last.jpg',900000);
  }else{
    const files=Array.from({length:5},(_,i)=>'scene-'+(i+1)+'.mp4');
    files.forEach(load);
    core.FS.writeFile('list.ffconcat','ffconcat version 1.0\n'+files.map(n=>'file '+n+'\nduration 3\n').join(''));
    const graph=files.map((_,i)=>'['+(i+1)+':a]apad,atrim=end_sample=144000,asetpts=N/SR/TB[a'+i+']').join(';')+';[a0][a1][a2][a3][a4]concat=n=5:v=0:a=1[a]';
    run('-copyts','-safe','1','-auto_convert','0','-protocol_whitelist','file','-f','concat','-i','list.ffconcat',...files.flatMap(n=>[...common,'-i',n]),'-filter_complex',graph,'-map','0:v:0','-map','[a]','-t','15','-c:v','copy',...audio,...metadata,result);
  }
  const info=probe(result,'-show_streams','-show_format');
  const [video,sound]=info.streams,seconds=assembly?15:3;
  check(info.streams.length===2&&video.codec_name==='h264'&&video.width===540&&video.height===960&&Number(video.nb_frames)===seconds*30&&sound.codec_name==='aac'&&Math.abs(+sound.duration-seconds)<.05&&Math.abs(+info.format.duration-seconds)<.05);
  output(result,assembly?12*1024*1024:2*1024*1024);
}
encode().catch(e=>{if(process.env.DEBUG_ENCODER)console.error(e.message,e.stack?.split('\n').slice(1,4));process.exitCode=1;});
