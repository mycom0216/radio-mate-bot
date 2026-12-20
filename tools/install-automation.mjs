// [이 파일은 무엇인가요?]
// 윈도우 전용 "자동 실행 등록/해제" 도구입니다. 로그인할 때(그리고 5분마다 감시용으로) tools/managed-runtime.mjs 를 자동으로 띄우도록
// 윈도우 "작업 스케줄러"에 작업(RadioMate-Automation)을 등록하고, 그것이 안 되면 "시작프로그램 폴더"에 바로가기를 만듭니다.
// 실행: `node tools/install-automation.mjs`(등록) / `node tools/install-automation.mjs remove`(해제). 사람이 직접 한 번 실행하는 설치 도구입니다.
// 주의(부작용): 실제로 PowerShell 을 실행해 시스템 설정(예약 작업·시작프로그램 바로가기)을 바꾸고, 자동 실행 설정 파일(automation.json)의 enabled 값을 씁니다.
import {execFileSync} from 'node:child_process';import {dirname,join,resolve} from 'node:path';import {fileURLToPath} from 'node:url';import {readFileSync,writeFileSync} from 'node:fs';import {prepareState,clearsExportMark,clearExportMark} from './runtime-policy.mjs';
// root: 이 파일(tools/) 의 상위 폴더 = 프로젝트 루트. runtime: 자동 실행할 대상 스크립트(managed-runtime.mjs). configFile: 상태 폴더 안의 automation.json
// (상태 폴더 위치는 runtime-policy.mjs 의 prepareState 가 정합니다). remove: 실행 인자에 'remove' 가 있으면 true → 해제 모드.
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),runtime=join(root,'tools','managed-runtime.mjs'),configFile=join(prepareState(root),'automation.json'),remove=process.argv.includes('remove');
if(process.platform!=='win32')throw Error('Windows 전용 설치 도구입니다.');
// 설정 파일을 읽어 enabled 를 (해제 모드가 아니면 true, 해제 모드면 false)로 바꿔 다시 씁니다. mode 0o600 = 소유자만 읽기·쓰기(유닉스식 권한; 윈도우에서는 효과가 제한적일 수 있음).
// 설정 파일이 없으면 readFileSync 가 오류를 내며 종료합니다.
const config=JSON.parse(readFileSync(configFile,'utf8'));config.enabled=!remove;writeFileSync(configFile,JSON.stringify(config,null,2),{mode:0o600});
// 서버 이전 도구가 남긴 "내보내기 진행 중" 표시는, 사용자가 여기서 자동 실행을 직접 켜거나 끄면 지웁니다(그 결정이 우선). 자세한 기준은 runtime-policy.mjs 의 clearsExportMark.
if(clearsExportMark(remove))clearExportMark(dirname(configFile));
// quote: 값을 PowerShell 의 작은따옴표 문자열로 감쌉니다('→'' 로 이스케이프). 경로에 작은따옴표가 있어도 스크립트가 깨지지 않게 하는 용도입니다.
const quote=value=>"'"+String(value).replaceAll("'","''")+"'";
// 작업은 "관리자가 없으면 콘솔 없이 띄우고 끝나는" 짧은 실행기만 돌립니다(관리자는 분리된 프로세스). conhost --headless는 창이 깜빡이지 않게 합니다.
const argumentsText=`--headless "${process.execPath}" "${runtime}"`;
// 아래 script 는 PowerShell 에 넘길 "문자열 코드"(String.raw 템플릿 리터럴)입니다. 이 안에는 주석을 넣으면 PowerShell 로 그대로 전달되므로, 설명은 여기 바깥에 모았습니다.
//  - 해제 모드(remove): 이 폴더(runtime 경로가 인자에 들어 있는 것)의 예약 작업이면 중지·삭제, 시작프로그램 바로가기도 이 폴더 것이면 삭제 → 'AUTOMATION_DISABLED'
//  - 등록 모드: 같은 이름의 작업이 "다른 체크아웃(다른 폴더)"의 것이면 덮어쓰지 않고 오류. 아니면 현재 사용자 로그온 시 + 1분 뒤부터 5분마다(10년간) 반복되는 감시 트리거로
//    작업을 등록하고 즉시 시작 → 'SCHEDULED_TASK_ENABLED'. 권한은 일반 사용자(RunLevel Limited, 관리자 아님), 배터리에서도 실행, 시간 제한 없음, 이미 실행 중이면 새로 시작 안 함(IgnoreNew), 실패 시 1분 간격 최대 999회 재시작.
//  - 예약 작업 등록이 실패하면(catch): 시작프로그램 폴더에 바로가기(.lnk)를 만들고(다른 체크아웃의 바로가기면 오류) 숨김 창으로 즉시 실행 → 'USER_STARTUP_ENABLED'
// 마지막에 이 세 결과 문자열 중 하나가 출력에 있는지 확인하는 것으로 성공을 판단합니다(30000ms=30초 제한).
const script=String.raw`$ErrorActionPreference='Stop'
$taskName='RadioMate-Automation'
$root=${quote(root)}
$runtime=${quote(runtime)}
$arguments=${quote(argumentsText)}
$launcher=Join-Path $env:WINDIR 'System32\conhost.exe'
$startupFile=Join-Path ([Environment]::GetFolderPath('Startup')) 'RadioMate-Automation.lnk'
if (${remove?'$true':'$false'}) {
 $task=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($task -and (($task.Actions | Select-Object -First 1).Arguments.Contains($runtime))){Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue;Unregister-ScheduledTask -TaskName $taskName -Confirm:$false}
 if(Test-Path -LiteralPath $startupFile){$shell=New-Object -ComObject WScript.Shell;$shortcut=$shell.CreateShortcut($startupFile);if($shortcut.Arguments.Contains($runtime)){Remove-Item -LiteralPath $startupFile}}
 Write-Output 'AUTOMATION_DISABLED'
 exit 0
}
try {
 $existing=Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
 if($existing -and -not (($existing.Actions | Select-Object -First 1).Arguments.Contains($runtime))){throw 'Task name belongs to another checkout'}
 $user=[Security.Principal.WindowsIdentity]::GetCurrent().Name
 $action=New-ScheduledTaskAction -Execute $launcher -Argument $arguments -WorkingDirectory $root
 $logon=New-ScheduledTaskTrigger -AtLogOn -User $user
 $watchdog=New-ScheduledTaskTrigger -Once -At ((Get-Date).AddMinutes(1)) -RepetitionInterval (New-TimeSpan -Minutes 5) -RepetitionDuration (New-TimeSpan -Days 3650)
 $trigger=@($logon,$watchdog)
 $principal=New-ScheduledTaskPrincipal -UserId $user -LogonType Interactive -RunLevel Limited
 $settings=New-ScheduledTaskSettingsSet -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1)
 Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal -Settings $settings -Force | Out-Null
 Start-ScheduledTask -TaskName $taskName
 Write-Output 'SCHEDULED_TASK_ENABLED'
}catch {
 $shell=New-Object -ComObject WScript.Shell
 if(Test-Path -LiteralPath $startupFile){$old=$shell.CreateShortcut($startupFile);if(-not $old.Arguments.Contains($runtime)){throw 'Startup shortcut belongs to another checkout'}}
 $shortcut=$shell.CreateShortcut($startupFile);$shortcut.TargetPath=$launcher;$shortcut.Arguments=$arguments;$shortcut.WorkingDirectory=$root;$shortcut.WindowStyle=7;$shortcut.Description='RadioMate automatic recovery';$shortcut.Save()
 Start-Process -FilePath $launcher -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden
 Write-Output 'USER_STARTUP_ENABLED'
}`;
// PowerShell 실행: -NoProfile(사용자 프로필 스크립트 무시), -NonInteractive(질문 없이 실행), windowsHide(창 숨김). 출력에 기대한 결과 문자열이 없으면 오류로 종료합니다.
const output=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-Command',script],{encoding:'utf8',windowsHide:true,timeout:30000});if(!/AUTOMATION_DISABLED|SCHEDULED_TASK_ENABLED|USER_STARTUP_ENABLED/.test(output))throw Error('자동 실행 등록 결과를 확인하지 못했습니다.');console.log(output.trim());
