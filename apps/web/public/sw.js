// No fetch handler. Private frames, movies and invitation URLs stay out of Cache Storage.
self.addEventListener('push',event=>{
  const {kind,id,slot}=event.data.json();
  if(!/^[a-f0-9-]{36}$/.test(id)||!Number.isInteger(slot)||slot<1||slot>5||
      !['missed','ready'].includes(kind))return;
  const url='/scene?movie='+id+'&slot='+slot;
  event.waitUntil(self.registration.showNotification('Pass the Movie',{
    body:kind==='ready'?'Your movie is ready. Tap to watch.':'Time is up. Invite another friend to take the next scene.',
    tag:'ptm-'+id+'-'+slot,data:{url}
  }));
});
self.addEventListener('notificationclick',event=>{
  event.notification.close();
  const url=new URL(event.notification.data.url,self.location.origin);
  if(url.origin===self.location.origin&&url.pathname==='/scene')event.waitUntil(self.clients.openWindow(url.href));
});
