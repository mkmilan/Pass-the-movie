import express from 'express';
import {fileURLToPath} from 'node:url';
import {existsSync} from 'node:fs';
import {join} from 'node:path';

export function servePilot(app){
  const root=fileURLToPath(new URL('../web/out/',import.meta.url));
  if(!existsSync(join(root,'scene.html')))throw Error('PILOT_BUILD_REQUIRED');
  app.use((req,res,next)=>{
    if(req.path.startsWith('/v1/'))return next();
    res.set('Permissions-Policy','camera=(self), microphone=(self)');
    res.set('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' blob: data:; media-src 'self' blob:; connect-src 'self' blob:; worker-src 'self' blob:; frame-ancestors 'none'; object-src 'none'; base-uri 'none'; form-action 'self'");
    next();
  });
  app.get(/^\/(join|access)\/[a-f0-9-]{36}\/?$/,(_,res)=>res.sendFile(join(root,'scene.html')));
  for(const page of ['scene','movies','privacy','report'])app.get('/'+page,(_,res)=>res.sendFile(join(root,page+'.html')));
  app.use(express.static(root,{extensions:['html'],redirect:false,index:'index.html',setHeaders(res,file){
    if(file.includes('/_next/static/'))res.setHeader('Cache-Control','public, max-age=31536000, immutable');
  }}));
}
