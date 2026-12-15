import React from 'react';
import {Snowflake, Sparkles} from 'lucide-react';
import './Winter.css';

export function WinterSky({compact=false}){
  return <div aria-hidden="true" className={'frostSky'+(compact?' compact':'')}>
    <div className="frostLight"/>
    <svg viewBox="0 0 400 300" preserveAspectRatio="none" className="frostPines">
      <path d="M0 130L53 79 134 172 208 132 270 167 346 69 400 123V300H0Z" fill="#6999c1" opacity=".17"/>
      <path d="M0 130L53 79 95 128 55 102 49 116 38 107ZM300 128L346 69 400 123 362 99 359 112 344 92Z" fill="#e1faff" opacity=".34"/>
      {[0,1].map(layer=><g key={layer}>
        <path d={layer?'M0 200Q174 275 400 191V300H0Z':'M0 160Q200 255 400 151V300H0Z'} fill={layer?'#132842':'#335070'}/>
        {Array.from({length:25},(_,i)=>{
          const x=i*17-4, base=(layer?195:152)+Math.sin(i/24*Math.PI)*51;
          const h=(24+(i*29+layer*11)%47)*(layer?1.55:1);
          return <g key={i} transform={'translate('+x+' '+base+') scale('+h/100+')'}>
            <path fill={layer?'#0c2036':'#223e59'} d="M0 -100L-17 -62H-10L-24 -35H-14L-32 0H32L14 -35H24L10 -62H17Z"/>
            <path fill="#d0fcff" opacity=".52" d="M0 -100L-17 -62L-5 -73L0 -70L5 -80ZM-10 -62L-24 -35L-8 -48L-3 -46Z"/>
          </g>
        })}
      </g>)}
    </svg>
    {Array.from({length:44},(_,i)=><i key={i} style={{left:(i*37%99)+'%','--still':(i*53%88)+'%',top:0,animationDuration:(5+i%6)+'s',animationDelay:-((i*0.618)%1)*(5+i%6)+'s',width:2+i%3,height:2+i%3}}/>)}
  </div>
}
export function WinterBadge({active}){
  return <span className="frostBadge">{active?<Sparkles size={16}/>:<Snowflake size={16}/>}</span>
}

