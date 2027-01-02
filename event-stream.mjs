// Parse SSE incrementally. Comments and partial chunks still count as activity.
const MAX_FRAME=1000000;
export async function* frames(body,{onActivity=()=>{},onMalformed}={}){
  if(!body)throw Error('Missing SSE response body');
  const reader=body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  try{
    for(;;){
      const {value,done}=await reader.read();
      if(done)break;
      if(value)onActivity();
      buffer+=value;
      let match;
      while((match=/\r?\n\r?\n/.exec(buffer))){
        if(match.index>MAX_FRAME)throw Error('SSE frame too large');
        const block=buffer.slice(0,match.index);
        buffer=buffer.slice(match.index+match[0].length);
        const frame={id:'',event:'message',data:[]};
        for(const line of block.split(/\r?\n/)){
          if(line.startsWith(':'))continue;
          const p=line.indexOf(':');
          if(p<0)continue;
          const field=line.slice(0,p),v=line.slice(p+1).replace(/^ /,'');
          if(field==='data')frame.data.push(v);
          else if(field==='event'||field==='id')frame[field]=v;
        }
        if(!frame.data.length)continue;
        let data;
        try{data=JSON.parse(frame.data.join('\n'));}
        catch(error){if(!onMalformed)throw error;onMalformed();continue;}
        yield {...frame,data};
      }
      if(buffer.length>MAX_FRAME)throw Error('SSE frame too large');
    }
  }finally{await reader.cancel().catch(()=>{});reader.releaseLock();}
}
