const http=require('http'),fs=require('fs'),path=require('path'),{WebSocketServer}=require('ws');
const page=path.join(__dirname,'index.html');
const srv=http.createServer((q,r)=>{r.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});fs.createReadStream(page).pipe(r)});
const DMG={knife:[55,800],pistol:[28,150],smg:[21,75],rifle:[33,100],shotgun:[12,800],sniper:[95,1300]};
const rooms=new Map();let nid=1;
const send=(p,m)=>p.ws.readyState===1&&p.ws.send(JSON.stringify(m));
const all=(R,m)=>R.players.forEach(p=>send(p,m));
const rnd=n=>(Math.random()*2-1)*n;
function spawn(R,p){p.hp=100;p.dead=0;
 const pos=R.mode==='ffa'?[[-26,-26],[26,26],[-26,26],[26,-26],[0,27],[0,-27]][Math.random()*6|0]:[rnd(7),p.team==='CT'?-27:27];
 p.p=[pos[0],0,pos[1]];send(p,{t:'spawn',pos:p.p})}
function round(R){R.bomb=null;R.over=0;R.end=Date.now()+120000;R.start=Date.now();R.players.forEach(p=>{p.use=0;spawn(R,p)})}
function win(R,team,why){if(R.over)return;R.over=Date.now()+4000;R.score[team]++;all(R,{t:'msg',text:(team==='CT'?'Спецназ':'Террористы')+' победили: '+why})}
function tick(R){const now=Date.now(),l=[...R.players.values()];
 if(R.mode==='bomb'){
  if(R.over){if(now>R.over)round(R)}else{
   for(const p of l){if(p.dead||!p.use){p.t0=0;continue}
    const site=[[-20,-8],[20,-8]].some(s=>Math.hypot(p.p[0]-s[0],p.p[2]-s[1])<5);
    const can=R.bomb?p.team==='CT'&&Math.hypot(p.p[0]-R.bomb.p[0],p.p[2]-R.bomb.p[2])<3:p.team==='T'&&site;
    if(!can){p.t0=0;continue}p.t0=p.t0||now;
    if(now-p.t0>(R.bomb?5000:3000)){p.t0=0;p.use=0;
     if(R.bomb)win(R,'CT','бомба обезврежена');else{R.bomb={p:[...p.p],at:now+40000};all(R,{t:'msg',text:'Бомба установлена!'})}}}
   const T=l.filter(p=>p.team==='T'),C=l.filter(p=>p.team==='CT');
   if(R.bomb&&now>R.bomb.at)win(R,'T','взрыв');
   else if(T.length&&C.length){
    if(C.every(p=>p.dead))win(R,'T','спецназ уничтожен');
    else if(!R.bomb&&T.every(p=>p.dead))win(R,'CT','террористы уничтожены');
    else if(!R.bomb&&now>R.end)win(R,'CT','время вышло')}}
 }else l.forEach(p=>{if(p.dead&&now>p.dead+3000)spawn(R,p)});
 all(R,{t:'snap',score:R.score,bomb:R.bomb&&{p:R.bomb.p,left:(R.bomb.at-now)/1000},
  pl:l.map(p=>({id:p.id,n:p.name,tm:p.team,p:p.p,ry:p.ry,cr:p.cr,w:p.w,hp:p.hp,d:!!p.dead,k:p.k,x:p.x}))})}
new WebSocketServer({server:srv,maxPayload:2048}).on('connection',ws=>{let R,p;
 ws.on('message',raw=>{let m;try{m=JSON.parse(raw)}catch{return}if(!m)return;
  if(!p&&(m.t==='create'||m.t==='join'||m.t==='quick')){
   if(m.t==='join')R=rooms.get(String(m.code).toUpperCase());
   else if(m.t==='quick')R=[...rooms.values()].find(r=>r.quick&&r.players.size<10);
   if(!R&&m.t!=='join'){const code=Math.random().toString(36).slice(2,7).toUpperCase();
    R={code,quick:m.t==='quick',mode:['tdm','ffa','bomb'].includes(m.mode)?m.mode:'tdm',map:m.map==='plant'?'plant':'city',players:new Map(),score:{T:0,CT:0},end:Date.now()+120000,start:Date.now()};
    rooms.set(code,R);R.timer=setInterval(()=>tick(R),50)}
   if(!R||R.players.size>=10)return ws.send(JSON.stringify({t:'err',text:R?'Комната заполнена':'Комната не найдена'}));
   const t=[...R.players.values()].filter(x=>x.team==='T').length;
   p={ws,id:nid++,name:String(m.name||'Игрок').slice(0,16),team:t*2<=R.players.size?'T':'CT',k:0,x:0,w:'pistol',ry:0,p:[0,0,0],last:0};
   const lone=![...R.players.values()].some(x=>x.team===p.team);
   R.players.set(p.id,p);send(p,{t:'joined',id:p.id,code:R.code,mode:R.mode,map:R.map,team:p.team});
   if(R.mode!=='bomb')spawn(R,p);else if(lone)round(R);else if(Date.now()-R.start<15000&&!R.bomb)spawn(R,p);else{p.hp=0;p.dead=Date.now()}
   return}
  if(!p)return;
  if(m.t==='state'&&!p.dead&&Array.isArray(m.p)&&m.p.length===3&&m.p.every(Number.isFinite)){p.p=m.p;p.ry=+m.ry||0;p.cr=!!m.cr;if(DMG[m.w])p.w=m.w}
  if(m.t==='use')p.use=!!m.on;
  if(m.t==='shot')R.players.forEach(o=>o!==p&&send(o,{t:'shot',w:p.w,p:p.p}));
  if(m.t==='fire'&&!p.dead&&DMG[m.w]&&Array.isArray(m.hits)&&!R.over){
   const [d,rate]=DMG[m.w],now=Date.now();if(now-p.last<rate*.7)return;p.last=now;let left=m.w==='shotgun'?8:1;
   for(const h of m.hits.slice(0,8)){const o=h&&R.players.get(h.id);
    if(!o||o===p||o.dead||left<=0||(R.mode!=='ffa'&&o.team===p.team))continue;
    const n=Math.min(left,Math.max(1,h.n|0));left-=n;o.hp-=d*n*(h.head?3.6:1)|0;send(p,{t:'hit'});
    if(o.hp<=0){o.hp=0;o.dead=now;o.x++;p.k++;if(R.mode==='tdm')R.score[p.team]++;all(R,{t:'msg',text:p.name+' ['+m.w+(h.head?', в голову':'')+'] '+o.name})}}}
 });
 ws.on('close',()=>{if(!p)return;R.players.delete(p.id);all(R,{t:'msg',text:p.name+' вышел'});if(!R.players.size){clearInterval(R.timer);rooms.delete(R.code)}});
});
srv.listen(process.env.PORT||3000,()=>console.log('http://localhost:'+(process.env.PORT||3000)));
