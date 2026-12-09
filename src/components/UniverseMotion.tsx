import {useEffect, useRef, useSyncExternalStore} from 'react';
import {Aperture} from '@phosphor-icons/react';
import './universe-motion.css';

const preference = 'aarambh-motion';
const reduce = () => matchMedia('(prefers-reduced-motion: reduce)');
function motionEnabled() {
  try { return !reduce().matches && localStorage.getItem(preference) !== 'off'; }
  catch { return !reduce().matches; }
}
function subscribe(fn:()=>void) {
  const query = reduce();
  query.addEventListener('change',fn); window.addEventListener('ar-motion-change',fn); window.addEventListener('storage',fn);
  return ()=>{query.removeEventListener('change',fn);window.removeEventListener('ar-motion-change',fn);window.removeEventListener('storage',fn)};
}
const useMotion = () => useSyncExternalStore(subscribe,motionEnabled,()=>false);
const revealed = '.section-head,.track-card,.post-card,.timeline-row,.prize,.form-panel,.explain,.empty,.list-row,.footer-main,.info-box';
const clamp = (n:number, lo=0, hi=1) => Math.min(hi,Math.max(lo,n));

/** A single shared observer and frame queue handle every route, including dialogs and live lists. */
export function MotionControl(){
  const enabled=useMotion();
  useEffect(()=>{
    const root=document.documentElement;
    root.dataset.motion=enabled?'on':'off';
    if(!enabled)return;
    const seen=new WeakSet<Element>();
    const running=new Set<Animation>();
    const animate=(el:Element,frames:Keyframe[],duration:number,delay=0)=>{
      const a=el.animate(frames,{duration,delay,easing:'cubic-bezier(.19,1,.22,1)',fill:'backwards'});
      running.add(a);a.finished.then(()=>running.delete(a),()=>running.delete(a));
    };
    const enter=new IntersectionObserver(entries=>{
      for(const e of entries){
        if(!e.isIntersecting)continue;
        enter.unobserve(e.target);
        const tile=e.target.matches('.track-card,.post-card,.prize');
        const index=tile&&e.target.parentElement?Array.from(e.target.parentElement.children).indexOf(e.target)%3:0;
        animate(e.target,[{opacity:.12,translate:'0 15px'},{opacity:1,translate:'0 0'}],620,index*55);
      }
    },{threshold:.04});
    const observe=(el:Element)=>{if(seen.has(el))return;seen.add(el);enter.observe(el)};
    const scan=(node:Element)=>{if(node.matches(revealed))observe(node);node.querySelectorAll(revealed).forEach(observe)};
    scan(document.body);
    const added=new MutationObserver(records=>{for(const r of records)for(const n of r.addedNodes)if(n instanceof Element)scan(n)});
    added.observe(document.getElementById('root')!,{childList:true,subtree:true});
    let frame=0,glintFrame=0,previous:HTMLElement|null=null,x=0,y=0;
    const scrollUpdate=()=>{frame=0;const h=root.scrollHeight-innerHeight;
      root.style.setProperty('--traverse',String(h>0?clamp(scrollY/h):0));
      const hero=document.querySelector<HTMLElement>('.hero');
      if(hero&&scrollY<innerHeight+150)hero.style.setProperty('--drift-y',`${clamp(scrollY*.033,0,14)}px`);
    };
    const scroll=()=>{if(!frame)frame=requestAnimationFrame(scrollUpdate)};
    const zero=(el:HTMLElement|null)=>{if(!el)return;for(const k of ['--field-x','--field-y','--tilt-x','--tilt-y'])el.style.removeProperty(k)};
    const glint=(e:PointerEvent)=>{
      if(e.pointerType!=='mouse')return;
      const el=(e.target as Element).closest<HTMLElement>('.hero,.track-card,.post-card,.prize');
      if(previous!==el){zero(previous);previous=el}
      if(!el)return;x=e.clientX;y=e.clientY;
      if(!glintFrame)glintFrame=requestAnimationFrame(()=>{glintFrame=0;if(!previous||!previous.isConnected)return;
        const r=previous.getBoundingClientRect(),u=clamp((x-r.left)/r.width)-.5,v=clamp((y-r.top)/r.height)-.5;
        previous.style.setProperty('--field-x',`${u*7}px`);previous.style.setProperty('--field-y',`${v*5}px`);
        previous.style.setProperty('--tilt-x',`${-v*2.4}deg`);previous.style.setProperty('--tilt-y',`${u*2.4}deg`);
      });
    };
    const leave=()=>{zero(previous);previous=null};
    const press=(e:MouseEvent)=>{const el=(e.target as Element).closest<HTMLElement>('button,a,input[type=checkbox]');
      if(!el||el.matches(':disabled,.menu-scrim'))return;
      animate(el,[{scale:'.977'},{scale:'1.006',offset:.60},{scale:'1'}],250);
    };
    const visibility=()=>{root.dataset.motionSleep=document.hidden?'yes':'no'};visibility();scroll();
    window.addEventListener('scroll',scroll,{passive:true});window.addEventListener('resize',scroll);
    document.addEventListener('pointermove',glint,{passive:true});document.addEventListener('pointerleave',leave);
    document.addEventListener('click',press,true);document.addEventListener('visibilitychange',visibility);
    return ()=>{added.disconnect();enter.disconnect();cancelAnimationFrame(frame);cancelAnimationFrame(glintFrame);running.forEach(a=>a.cancel());zero(previous);
      window.removeEventListener('scroll',scroll);window.removeEventListener('resize',scroll);document.removeEventListener('pointermove',glint);
      document.removeEventListener('pointerleave',leave);document.removeEventListener('click',press,true);document.removeEventListener('visibilitychange',visibility);
    };
  },[enabled]);
  return <button type="button" className="motion-switch" aria-label={enabled?'Pause site motion':'Enable site motion'} aria-pressed={enabled} disabled={reduce().matches} title={reduce().matches?'Your reduced-motion preference is respected':enabled?'Pause site motion':'Enable site motion'} onClick={()=>{try{localStorage.setItem(preference,enabled?'off':'on')}catch{return}window.dispatchEvent(new Event('ar-motion-change'))}}><Aperture size={12}/><span>MOTION {enabled?'ON':'OFF'}</span></button>;
}

