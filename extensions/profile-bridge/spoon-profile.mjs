// Verified against Spoon's public web bundle on 2026-12-03.
// No passwords, cookies or authentication tokens leave the Spoon page.
// This entire function is serialized by chrome.scripting; keep it self-contained.
export async function applySpoonProfile(botId,profile,loadModule=src=>import(src)){
  try{
    if(location.origin!=='https://www.spooncast.net'||!new RegExp('^/kr/channel/'+botId+'/edit/?$').test(location.pathname))return {ok:false,reason:'wrong-page'};
    const script=[...document.querySelectorAll('script[type="module"][src]')].find(el=>new URL(el.src,location.href).pathname==='/assets/7TavEq1x.js');
    if(!script)return {ok:false,reason:'web-version-changed'};
    const app=await loadModule(new URL(script.src,location.href).href);
    const client=app.B,upload=app.lk,base=String(app.E||'');
    if(typeof client?.get!=='function'||typeof client?.put!=='function'||typeof upload!=='function'||new URL(base).origin!=='https://kr-api.spooncast.net')return {ok:false,reason:'web-version-changed'};
    const url=base.replace(/\/$/,'')+'/users/';
    const user=data=>data?.results?.[0];
    const before=user((await client.get(url+'me/',{timeout:15000})).data);
    if(String(before?.id)!==String(botId))return {ok:false,reason:'wrong-account'};
    // Probe is read-only and is used by the operator before enabling the worker.
    if(!profile)return {ok:true,probe:true,name:before.nickname};
    if(typeof profile.name!=='string'||!profile.name.trim()||profile.name.length>20||!/^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(profile.avatar)||profile.avatar.length>450000)return {ok:false,reason:'invalid-profile'};
    const bytes=Uint8Array.from(atob(profile.avatar.slice(22)),c=>c.charCodeAt(0));
    const file=new File([bytes],'radiomate-profile.png',{type:'image/png'});
    const key=await upload({file,type:'profile'});
    if(typeof key!=='string'||!key)return {ok:false,reason:'upload-failed'};
    const saved=user((await client.put(url+botId+'/',{nickname:profile.name,profile_key:key},{timeout:15000})).data);
    const after=user((await client.get(url+botId+'/',{timeout:15000})).data);
    if(after?.nickname!==profile.name||!saved?.profile_url||after?.profile_url!==saved.profile_url)return {ok:false,reason:'verification-failed'};
    return {ok:true};
  }catch{return {ok:false,reason:'login-or-network'};}
}
