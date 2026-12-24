export const dynamic='force-static';
export default function manifest(){
  return {name:'Pass the Movie',short_name:'Pass the Movie',id:'/',start_url:'/scene',scope:'/',
    display:'standalone',background_color:'#07091a',theme_color:'#07091a',
    icons:[{src:'/icon.svg',sizes:'any',type:'image/svg+xml'}]};
}
