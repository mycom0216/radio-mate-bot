// 귀엽고 사랑스럽고 여성스러운 말투: 봇이 채팅에 보내는 답을 부드럽게 다듬습니다.
// - 딱딱한 끝맺음(합니다·입니다·습니다)을 해요체(해요·이에요·어요)로 바꾸고, 문장 끝 '요.'는 '요~'로 바꿔요.
// - 이모티콘이 하나도 없는 답에는 귀여운 이모티콘을 하나 붙여요. (같은 문장에는 같은 이모티콘)
// - 주소(URL)가 들어 있거나 이미 다듬은 문장은 그대로 두고, 길이 제한(200자)을 넘기지 않아요.
// DJ는 !귀염 끄기 로 끌 수 있어요. (방마다 따로)
import {createHash} from 'node:crypto';
export const CUTE_LEVELS=['약하게','보통','강하게'];
export const CUTE_EMOJI=['💕','🌸','✨','🩷','🎀','🐰','🍓','🌷'];
const PICTO=/\p{Extended_Pictographic}/u;
const jungOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?Math.floor(c%588/28):-1;};
const jongOf=ch=>{const c=ch?.codePointAt(0)-0xAC00;return c>=0&&c<=11171?c%28:0;};
const BRIGHT=new Set([0,2,8,9,12]); // ㅏ ㅑ ㅗ ㅘ ㅛ

// level: 약하게(말투만 부드럽게, 이모티콘 없음) · 보통(기본) · 강하게(이모티콘을 더 많이)
export function cuteText(text,{limit=200,level='보통'}={}){
  const original=String(text??'');if(!original.trim()||/https?:\/\//iu.test(original))return original;
  let out=original
    .replace(/드립니다/gu,'드려요').replace(/바랍니다/gu,'바라요')
    .replace(/합니다/gu,'해요').replace(/됩니다/gu,'돼요')
    .replace(/입니다/gu,(m,off,str)=>jongOf(str[off-1])?'이에요':'예요')
    .replace(/습니다/gu,(m,off,str)=>{const prev=str[off-1];return !'았었겠'.includes(prev)&&BRIGHT.has(jungOf(prev))?'아요':'어요';})
    .replace(/요\.(?=\s|$)/gu,'요~')
    .replace(/다\.(?=\s|$)/gu,'다~')
    .replace(/요$/u,'요~');
  if(level!=='약하게'&&!PICTO.test(out)){
    const digest=createHash('sha256').update(original).digest(),emoji=CUTE_EMOJI[digest.readUInt32BE(0)%CUTE_EMOJI.length];
    out=`${out} ${emoji}`;
    if(level==='강하게')out+=CUTE_EMOJI[(digest.readUInt32BE(0)+3)%CUTE_EMOJI.length];
  }
  if([...out].length>limit)out=out.replace(/ \S+$/u,'');
  return [...out].length>limit?original:out;
}

// 봇이 먼저 말을 걸 때마다 붙이는 애교 한마디(앞)와 끝맺음. 문장마다 해시로 골라서 매번 조금씩 달라져요.
export const AEGYO_PREFIX=['저기저기~ ','있잖아요~ ','히히~ ','잠깐만요~ ','두근두근~ ','헤헷~ ','나 여기 있어요~ ','심심했어요~ '];
export const AEGYO_TAIL=['대답해 주면 너무너무 좋아요 🥰','나랑 놀아줘요~ 🩷','보고 싶었어요 💕','헤헷, 사랑해요 🎀'];
export function aegyoText(text,{limit=200,level='보통'}={}){
  const original=String(text??'');if(!original.trim())return original;
  if(level==='약하게')return cuteText(original,{limit,level});
  const h=createHash('sha256').update(original).digest(),prefix=AEGYO_PREFIX[h.readUInt32BE(0)%AEGYO_PREFIX.length],tail=AEGYO_TAIL[h.readUInt32BE(4)%AEGYO_TAIL.length];
  const base=cuteText(original,{limit:limit-[...prefix].length}).replace(/ (?:💕|🌸|✨|🩷|🎀|🐰|🍓|🌷)$/u,'');
  const extra=level==='강하게'?'💕💕':'';
  for(const out of [`${prefix}${base} ${tail}${extra}`,`${prefix}${base} ${tail}`,`${prefix}${base}`])if([...out].length<=limit)return out;
  return cuteText(original,{limit});
}
