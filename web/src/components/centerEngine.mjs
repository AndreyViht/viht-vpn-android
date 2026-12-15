export const modes=[
 ['eco','Эко','Реже обновляет пинг, убирает фоновые эффекты'],
 ['balance','Баланс','Обычные интервалы, выбранная локация'],
 ['fast','Скорость','Проверка доступности перед стартом, быстрый повтор'],
 ['game','Игры','Три замера и приоритет стабильной задержки'],
 ['video','Видео','Выбор стабильного сервера, меньше фоновых замеров']
];
export function pingPeriod(mode){return ({eco:12000,balance:3000,fast:2000,game:2500,video:8000})[mode]||3000}
export function quietAt(c,date=new Date()){
 if(!c?.quiet)return false;
 const a=c.quietStart??1320,b=c.quietEnd??480,m=date.getHours()*60+date.getMinutes();
 return a<b?m>=a&&m<b:m>=a||m<b;
}
export function clock(n){return [Math.floor(n/60),n%60].map(x=>String(x).padStart(2,'0')).join(':')}
export function ipv4(ip){
 const p=ip.split('.');
 return p.length===4&&p[0]!=='0'&&Number(p[0])<224&&p.every(x=>/^(0|[1-9]\d{0,2})$/.test(x)&&Number(x)<256)
}
export function pickServer(servers,samples,fallback){
 let best=fallback,score=Infinity;
 for(const s of servers){
   const times=samples.map(m=>m?.[s.id]).filter(t=>Number.isFinite(t)&&t>=0);
   if(!times.length||s.isYouTubeNoAds)continue;
   const rank=times.reduce((a,b)=>a+b,0)/times.length+Math.max(...times)-Math.min(...times)+(samples.length-times.length)*1000;
   if(rank<score){score=rank;best=s}
 }
 return best;
}
export async function smartTarget(server,servers,prefs,recover=false){
 const mode=prefs.performance;
 if(!servers?.length||!window.electronAPI?.pingServers||!(recover?prefs.failover:prefs.smart||['game','video','fast'].includes(mode)))return server;
 const candidates=servers.filter(s=>s.vless_uri&&(!recover||s.id!==server.id));
 if(!candidates.length)return server;
 const results=[];
 try{
   for(let i=0;i<({game:3,video:2}[mode]||1);i++){
     let timer;
     try{results.push(await Promise.race([window.electronAPI.pingServers(candidates.map(({id,vless_uri,host,port})=>({id,vless_uri,host,port,timeoutMs:1000}))),new Promise((_,reject)=>{timer=setTimeout(reject,2400)})]))}
     finally{clearTimeout(timer)}
   }
 }catch{}
 return pickServer(candidates,results,server)
}
export function totals(history,days,now=Date.now()){
 const from=new Date(now);from.setHours(0,0,0,0);from.setDate(from.getDate()-days+1);
 const items=history.filter(h=>h.at>=+from&&h.at<=now);
 const counts=new Map();
 let bytes=0,ms=0,peak=0;const series=Array(days===1?24:days).fill(0);
 for(const h of items){
   const d=new Date(h.at);
   const i=days===1?d.getHours():Math.round((d.setHours(0,0,0,0)-from)/86400000);
   const value=Math.max(0,Number(h.bytes)||0);
   series[i]+=value;bytes+=value;peak=Math.max(peak,h.peak||0);
   ms+=Math.max(0,h.end-h.at);counts.set(h.name,(counts.get(h.name)||0)+1)
 }
 return {items:items.reverse(),bytes,ms,peak,avg:ms?bytes*1000/ms/1048576:0,top:[...counts].sort((a,b)=>b[1]-a[1])[0]?.[0],series}
}
export const bytesText=b=>b>=1073741824?(b/1073741824).toFixed(2)+' ГБ':b>=1048576?(b/1048576).toFixed(1)+' МБ':Math.ceil(b/1024)+' КБ';
export async function studio(action,data){
 const result=await window.electronAPI?.studio?.(action,data);
 if(!result?.ok)throw Error(result?.error||'Android не ответил. Повторите действие.');
 return result
}
