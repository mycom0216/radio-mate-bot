// Bounds silence and retry pressure for long-lived Spoon event streams.
export const STREAM_IDLE_MS=10*60*1000;

// Any received bytes, including SSE comments, demonstrate activity.
export function createStreamWatchdog({timeoutMs,onTimeout,setTimer=setTimeout,clearTimer=clearTimeout}){
  if(!Number.isFinite(timeoutMs)||timeoutMs<=0||typeof onTimeout!=='function')throw Error('Invalid watchdog options');
  let timer,stopped=false;
  function touch(){
    if(stopped)return;
    if(timer!==undefined)clearTimer(timer);
    timer=setTimer(()=>{if(stopped)return;stopped=true;onTimeout();},timeoutMs);
    timer?.unref?.();
  }
  function stop(){stopped=true;if(timer!==undefined)clearTimer(timer);}
  touch();
  return {touch,stop};
}

export function retryDelayWithJitter(delay,random=Math.random){
  return Math.min(60000,Math.max(1000,Math.round(delay*(0.8+0.4*random()))));
}

// Respect a server's Retry-After, bounded to avoid indefinite suspension.
export function retryAfterMs(value,now=Date.now()){
  if(typeof value!=='string'||!value.trim())return 0;
  const text=value.trim();
  const ms=/^\d+$/.test(text)?Number(text)*1000:Date.parse(text)-now;
  return Number.isFinite(ms)&&ms>0?Math.min(ms,15*60*1000):0;
}
