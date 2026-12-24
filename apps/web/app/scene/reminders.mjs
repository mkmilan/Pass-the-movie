const stamp=t=>new Date(t).toISOString().replace(/[-:]/g,'').slice(0,15)+'Z';
export function inviteMessage(invite){
  const full=Date.parse(invite.expiresAt)-Date.parse(invite.issuedAt)>=86400000;
  return 'Pass the Movie 🎬 You’re up for scene '+invite.slot+' of 5! Continue the last frame with a 3-second clip. '+
    (full?'You have 24 hours from the invitation. ':'The movie expires in less than 24 hours. ')+
    'Finish by '+new Date(invite.expiresAt).toUTCString()+'.';
}
export function reminder(movie,origin,now=Date.now()){
  const deadline=Date.parse(movie.inviteDeadline);
  const when=Math.min(Number.isFinite(deadline)?deadline:now+86400000,Date.parse(movie.expiresAt));
  if(!(when>now))return null;
  // Only a session-bound route. Calendar providers never receive a recovery secret.
  const url=new URL('/scene',origin);
  url.searchParams.set('movie',movie.publicId);
  url.searchParams.set('slot',movie.mySlot);
  const lines=['BEGIN:VCALENDAR','VERSION:2.0','PRODID:-//Pass the Movie//Turn reminder//EN',
    'BEGIN:VEVENT','UID:'+movie.publicId+'-'+movie.mySlot+'-'+stamp(when)+'@ptm',
    'DTSTAMP:'+stamp(now),'DTSTART:'+stamp(when),'DTEND:'+stamp(when+300000),
    'SUMMARY:Check Pass the Movie','DESCRIPTION:Check progress or invite another friend.\\n'+url.href,
    'URL:'+url.href,'BEGIN:VALARM','TRIGGER:PT0S','ACTION:DISPLAY','DESCRIPTION:Check Pass the Movie',
    'END:VALARM','END:VEVENT','END:VCALENDAR'];
  return {when,content:lines.map(line=>line.match(/.{1,73}/g).join('\r\n ')).join('\r\n')+'\r\n'};
}
