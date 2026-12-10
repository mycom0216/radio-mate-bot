// 문서 생성 공통: 블록 모델 → DOCX(docx) + HTML → PDF(Edge). 블록: title meta toc h1 h2 p bul table img pb
//
// [이 파일은 무엇인가요?]
// 직접 실행하지 않고 docs.mjs · docs2.mjs 가 import 해서 쓰는 "문서 생성 공통 모듈"입니다. 문서 내용을 "블록 모델"(객체 배열)로 한 번만 적어 두면 이 모듈이
//   ① Word 파일(.docx, docx 라이브러리)과 ② HTML → PDF(헤드리스 Edge 의 인쇄 기능, cdp.mjs 의 Browser)를 둘 다 만들어 줍니다. 두 결과의 내용이 어긋나지 않게 하는 구조입니다.
// 블록 종류(b.t): title(제목+부제) / meta(2열 정보표) / toc(목차) / h1·h2(제목) / p(문단) / bul(글머리 목록) / table(표) / img(그림) / pb(쪽 나눔).
// 글 안의 간이 표기: **굵게**, `코드`. 길이 단위: docx 의 크기(size)는 half-point(21 = 10.5pt), 표 너비·여백은 DXA(twip, 1/20pt; 1인치 = 1440)입니다.
import {Document,Packer,Paragraph,TextRun,HeadingLevel,Table,TableRow,TableCell,WidthType,AlignmentType,BorderStyle,ShadingType,ImageRun,PageBreak,Footer,PageNumber,LevelFormat,TableLayoutType} from 'docx';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';import {dirname,resolve} from 'node:path';import {pathToFileURL} from 'node:url';
// 글꼴(맑은 고딕)과 색(# 없는 6자리 16진수 RGB): NAVY 제목색, PINK 소제목·강조색.
const FONT='Malgun Gothic',NAVY='2F3E5C',PINK='C2417C';
// png: PNG 파일 헤더에서 가로·세로 픽셀 크기를 읽습니다(16~19바이트 = 너비, 20~23바이트 = 높이, 빅엔디안). 그림을 비율에 맞춰 넣기 위해 사용하며 export 되어 다른 스크립트도 쓸 수 있습니다.
export const png=p=>{const b=readFileSync(p);return {w:b.readUInt32BE(16),h:b.readUInt32BE(20)};};
// runs: 글 한 줄을 docx 의 TextRun(같은 서식의 글 조각) 배열로 바꿉니다. 정규식으로 **굵게** 와 `코드` 조각을 나눠 각각 굵게 / Consolas 글꼴로 표시합니다. 기본 글자 크기 21(= 10.5pt).
const runs=(text,o={})=>{const out=[];for(const part of String(text).split(/(\*\*[^*]+\*\*|`[^`]+`)/)){if(!part)continue;const bold=part.startsWith('**'),code=part.startsWith('`');out.push(new TextRun({text:bold?part.slice(2,-2):code?part.slice(1,-1):part,bold:bold||o.bold,font:code?'Consolas':FONT,size:o.size||21,color:o.color}));}return out;};
// para: 문단 하나. 문단 뒤 간격(after, 기본 110 = 5.5pt), 줄 간격 300(= 1.25배; 240 이 한 줄), 정렬, 다음 문단과 같은 쪽에 두기(keepNext).
const para=(text,o={})=>new Paragraph({children:runs(text,o),spacing:{after:o.after??110,line:300},alignment:o.align,keepNext:o.keepNext});
// cell: 표의 칸 하나. w=칸 너비(DXA). head=true 면 남색 배경(흰 글씨는 runs 호출 쪽에서 지정), fill=배경색. 글 안의 줄바꿈(\n)마다 별도 문단으로 나눕니다. 칸 안쪽 여백은 위아래 50·좌우 80(DXA).
const cell=(text,w,{head,fill,bold}={})=>new TableCell({width:{size:w,type:WidthType.DXA},shading:head?{type:ShadingType.CLEAR,fill:NAVY}:fill?{type:ShadingType.CLEAR,fill}:undefined,margins:{top:50,bottom:50,left:80,right:80},children:String(text).split('\n').map(l=>new Paragraph({children:runs(l,{size:18,bold:head||bold,color:head?'FFFFFF':undefined}),spacing:{after:20}}))});
// toDocx: 블록 모델을 Word 파일로 저장합니다. W = 표의 전체 너비(DXA): 세로 9500, 가로 14400. kids = 문서 본문에 들어갈 요소들을 모으는 배열.
// 아래 반복문에서 블록 종류(b.t)별로 요소를 만들어 kids 에 추가합니다.
export async function toDocx(model,out,{title,landscape=false}={}){
 const W=landscape?14400:9500,kids=[];
 for(const b of model){
  if(b.t==='title'){kids.push(new Paragraph({children:[new TextRun({text:b.text,bold:true,size:48,font:FONT,color:NAVY})],spacing:{before:600,after:120}}),new Paragraph({children:[new TextRun({text:b.sub||'',size:24,font:FONT,color:PINK})],spacing:{after:300}}));}
  else if(b.t==='h1')kids.push(new Paragraph({heading:HeadingLevel.HEADING_1,pageBreakBefore:!!b.pb,children:[new TextRun({text:b.text,bold:true,size:32,font:FONT,color:NAVY})],spacing:{before:300,after:140}}));
  else if(b.t==='h2')kids.push(new Paragraph({heading:HeadingLevel.HEADING_2,children:[new TextRun({text:b.text,bold:true,size:25,font:FONT,color:PINK})],spacing:{before:200,after:100},keepNext:true}));
  else if(b.t==='p')kids.push(para(b.text));
  // bul: 글머리 목록(numbering 참조 'b' 는 아래 Document 설정에서 정의한 '•' 모양). toc: 제목 "목차" 뒤에 항목을 한 줄씩.
  else if(b.t==='bul')for(const i of b.items)kids.push(new Paragraph({numbering:{reference:'b',level:0},children:runs(i),spacing:{after:60,line:290}}));
  else if(b.t==='toc'){kids.push(para('**목차**',{size:26,color:NAVY}));for(const i of b.items)kids.push(para(i,{after:40}));}
  // meta(머리글 없는 2열 정보표)와 table(머리글 있는 표)을 한 가지로 처리합니다. 열 너비는 b.widths 의 비율대로 전체 너비 W 를 나눠 정수로 내림(없으면 모든 열 같은 너비).
  // 표 설정: layout FIXED(열 너비 고정), 행은 쪽 사이에서 잘리지 않음(cantSplit), 머리글 행은 쪽이 넘어가도 반복(tableHeader), 홀수 행 옅은 배경(줄무늬), meta 의 첫 열은 분홍빛 배경·굵게. b.cap 이 있으면 표 위에 굵은 캡션.
  else if(b.t==='meta'||b.t==='table'){const head=b.t==='meta'?null:b.head,rows=b.rows,n=(head||rows[0]).length,ws=b.widths||Array(n).fill(1),sum=ws.reduce((a,c)=>a+c,0),cw=ws.map(x=>Math.floor(W*x/sum));
   if(b.cap)kids.push(para('**'+b.cap+'**',{size:19,after:60,keepNext:true}));
   kids.push(new Table({width:{size:W,type:WidthType.DXA},columnWidths:cw,layout:TableLayoutType.FIXED,borders:{top:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'},bottom:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'},left:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'},right:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'},insideHorizontal:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'},insideVertical:{style:BorderStyle.SINGLE,size:4,color:'D1D5DB'}},rows:[...(head?[new TableRow({tableHeader:true,children:head.map((h,i)=>cell(h,cw[i],{head:true}))})]:[]),...rows.map((r,ri)=>new TableRow({cantSplit:true,children:r.map((c,i)=>cell(c,cw[i],{fill:b.t==='meta'&&i===0?'F3E8F0':ri%2&&head?'FAF6F9':undefined,bold:b.t==='meta'&&i===0}))}))]}));kids.push(para('',{after:80}));}
  // img: 그림 삽입. 너비는 b.w(기본 600)이되 최대 610(세로 문서)/900(가로 문서)로 제한하고, 원본 비율대로 높이를 계산합니다. 높이가 한 쪽 한도(세로 760 / 가로 560)를 넘으면 그만큼 비율을 줄여 쪽 밖으로 나가지 않게 합니다. 가운데 정렬, alt 텍스트는 캡션.
  else if(b.t==='img'){const s=png(b.path),w=Math.min(b.w||600,landscape?900:610),h=Math.round(s.h*w/s.w),mh=landscape?560:760,k=h>mh?mh/h:1;kids.push(new Paragraph({alignment:AlignmentType.CENTER,keepNext:true,children:[new ImageRun({type:'png',data:readFileSync(b.path),transformation:{width:Math.round(w*k),height:Math.round(h*k)},altText:{title:b.cap||'그림',description:b.cap||'그림',name:'img'}})],spacing:{before:80,after:60}}));if(b.cap)kids.push(para(b.cap,{size:18,align:AlignmentType.CENTER,color:'6B7280'}));}
  else if(b.t==='pb')kids.push(new Paragraph({children:[new PageBreak()]}));
 }
 // Word 문서 조립: 기본 글꼴, 글머리 기호 정의, 용지 설정(A4 = 11906 x 16838 DXA, 여백 1100 등, 가로 문서는 orientation:'landscape'), 바닥글("라디오메이트 · 제목 · 현재쪽 / 전체쪽")을 지정하고 본문(kids)을 넣습니다.
 const doc=new Document({title,creator:'라디오메이트',styles:{default:{document:{run:{font:FONT,size:21}}}},numbering:{config:[{reference:'b',levels:[{level:0,format:LevelFormat.BULLET,text:'•',alignment:AlignmentType.LEFT,style:{paragraph:{indent:{left:500,hanging:250}}}}]}]},sections:[{properties:{page:{size:{width:11906,height:16838,orientation:landscape?'landscape':'portrait'},margin:{top:1100,bottom:1100,left:landscape?1000:1200,right:landscape?1000:1200}}},footers:{default:new Footer({children:[new Paragraph({alignment:AlignmentType.CENTER,children:[new TextRun({text:`라디오메이트 · ${title} · `,size:16,font:FONT,color:'888888'}),new TextRun({children:[PageNumber.CURRENT],size:16,color:'888888'}),new TextRun({text:' / ',size:16,color:'888888'}),new TextRun({children:[PageNumber.TOTAL_PAGES],size:16,color:'888888'})]})]})},children:kids}]});
 // 저장 폴더를 만들고(이미 있어도 오류 없음) .docx 이진 데이터를 파일로 씁니다.
 mkdirSync(dirname(out),{recursive:true});writeFileSync(out,await Packer.toBuffer(doc));
}
// esc: HTML 특수문자 & < > 를 안전하게 바꿉니다. il: 글 안의 **굵게** 를 <b>, `코드` 를 <code> 로 바꾼 HTML 조각(먼저 esc 한 뒤 변환하므로 글이 태그로 해석되지 않음).
const esc=s=>String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
const il=s=>esc(s).replace(/\*\*([^*]+)\*\*/g,'<b>$1</b>').replace(/`([^`]+)`/g,'<code>$1</code>');
// toHtml: 같은 블록 모델을 HTML 문서 문자열로 만듭니다(PDF 로 인쇄할 원본). 블록 종류별로 태그를 만들고(h1 블록 → <h2>, h2 블록 → <h3> 로 한 단계씩 낮춤: 문서 제목이 <h1>), 마지막 return 에서 인쇄용 CSS 와 합칩니다.
// 아래 CSS 의 핵심: @page = A4 용지(가로/세로)·여백 16mm x 15mm, break-after:avoid = 제목만 쪽 끝에 남지 않게, break-before:page = 쪽 나눔, tr/figure 의 break-inside:avoid = 표 행·그림이 쪽 사이에서 잘리지 않게.
export function toHtml(model,{title,landscape=false}){
 const o=model.map(b=>{
  if(b.t==='title')return `<h1 class=t>${esc(b.text)}</h1><div class=st>${esc(b.sub||'')}</div>`;
  if(b.t==='h1')return `<h2 ${b.pb?'class=pb':''}>${esc(b.text)}</h2>`;if(b.t==='h2')return `<h3>${esc(b.text)}</h3>`;
  if(b.t==='p')return b.text.split('\n').map(x=>`<p>${il(x)}</p>`).join('');if(b.t==='bul')return `<ul>${b.items.map(i=>`<li>${il(i)}</li>`).join('')}</ul>`;
  if(b.t==='toc')return `<div class=toc><b>목차</b>${b.items.map(i=>`<div>${il(i)}</div>`).join('')}</div>`;
  if(b.t==='meta')return `<table class=m>${b.rows.map(r=>`<tr><th>${il(r[0])}</th><td>${il(r[1])}</td></tr>`).join('')}</table>`;
  if(b.t==='table'){const ws=b.widths||b.head.map(()=>1),s=ws.reduce((a,c)=>a+c,0);return (b.cap?`<div class=cap>${il(b.cap)}</div>`:'')+`<table><colgroup>${ws.map(w=>`<col style="width:${(100*w/s).toFixed(1)}%">`).join('')}</colgroup><thead><tr>${b.head.map(h=>`<th>${il(h)}</th>`).join('')}</tr></thead><tbody>${b.rows.map(r=>`<tr>${r.map(c=>`<td>${il(c).replace(/\n/g,'<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table>`;}
  // 그림: 파일 경로를 file:// 주소로 바꿔 넣고(브라우저가 로컬 파일을 열 수 있게), 한 쪽을 넘지 않도록 최대 높이(가로 문서 118mm / 세로 230mm)를 제한합니다.
  if(b.t==='img')return `<figure><img src="${pathToFileURL(resolve(b.path)).href}" style="max-width:${landscape?'100%':'100%'};max-height:${landscape?'118mm':'230mm'}"><figcaption>${esc(b.cap||'')}</figcaption></figure>`;
  if(b.t==='pb')return '<div class=pb></div>';return '';}).join('\n');
 return `<!doctype html><meta charset=utf-8><title>${esc(title)}</title><style>@page{size:A4 ${landscape?'landscape':'portrait'};margin:16mm 15mm}body{font-family:'Malgun Gothic',sans-serif;font-size:10.5pt;line-height:1.55;color:#1F2937}h1.t{color:#2F3E5C;font-size:26pt;margin:30mm 0 4mm}.st{color:#C2417C;font-size:13pt;margin-bottom:10mm}h2{color:#2F3E5C;font-size:16pt;margin:8mm 0 3mm;break-after:avoid}h2.pb,.pb{break-before:page}h3{color:#C2417C;font-size:12.5pt;margin:5mm 0 2mm;break-after:avoid}table{border-collapse:collapse;width:100%;margin:2mm 0 4mm;font-size:9pt;table-layout:fixed}th{background:#2F3E5C;color:#fff;text-align:left}td,th{border:1px solid #D1D5DB;padding:1.5mm 2mm;vertical-align:top;overflow-wrap:anywhere}tr{break-inside:avoid}tbody tr:nth-child(even){background:#FAF6F9}table.m th{background:#F3E8F0;color:#1F2937;width:28%}.cap{font-weight:700;font-size:9.5pt;margin-top:3mm}code{font-family:Consolas,monospace;background:#F3F4F6;padding:0 1mm}figure{margin:3mm 0;text-align:center;break-inside:avoid}figcaption{font-size:9pt;color:#6B7280}.toc div{padding:.4mm 0}</style><body>${o}</body>`;}
// htmlToPdf: 이 파일 안에서도, 이 폴더의 다른 스크립트에서도 호출되지 않는 것으로 보입니다. 본문은 html(경로 문자열)의 .model 을 읽는데 문자열에는 그런 속성이 없어 호출하면 제대로 동작하지 않을 것으로 보이는, 사용되지 않는 코드입니다. 실제 PDF 변환은 아래 buildDoc 이 합니다.
export async function htmlToPdf(b,html,pdf,{title,landscape=false}){writeFileSync(html,toHtml(html.model,{title,landscape}));}
// buildDoc: 한 문서의 모든 산출물을 만듭니다. out 은 확장자 없는 출력 경로. ① out.docx 저장 ② 같은 폴더에 _pdf_<이름>.html 을 쓰고(임시 파일; verify.mjs 가 나중에 지움)
// ③ 브라우저로 열어 웹 글꼴 로딩이 끝나길 기다린 뒤 Page.printToPDF 로 PDF 를 만들어 PDF/<이름>.pdf 로 저장(배경색 인쇄, CSS 의 @page 크기 사용, 바닥글은 "라디오메이트 · 제목 · 쪽 / 전체쪽" 템플릿)
// ④ {pdf 경로, 쪽수, html 경로}를 돌려줍니다. 쪽수는 PDF 바이트에서 "/Type /Page"(페이지 객체) 표지를 세어 얻는 간이 방식입니다(/Pages 는 제외).
export async function buildDoc(browser,{model,title,out,landscape=false}){
 await toDocx(model,out+'.docx',{title,landscape});const html=out.replace(/([^/\\]+)$/,'_pdf_$1')+'.html';writeFileSync(html,toHtml(model,{title,landscape}));
 await browser.go(pathToFileURL(html).href,700);await browser.eval('document.fonts.ready.then(()=>1)');
 const {data}=await browser.send('Page.printToPDF',{printBackground:true,preferCSSPageSize:true,displayHeaderFooter:true,headerTemplate:'<div></div>',footerTemplate:`<div style="font-size:8px;width:100%;text-align:center;color:#888;font-family:'Malgun Gothic'">라디오메이트 · ${esc(title)} · <span class="pageNumber"></span> / <span class="totalPages"></span></div>`});
 const pdf=out.replace(/([^/\\]+)$/,'PDF/$1')+'.pdf';mkdirSync(dirname(pdf),{recursive:true});const buf=Buffer.from(data,'base64');writeFileSync(pdf,buf);
 return {pdf,pages:(buf.toString('latin1').match(/\/Type\s*\/Page[^s]/g)||[]).length,html};}
