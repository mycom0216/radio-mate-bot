// ==============================================================================
// source-viewer.mjs : 봇 소스코드를 "읽기 전용"으로 웹에 보여 주기 위한 목록·읽기 모듈
// ==============================================================================
// 이 파일이 하는 일
//   방송 화면에서 봇이 어떤 코드로 돌아가는지 청취자에게 보여 주는 페이지(/source)가 쓰는 데이터를 만들어요.
//     · list()  : 보여 줄 수 있는 파일 목록(경로·크기·줄 수·묶음)
//     · read(p) : 목록에 있는 파일 하나의 글자(텍스트)
//   서버(server.mjs)가 이 모듈을 불러 `/api/source/tree`, `/api/source/file` 두 주소로 내보내요.
//
// 안전 원칙 (이 모듈에서 가장 중요한 부분)
//   소스는 GitHub 에 이미 공개돼 있지만, 운영 PC 폴더에는 "공개하면 안 되는 파일"(.env, 토큰·키, DB 등)이 같이 있어요.
//   그래서 "보여도 되는 것만 골라내는" 5중 방어를 둡니다.
//     0) git 추적 파일만: `git ls-files`(저장소에 올라간 파일 목록)에 있는 파일만 후보예요. 운영 PC 에만 있는 파일
//        (.gitignore 로 빠진 설정·데이터·메모 등)은 애초에 후보가 아니라서 실수로도 보이지 않아요. git 을 못 쓰면 "아무것도 안 보여 줌"(안전 쪽으로 실패).
//     1) 확장자 허용 목록: 코드·문서 확장자(.mjs .js .css .html .md .json .py …)만 후보로 봐요(그 밖의 파일은 아예 안 봄).
//     2) 폴더 제외 목록: node_modules · .git · data · output · tmp 같은 폴더는 안으로 들어가지도 않아요.
//     3) 이름 차단 규칙: 파일 이름에 env·secret·credential·password·.pem·.key·.db·temporary 가 들어가면 제외해요.
//     4) 내용 검사: 파일 안에 비밀값처럼 생긴 글자(API 키·개인 키·토큰 모양)가 있으면 그 파일은 통째로 제외해요.
//   read() 는 "목록에 있는 경로만" 읽어요. 사용자가 `../../data/x` 같은 경로를 넣어도 목록에 없으면 거절하니
//   경로 조작(path traversal) 공격이 통하지 않아요. 그래서 파일 시스템을 직접 열 때도 항상 목록과 대조합니다.
//
// 성능: 폴더를 매번 훑으면 느리니 결과를 60초 동안 기억(캐시)해요. 시계(now)는 바깥에서 받아 테스트가 쉬워요.

import {readFileSync,statSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,extname,sep} from 'node:path';

/** 보여 줄 수 있는 파일 확장자(소문자). 이 밖의 확장자(이미지·PDF·압축 파일 등)는 후보에서 빠져요. */
export const ALLOWED_EXT=new Set(['.mjs','.js','.css','.html','.md','.json','.py','.yml','.yaml','.txt','.ps1','.bat','.sh']);
/** 안으로 들어가지 않는 폴더 이름. 설치된 패키지·버전 기록·실행 중 데이터·결과물은 소스가 아니라서 제외해요. */
export const SKIP_DIRS=new Set(['node_modules','.git','data','output','tmp','__pycache__','deliverables','.github']);
/**
 * 이름만으로 제외하는 규칙(정규식). env/secret/credential/password 가 들어간 파일, 인증서·키·DB 확장자, temporary 설정 파일.
 *  - `.env.example` 같은 예시 파일도 이름에 env 가 있어 함께 제외해요(안전 쪽으로 넉넉히 막는 선택).
 *  - i 플래그는 대소문자를 구분하지 않는다는 뜻이에요.
 */
export const DENY_NAME=/(?:\.env|secret|credential|password|passwd|temporary|\.pem$|\.key$|\.sqlite|\.db$|id_rsa)/i;
/**
 * 내용에서 비밀값처럼 보이는 모양. 하나라도 걸리면 그 파일은 목록에서 빠져요.
 *  - sk-…           : OpenAI 등 API 키 모양          - ghp_/gho_/github_pat_ : GitHub 토큰
 *  - AKIA…          : AWS 접근 키                   - xox?-… : Slack 토큰
 *  - BEGIN … PRIVATE KEY : 개인 키 파일 본문         - KEY/SECRET/TOKEN/PASSWORD = "긴 글자" : 코드에 박아 둔 비밀값
 *  테스트 파일이 쓰는 가짜 값(예: 'x'.repeat(32))은 글자가 직접 적혀 있지 않아 걸리지 않아요.
 */
