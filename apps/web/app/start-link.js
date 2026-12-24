'use client';
import {useEffect,useState} from 'react';
export default function StartLink({children}){
  const [target,set]=useState('/scene');
  useEffect(()=>{
    if(process.env.NEXT_PUBLIC_PTM_PILOT!=='true')return;
    const key=location.hash.match(/^#test=([A-Za-z0-9_-]{43})$/)?.[1];
    if(key){
      set('/scene#test='+key);
      try{sessionStorage.setItem('ptm-test',key);}catch{}
    }
  },[]);
  return <a className="ptm-primary" href={target}>{children}</a>;
}