export function SlingPortal(){
  const field=useRef<HTMLDivElement>(null);
  useEffect(()=>{const el=field.current;if(!el)return;const io=new IntersectionObserver(([e])=>{el.dataset.visible=e.isIntersecting?'yes':'no'});io.observe(el);return()=>io.disconnect()},[]);
  return <><div className="hero-art hero-rift" ref={field} aria-hidden="true"><div className="sling-plane"><div className="ring-aura"/><img className="sling-ring" src="/art/sling-ring.webp" alt="" draggable={false}/><div className="sling-inner"/></div><div className="aether-dust"/></div><div className="realm-coordinate" aria-hidden="true"><span/>EARTH—616 <i>//</i> NEXUS ACTIVE</div></>;
}

// A quiet dot field with a localized, eased response to the mouse.
export function DotGridBackdrop(){
  const enabled=useMotion();
  const layer=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const el=layer.current;
    if(!el||!enabled)return;
    let frame=0,last=0,x=0,y=0,targetX=0,targetY=0;
    const draw=(now:number)=>{
      frame=0;
      const ease=1-Math.exp(-Math.min(last?now-last:17,64)/80);last=now;
      x+=(targetX-x)*ease;y+=(targetY-y)*ease;
      el.style.setProperty('--grid-x',`${x.toFixed(1)}px`);
      el.style.setProperty('--grid-y',`${y.toFixed(1)}px`);
      if(Math.abs(targetX-x)+Math.abs(targetY-y)>.3)frame=requestAnimationFrame(draw);else last=0;
    };
    const leave=()=>{delete el.dataset.tracking;cancelAnimationFrame(frame);frame=0;last=0};
    const move=(e:PointerEvent)=>{
      if(e.pointerType!=='mouse'||document.hidden){leave();return}
      targetX=e.clientX;targetY=e.clientY;
      if(!el.dataset.tracking){x=targetX;y=targetY;el.dataset.tracking='yes'}
      if(!frame)frame=requestAnimationFrame(draw);
    };
    document.addEventListener('pointermove',move,{passive:true});
    document.documentElement.addEventListener('pointerleave',leave);
    window.addEventListener('blur',leave);document.addEventListener('visibilitychange',leave);
    return()=>{leave();document.removeEventListener('pointermove',move);document.documentElement.removeEventListener('pointerleave',leave);
      window.removeEventListener('blur',leave);document.removeEventListener('visibilitychange',leave)};
  },[enabled]);
  return <div className="dot-grid-backdrop" ref={layer} aria-hidden="true"/>;
}
