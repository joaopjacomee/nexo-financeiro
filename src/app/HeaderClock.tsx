import { useEffect, useState } from 'react';

export default function HeaderClock(){
 const [currentClock,setCurrentClock]=useState(()=>new Date());
 useEffect(()=>{const timer=window.setInterval(()=>setCurrentClock(new Date()),1000);return()=>window.clearInterval(timer);},[]);
 return <div className="header-clock" aria-live="off"><strong>{currentClock.toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit",second:"2-digit"})}</strong><span>{currentClock.toLocaleDateString("pt-BR",{weekday:"short",day:"2-digit",month:"short",year:"numeric"})}</span></div>;
}
