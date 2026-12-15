import React from 'react';
import {motion,AnimatePresence,useReducedMotion,LayoutGroup} from 'framer-motion';
import {RefreshCw} from 'lucide-react';
import './Polar.css';

export function Counter({value}){
 const quiet=useReducedMotion();
 return <span className="plCounter"><AnimatePresence initial={false} mode="popLayout">
  <motion.span key={String(value)} initial={{opacity:0,y:quiet?0:'55%'}} animate={{opacity:1,y:0}} exit={{opacity:0,y:quiet?0:'-55%'}} transition={{duration:.18}}>{value}</motion.span>
 </AnimatePresence></span>
}
export function Tabs({id,items,active,choose}){
 const quiet=useReducedMotion();
 return <LayoutGroup id={id}><div className="plTabs">
  {items.map(([key,label,count])=><button type="button" key={key} aria-pressed={key===active} onClick={e=>{
    choose(key);const el=e.currentTarget,bar=el.parentElement;
    bar.scrollTo({left:el.offsetLeft-(bar.clientWidth-el.offsetWidth)/2,behavior:quiet?'auto':'smooth'})
  }}>
   {key===active&&<motion.i layoutId="glass" transition={quiet?{duration:0}:{type:'spring',stiffness:415,damping:34}}/>}
   <span>{label}</span>{count!=null&&<Counter value={count}/>}
  </button>)}
 </div></LayoutGroup>
}
export function PolarTitle({children,refresh,busy}){
 return <header className="plTitle"><h1>{children}</h1>{refresh&&<button type="button" disabled={busy} onClick={refresh} aria-busy={busy} aria-label="Обновить список"><RefreshCw size={17} className={busy?'spinning':''}/></button>}</header>
}
export function Lights(){
 return <div className="plLights" aria-hidden="true"><i/><i/><i/>{Array.from({length:16},(_,i)=><b key={i} style={{left:(i*37%100)+'%',top:(i*23%100)+'%',animationDelay:(-i*.38)+'s'}}/>)}</div>
}