export const SECRET_PATTERNS=[
  /sk-[A-Za-z0-9_-]{20,}/,
  /gh[pousr]_[A-Za-z0-9]{20,}/,/github_pat_[A-Za-z0-9_]{20,}/,
  /AKIA[0-9A-Z]{16}/,
  /xox[baprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(?:SECRET|TOKEN|API_?KEY|PASSWORD|PASSWD)\s*[:=]\s*['"][A-Za-z0-9+/_=-]{24,}['"]/i,
];
/** 파일 하나의 최대 크기(바이트). 이보다 크면(생성된 큰 파일 등) 보여 주지 않아요. 400KB. */
export const MAX_FILE_BYTES=400*1024;
/** 목록을 기억해 두는 시간(밀리초). 60초. */
export const CACHE_MS=60000;
/** 폴더를 몇 단계까지 허용할지(경로의 `/` 개수). 너무 깊은 곳의 파일은 보여 주지 않아요. */
const MAX_DEPTH=4;

/**
 * 기본 "추적 파일 목록" 함수: `git ls-files -z` 로 저장소에 올라간 파일 경로를 받아요.
 *  - -z 는 파일 이름을 줄바꿈 대신 \0(널 문자)로 구분해서, 이름에 공백·한글이 있어도 안전하게 나눠요.
 *  - execFileSync 는 셸을 거치지 않고 git 을 직접 실행해요(명령어 끼워 넣기 공격 방지). 5초 안에 못 끝내면 중단해요.
 *  - git 이 없거나 저장소가 아니면 빈 배열 → 목록이 비어요(공개하면 안 되는 파일을 실수로 보여 주지 않는 안전한 실패).
 */
export function gitTrackedFiles(root){
  try{return execFileSync('git',['ls-files','-z'],{cwd:root,encoding:'utf8',timeout:5000,maxBuffer:8*1024*1024}).split('\0').filter(Boolean);}
  catch{return [];}
}

/** 내용에 비밀값 모양이 있는지. */
export const hasSecret=text=>SECRET_PATTERNS.some(rx=>rx.test(text));

/**
 * 파일 경로를 화면에서 묶어 보여 줄 "묶음 이름"으로 바꿔요.
 *  - 맨 위 파일은 '핵심 코드', public/ 은 '화면(public)', test/ 는 '테스트', docs/ 는 '문서', 그 밖의 폴더는 폴더 이름이에요.
 */
export function groupOf(path){
  const first=path.split('/')[0];
  if(!path.includes('/'))return /\.md$/i.test(path)?'문서':'핵심 코드';
  return {public:'화면(public)',test:'테스트',docs:'문서',tools:'도구',extensions:'브라우저 확장',deploy:'배포'}[first]||first;
}

export class SourceViewer{
  /**
   * root : 프로젝트 폴더(이 폴더 안만 봐요). now : 현재 시각(ms)을 돌려주는 함수(테스트에서 바꿔 끼움).
   * tracked : root 안의 "공개된(추적되는) 파일 경로" 목록을 돌려주는 함수. 기본은 git ls-files. 테스트에서는 가짜 목록을 넣어요.
   */
  constructor({root,now=()=>Date.now(),tracked=gitTrackedFiles}){this.root=root;this.now=now;this.tracked=tracked;this.cache=null;}

  /** 추적되는 파일 중 규칙 1~4 를 모두 통과한 것만 목록으로 만들어요. */
  #scan(){
    const out=[];
    for(const relPath of this.tracked(this.root)){
      const parts=relPath.split('/'),name=parts.at(-1);
      // 폴더 단계가 너무 깊거나, 숨김 폴더/파일(.github 등)이거나, 제외 폴더(node_modules, data …)가 경로에 들어 있으면 건너뛰어요.
      if(parts.length-1>MAX_DEPTH||parts.some(part=>part.startsWith('.')||SKIP_DIRS.has(part)&&part!==name))continue;
      if(!ALLOWED_EXT.has(extname(name).toLowerCase())||DENY_NAME.test(name))continue;
      const abs=join(this.root,...parts);
      let size;try{const stat=statSync(abs);if(!stat.isFile())continue;size=stat.size;}catch{continue;}   // 지워졌거나 읽을 수 없으면 건너뜀
      if(size>MAX_FILE_BYTES)continue;
      let text;try{text=readFileSync(abs,'utf8');}catch{continue;}
      if(hasSecret(text))continue;                                                   // 4) 내용 검사
      out.push({path:relPath,size,lines:text.split('\n').length,group:groupOf(relPath)});
    }
    // 보기 좋게: 핵심 코드 → 화면 → 나머지 순서로, 같은 묶음 안에서는 이름순.
    const rank=g=>g==='핵심 코드'?0:g==='화면(public)'?1:2;
    return out.sort((x,y)=>rank(x.group)-rank(y.group)||x.group.localeCompare(y.group)||x.path.localeCompare(y.path));
  }

  /** 보여 줄 수 있는 파일 목록(60초 캐시). 반환: {files:[{path,size,lines,group}], totalFiles, totalLines}. */
  list(){
    const now=this.now();
    if(!this.cache||now-this.cache.at>=CACHE_MS){
      const files=this.#scan();
      this.cache={at:now,files,paths:new Set(files.map(f=>f.path))};
    }
    const {files}=this.cache;
    return {files,totalFiles:files.length,totalLines:files.reduce((sum,f)=>sum+f.lines,0)};
  }

  /**
   * 파일 하나를 읽어요. 목록에 없는 경로는 null(= 서버가 404). 항상 목록과 대조하므로 `../` 같은 경로 조작이 통하지 않아요.
   *  - 반환: {path, text, lines} 또는 null.
   */
  read(path){
    this.list();
    const clean=String(path??'');
    if(!clean||clean.includes('\0')||clean.includes('\\')||clean.startsWith('/')||!this.cache.paths.has(clean))return null;
    const abs=join(this.root,...clean.split('/'));
    // 한 번 더 확인: 합쳐진 실제 경로가 root 폴더 안에 있어야 해요(이중 안전장치).
    if(!abs.startsWith(this.root+sep))return null;
    let text;try{text=readFileSync(abs,'utf8');}catch{return null;}
    if(hasSecret(text))return null;                                                    // 읽는 순간에도 다시 검사(목록 캐시 이후 파일이 바뀐 경우 대비)
    return {path:clean,text,lines:text.split('\n').length};
  }
}
