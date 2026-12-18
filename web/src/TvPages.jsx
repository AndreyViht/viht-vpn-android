import React,{useState,useLayoutEffect} from 'react';
import {ChevronLeft,ChevronRight} from 'lucide-react';

export function usePages(rows,size,group=''){
 const [page,set]=useState(0);
 useLayoutEffect(()=>set(0),[group]);
 const total=Math.ceil(rows.length/size), current=Math.min(page,Math.max(0,total-1));
 const controls=total>1?<div className="tvPages">
   <button type="button" aria-label="Предыдущая страница" onClick={()=>set((current+total-1)%total)}><ChevronLeft/></button>
   <span aria-live="polite">{current+1} / {total}</span>
   <button type="button" aria-label="Следующая страница" onClick={()=>set((current+1)%total)}><ChevronRight/></button>
 </div>:null;
 return {rows:rows.slice(current*size,(current+1)*size),controls};
}

// Scale short overflows only. Lists use explicit page controls.
export function fitTV(){
 const observer=new ResizeObserver(entries=>{
   for(const {target} of entries){
    const area=target.closest('.fluent-page-motion-wrap');
    if(!area||!target.offsetHeight)continue;
    const height=area.clientHeight-12;
    const scale=Math.min(1,Math.max(.7,height/target.offsetHeight));
    if(Math.abs((Number(target.style.zoom)||1)-scale)>.008)target.style.zoom=String(scale);
   }
 });
 const tracked=new Set();
 function update(){
  for(const node of tracked)if(!node.isConnected){observer.unobserve(node);tracked.delete(node)}
  for(const node of document.querySelectorAll('.fluent-page-motion-wrap>.fluent-page:not(.fluent-servers-page)')){
   if(!tracked.has(node)){observer.observe(node);tracked.add(node)}
  }
 }
 new MutationObserver(update).observe(document.body,{childList:true,subtree:true});
 update();
}
