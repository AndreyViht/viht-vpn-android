import React from 'react';
import {Monitor} from 'lucide-react';

const flakes = Array.from({length:76},(_,i)=><i key={i} className={i%4===0?'nearSnow':'farSnow'} style={{left:(i*61%103)+'%',animationDelay:-(1+i*31%49)+'s','--fall':(i%4===0?8+i%7:15+i%12)+'s',width:2+i%3,height:2+i%3}}/>);
const trees = [0,1].map(side=><g key={side} transform={side?'translate(1600 0) scale(-1 1)':undefined}>
 {Array.from({length:20},(_,i)=>{
 const x=i*20+(i*7%13), h=(1-i/25)*(.54+(i*7%13)/21);
 return <use key={i} href="#tvFir" transform={`translate(${x} ${787-i*5}) scale(${h})`}/>
 })}
</g>);
export function GuestTV({user,server,state,disabled,version,onProfile,onServers}){
 return <div className="fluent-page"><section className="invite-card invite-page">
  <span className="invite-eyebrow">ANDROID TV · {version}</span>
  <h2><Monitor aria-hidden="true"/> Этот телевизор</h2>
  <p role="status">{disabled?'Доступ ограничен':({connected:'VPN подключён',connecting:'Подключение…',disconnecting:'Отключение…',error:'Ошибка подключения'})[state]||'VPN выключен'}</p>
  <strong className="invite-owner">{server?.name||'Сервер не выбран'}</strong>
  <p>Подписка · {user.owner_label||'Гостевой доступ'}. Другими устройствами управляет владелец.</p>
  <button className="invite-primary" onClick={onServers}>Выбрать сервер</button>
  <button className="invite-secondary" onClick={onProfile}>Управление доступом</button>
 </section></div>
}
export default React.memo(function WinterTV(){
 return <div className="winterTV" aria-hidden="true">
 <div className="tvAurora"/><div className="tvVeil"/><div className="tvVeil violet"/>
 <svg viewBox="0 0 1600 900" preserveAspectRatio="xMidYMax slice">
 <defs>
 <linearGradient id="tvLake" x2="0" y2="1"><stop stopColor="#508ab3"/><stop offset=".38" stopColor="#163e63"/><stop offset="1" stopColor="#041225"/></linearGradient>
 <linearGradient id="tvRidge" x2=".2" y2="1"><stop stopColor="#6896b8"/><stop offset="1" stopColor="#0d2947"/></linearGradient>
 <g id="tvFir">
 <path fill="#04192c" d="M-5 0v-85h10V0z"/>
 {[0,1,2,3,4,5,6].map(i=><g key={i} transform={`translate(0 ${-346+i*38}) scale(${.35+i*.115} 1)`}>
 <path fill="#061b32" d="M0 0Q-25 64 -69 91L-24 79 -38 96 0 83 46 95 33 81 72 92Q28 64 0 0"/>
 <path fill="#6ba0bc" d="M0 0Q-25 64 -69 91L-29 72 -36 84 -6 52 1 57 -4 30 18 42Z"/>
 </g>)}
 </g>
 </defs>
 {Array.from({length:88},(_,i)=><circle key={i} cx={i*379%1600} cy={i*i*31%548} fill="#eaffff" r={i%3*.45+.6} opacity={.35+i%5*.12}/>)}
 <path fill="url(#tvRidge)" d="M0 486L137 412 242 499 315 461 532 594 659 530 709 551 834 455 931 548 1000 520 1124 588 1330 462 1390 490 1490 392 1600 464V690H0Z"/>
 <path fill="#bcddf3" d="M0 486L137 412 242 499 138 444 162 481 112 444ZM242 499L315 461 470 556 322 486 346 521 296 484ZM709 551L834 455 931 548 842 488 869 551 814 486 766 536 781 511ZM1124 588L1330 462 1390 490 1334 481 1346 508 1318 488 1260 528 1270 507ZM1390 490L1490 392 1600 464 1490 426 1440 486 1450 452Z"/>
 <path fill="#0b2843" d="M0 466Q300 506 514 651L680 676H1050Q1320 552 1600 504V700H0Z"/>
 <path fill="url(#tvLake)" d="M0 676H1600V900H0Z"/>
 {Array.from({length:36},(_,i)=><rect key={i} x={460+i*263%659} y={677+i*i%214} width={i*59%147} height="1" fill="#b9fffa" opacity=".24"/>)}
 <g className="tvRipples" fill="#6efce9">
 {Array.from({length:18},(_,i)=><ellipse key={i} cx={610+Math.sin(i*12)*104} cy={681+i*7} rx={68+i*4} ry={1+i%3} opacity={.22-i*.009}/>)}
 </g>
 <path fill="#06192b" d="M0 619L520 704 113 783 0 846ZM1600 600L1128 692 1600 823Z"/>
 {trees}
 </svg>{flakes}
 </div>
})

