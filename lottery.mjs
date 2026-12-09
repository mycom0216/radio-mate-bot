// ==============================================================================
// lottery.mjs : 복권(!복권) 당첨 계산 엔진 - 순수 계산 모듈
// ==============================================================================
// 복권 1장 = "1~9 중 3개를 고른 두 묶음의 일치 개수"를 비교하는 것과 같은 확률 구조입니다.
//   경우의 수 84가지(동일 확률): 0개 일치(꽝) 20 / 1개 일치(3등) 45 / 2개 일치(2등) 18 / 3개 일치(1등) 1
//   => 1등 확률 1/84, 2등 18/84, 3등 45/84, 꽝 20/84.
// 이 파일은 "복권 N장을 한꺼번에 쓰면 등수별로 몇 번 당첨인가"를 계산합니다.
//   - 1000장 이하: 장마다 실제로 난수를 굴림(lotterySummary)
//   - 그 이상: 이항분포 표본추출로 한 번에 계산(aggregateLottery) -> 수조 장이어도 순식간
// 상태(r) 는 직접 건드리지 않고, 보상 표는 설정(s: r.settings)의 lottery*Exp / lottery*Pt 값에서 만듭니다.
// 호출 위치: core.mjs 의 !복권 처리(drawLottery, lotteryRewardTable, lotteryPrize, LOTTERY_RANKS).
// counts 배열 규칙: 인덱스 = 맞힌 개수 -> [꽝, 3등, 2등, 1등] 의 당첨 횟수.
// 예전에는 1만 장이 넘으면 비동기로 나눠 추첨했지만, 합산(이항 분포 표본추출) 방식은 복권이 몇 장이든 0.1ms 안에 같은 확률 분포로 계산되므로
// 이제 어디서든 바로(동기) 추첨합니다. LOTTERY_CHUNK는 "큰 수량"을 가리키는 값으로 시험에서만 씁니다.
// (옛 분할 추첨 크기. 지금은 시험에서 "큰 수량" 기준으로만 사용)
export const LOTTERY_CHUNK=10000;
// 이 수량까지는 한 장씩 실제로 추첨(0.7ms 안팎)하고, 넘으면 합산 방식으로 한 번에 계산합니다.
// 1000장까지는 정확히 한 장씩 굴리고, 넘으면 합산 방식.
export const LOTTERY_EXACT_MAX=1000;
// (영문 원문) 1..9 에서 3개씩 독립 선택한 두 묶음 비교는 84가지 동일 확률 경우로, 꽝 20 / 1개 45 / 2개 18 / 3개 1.
// Two independent 3-number selections from 1..9 have 84 equiprobable
// comparisons: 20 miss, 45 one-match, 18 two-match and 1 three-match.
// 난수 roll(0~83)을 등수로 바꿔 counts 에 +1. 0 -> 3개 일치(1가지), 1~18 -> 2개(18가지), 19~63 -> 1개(45가지), 64~83 -> 꽝(20가지).
export function addLotteryOutcome(counts,roll){counts[roll===0?3:roll<=18?2:roll<=63?1:0]++;}
// 복권 count장을 장마다 굴려 [꽝,3등,2등,1등] 횟수 반환. int(a,b)는 양끝 포함 난수.
export function lotterySummary(count,int){const counts=[0,0,0,0];for(let i=0;i<count;i++)addLotteryOutcome(counts,int(0,83));return counts;}
// (영문 원문) 수조 번의 개별 추첨 대신 범주별 횟수를 표본추출. 재귀적 이항 표본추출(베타 순서통계량): Devroye 1986, p.537.
// Sample category counts instead of running trillions of individual draws.
// Recursive binomial sampling via beta order statistics: Devroye (1986), p.537.
// https://www.cs.fsu.edu/~mascagni/Devroye.pdf
// Gamma sampler: Marsaglia & Tsang (2000), doi:10.1145/358407.358414.
// 감마분포 표본추출(Marsaglia-Tsang 방법). 이항분포용 베타 난수를 만드는 재료입니다. 최대 128번 시도 후 실패하면 Error(이때 복권은 차감되지 않음).
function gamma(shape,random){
  const d=shape-1/3,c=1/Math.sqrt(9*d);
  for(let attempt=0;attempt<128;attempt++){
    const x=Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random()),w=c*x;
    if(w<=-1)continue;
    const v=(1+w)**3,u=random();
    const correction=3*(Math.log1p(w)-w)-3*w*w-w*w*w;
    if(u<1-.0331*x**4||Math.log(u)<.5*x*x+d*correction)return d*v;
  }
  throw Error('추첨 난수 생성에 실패했습니다. 복권은 차감하지 않았습니다.');
}
// 이항분포 Binomial(n,p) 표본 1개. n*p 가 작으면(<16) 기하분포 건너뛰기로 직접 세고, 크면 베타 분할로 문제를 반으로 줄여 가며 계산(최대 128단계).
//  p>0.5 이면 1-p 로 뒤집고 부호(sign)를 바꿔 "성공/실패"를 맞바꿉니다.
export function binomial(n,p,random){
  let result=0,sign=1;
  for(let step=0;step<128;step++){
    if(p>.5){result+=sign*n;sign=-sign;p=1-p;}
    if(n===0||p<=0)return result;
    if(n*p<16){
      const logFailure=Math.log1p(-p);let position=0,successes=0;
      while(true){position+=Math.floor(Math.log(random())/logFailure)+1;if(position>n)return result+sign*successes;successes++;}
    }
    const pivot=Math.floor((n+1)*p),a=gamma(pivot,random),b=gamma(n-pivot+1,random),y=a/(a+b);
    if(y<=p){result+=sign*pivot;n-=pivot;p=(p-y)/(1-y);}
    else{n=pivot-1;p/=y;}
  }
  throw Error('추첨 계산에 실패했습니다. 복권은 차감하지 않았습니다.');
}
// 대량 추첨: 꽝->3등->2등 순서로 이항 표본을 뽑고 나머지는 1등으로 확정(합이 정확히 count 가 되도록).
// random() 은 int 두 번(26비트 x 2 = 52비트)으로 만든 (0,1) 균등 난수. 4503599627370496 = 2^52.
// 가중치 [20,45,18,1]/84 는 위 확률표와 같습니다.
export function aggregateLottery(count,int){
  const random=()=>(int(0,67108863)*67108864+int(0,67108863)+.5)/4503599627370496;
  const counts=[0,0,0,0],weights=[20,45,18,1];let remaining=count,total=84;
  for(let i=0;i<3;i++){counts[i]=binomial(remaining,weights[i]/total,random);remaining-=counts[i];total-=weights[i];}
  counts[3]=remaining;return counts;
}
// 통합 진입점. 장수에 따라 방식을 고르며 동기 함수(비동기 불필요).
// 복권 count장의 등수별 당첨 횟수 [꽝,3등,2등,1등]를 바로 돌려줍니다. 비동기가 필요 없습니다.
export function drawLottery(count,int){return count>LOTTERY_EXACT_MAX?aggregateLottery(count,int):lotterySummary(count,int);}
// LOTTERY_RANKS[맞힌 개수] -> 이름. 3개 일치 1등, 2개 2등, 1개 3등, 0개 꽝.
// 복권 등수: 숫자 3개 중 맞힌 개수가 3개면 1등, 2개면 2등, 1개면 3등, 0개면 꽝입니다. (배열 번호 = 맞힌 개수)
export const LOTTERY_RANKS=['꽝','3등','2등','1등'];
// 보상 표: 인덱스=맞힌 개수. 꽝은 0, 3등~1등은 설정값(lotteryThirdExp 등)을 그대로 씁니다.
// 설정(s)에 저장된 등수별 EXP·PT 보상을 '맞힌 개수'로 찾을 수 있는 표로 바꿉니다.
export const lotteryRewardTable=s=>[
  {exp:0,pt:0},
  {exp:s.lotteryThirdExp,pt:s.lotteryThirdPt},
  {exp:s.lotterySecondExp,pt:s.lotterySecondPt},
  {exp:s.lotteryFirstExp,pt:s.lotteryFirstPt},
];
// 총 EXP·PT = sum(당첨 횟수[등수] x 등수별 보상). 꽝(0)은 계산에서 제외. 예) 3등 10번(EXP 5), 1등 1번(EXP 100) -> EXP 150.
// 등수별 당첨 횟수(counts)에 보상 표를 곱해 총 EXP와 PT를 계산합니다.
export function lotteryPrize(counts,table){
  let exp=0,pt=0;
  for(let matches=1;matches<=3;matches++){exp+=counts[matches]*table[matches].exp;pt+=counts[matches]*table[matches].pt;}
  return {exp,pt};
}
