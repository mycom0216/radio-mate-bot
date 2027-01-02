import {readJSON} from './http-utils.mjs';
import {
  memberHub,setupMembers,memberPolicy,expireApplications,applicationAge,applicationKey,
  requestMembership,checkMembership,forgetApplication,applicationQueue,decideMembership,
  saveReview,updateTeam
} from './member-hub.mjs';

const fail=(message,status)=>{throw Object.assign(Error(message),{status});};
export function memberRoutes({store,spoon,env,production,session,requireSession,isDemo,rateLimit,reply}){
  const db=store.db,policy=memberPolicy(env);
  setupMembers(db);
  expireApplications(db);
  const cookie=(res,key)=>res.appendHeader('Set-Cookie',`radio_join=${key}; HttpOnly; SameSite=Strict; Path=/api/member; Max-Age=${key?applicationAge:0}${production?'; Secure':''}`);
  async function route(req,res,url){
    const part=url.pathname.slice('/api/member/'.length),page=Number(url.searchParams.get('page')??0);
    const key=applicationKey(req.headers.cookie);
    if(req.method==='GET'&&part==='hub'){
      rateLimit(res,'members',req.clientIp,90);
      const current=session(req),room=current&&!isDemo(current.room)?current.room:null;
      const active=new Set([...spoon.status].filter(([,label])=>label==='방송 연결됨').map(([id])=>id));
      reply(res,200,memberHub(store,policy,{room,page,active,key}));return;
    }
    if(req.method==='POST'&&['apply','lookup','cancel'].includes(part)){
      if(req.headers['x-radio-join']!=='1'||!/^application\/json\b/i.test(req.headers['content-type']||''))fail('신청 화면에서 다시 시도해 주세요.',403);
      rateLimit(res,'member-apply-ip',req.clientIp,20);
      if(key)rateLimit(res,'member-lookup',key,6);
      const b=await readJSON(req,{limit:2048});
      if(part==='apply'){
        rateLimit(res,'member-apply',req.clientIp,5);
        const result=requestMembership(db,policy,b,key);
        cookie(res,result.key);
        reply(res,201,{application:result.application,group:result.application.status==='approved'?policy.group:''});return;
      }
      // 이 브라우저의 임시 신청만 취소한다. DJ 세션이나 연동 정보에는 영향이 없다.
      if(part==='cancel'){forgetApplication(db,key);cookie(res,'');reply(res,200,{cancelled:true});return;}
      const application=checkMembership(db,key,b);
      reply(res,200,{application,group:application.status==='approved'?policy.group:''});return;
    }
    if(part==='queue'||part==='decision'||part==='review'||part==='team'||part==='finish'){
      const {room}=requireSession(req);
      if(isDemo(room))fail('실제 스푼 계정으로 로그인해 주세요.',403);
      if(req.method==='GET'&&part==='queue'){
        rateLimit(res,'member-queue',room,60);
        reply(res,200,applicationQueue(db,policy,room,page));return;
      }
      if(req.method==='POST'){
        rateLimit(res,'member-write',room,16);
        rateLimit(res,'member-write-ip',req.clientIp,60);
        const b=await readJSON(req,{limit:8192});
        if(part==='decision'){reply(res,200,decideMembership(db,policy,room,b));return;}
        if(part==='review'){reply(res,200,saveReview(store,policy,room,b));return;}
        if(part==='team'){reply(res,200,updateTeam(db,policy,room,b.visible));return;}
        if(part==='finish'){forgetApplication(db,key);cookie(res,'');reply(res,200,{ok:true});return;}
      }
    }
    reply(res,404,{error:'회원 메뉴를 다시 확인해 주세요.'});
  }
  return {route,cleanup:()=>expireApplications(db)};
}
