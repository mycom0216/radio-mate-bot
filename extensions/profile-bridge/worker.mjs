import {applySpoonProfile} from './spoon-profile.mjs';
let running=false;
const alarm='profile-bridge';
async function request(config,action,data={}){
  const response=await fetch(config.origin+'/api/profile-bridge/'+action,{method:'POST',headers:{Authorization:'Bearer '+config.key,'Content-Type':'application/json'},body:JSON.stringify(data),signal:AbortSignal.timeout(20000)});
  if(!response.ok)throw Object.assign(Error('server-auth-or-network'),{status:response.status});return response.json();
}
async function spoon(config,profile=null){
  const tab=await chrome.tabs.create({url:'https://www.spooncast.net/kr/channel/'+config.botId+'/edit',active:false});
  try{
    // Loading includes both the page module and Spoon's normal login initialization.
    for(let i=0;i<30;i++){
      const state=await chrome.tabs.get(tab.id);
      if(state.status==='complete')break;
      if(i===29)return {ok:false,reason:'page-timeout'};
      await new Promise(r=>setTimeout(r,1000));
    }
    await new Promise(r=>setTimeout(r,2500));
    const results=await chrome.scripting.executeScript({target:{tabId:tab.id},world:'MAIN',func:applySpoonProfile,args:[config.botId,profile]});
    return results[0]?.result||{ok:false,reason:'page-unavailable'};
  }finally{await chrome.tabs.remove(tab.id).catch(()=>{});}
}
async function poll(){
  if(running)return;running=true;
  try{
    const {config,pendingAck}=await chrome.storage.local.get(['config','pendingAck']);if(!config?.enabled)return;
    // A lost acknowledgement must never execute the profile update a second time.
    if(pendingAck){try{await request(config,'result',pendingAck);}catch(error){if(error.status!==409)throw error;}await chrome.storage.local.remove('pendingAck');}
    const {job}=await request(config,'claim');if(!job)return;
    let result;
    if(job.botId!==config.botId)result={ok:false,reason:'wrong-account'};
    else result=await spoon(config,job.profile).catch(()=>({ok:false,reason:'page-unavailable'}));
    const ack={id:job.id,ok:result.ok===true};
    await chrome.storage.local.set({pendingAck:ack,lastResult:result});
    await request(config,'result',ack);await chrome.storage.local.remove('pendingAck');
  }catch{await chrome.storage.local.set({lastResult:{ok:false,reason:'server-auth-or-network'}});}
  finally{running=false;}
}
chrome.alarms.onAlarm.addListener(a=>{if(a.name===alarm)void poll();});
chrome.runtime.onStartup.addListener(()=>void chrome.alarms.create(alarm,{periodInMinutes:0.5}));
chrome.runtime.onInstalled.addListener(()=>void chrome.alarms.create(alarm,{periodInMinutes:0.5}));
chrome.runtime.onMessage.addListener((message,sender,reply)=>{
  if(sender.id!==chrome.runtime.id)return;
  if(message.action==='probe'){
    if(running){reply({ok:false,reason:'busy'});return;}
    running=true;spoon(message.config).then(reply,()=>reply({ok:false,reason:'page-unavailable'})).finally(()=>{running=false;});return true;
  }
  if(message.action==='poll'){poll().then(()=>reply({ok:true}));return true;}
});
