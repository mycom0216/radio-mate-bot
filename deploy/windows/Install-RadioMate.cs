// Windows 10/11, .NET Framework 4.8. 설정 변경과 별도 런타임 설치 없이 동작한다.
// csc.exe로 빌드하기 위해 Windows 기본 컴파일러가 지원하는 C# 문법만 사용한다.
using System;
using System.Diagnostics;
using System.IO;
using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;

internal static class Installer
{
    const string Archive = "radiomate.tar.gz";
    static readonly string Root = AppDomain.CurrentDomain.BaseDirectory;
    // PATH나 다운로드 폴더의 다른 실행 파일이 선택되지 않도록 시스템 OpenSSH로 한정한다.
    static readonly string OpenSsh = Path.Combine(Environment.SystemDirectory, "OpenSSH");

    static string Read(string label)
    {
        Console.Write(label + " > ");
        string line = Console.ReadLine();
        if (String.IsNullOrWhiteSpace(line)) throw new InvalidDataException("입력을 취소했습니다.");
        return line.Trim();
    }

    static string CheckKit()
    {
        string digest;
        using (var sha = SHA256.Create())
        using (var input = File.OpenRead(Path.Combine(Root, Archive)))
            digest = BitConverter.ToString(sha.ComputeHash(input)).Replace("-", "").ToLowerInvariant();
        if (File.ReadAllText(Path.Combine(Root, "SHA256.txt")).Trim() != digest)
            throw new InvalidDataException("설치 파일이 손상되었습니다. 다시 압축을 풀어 주세요.");
        foreach (var tool in new[] {"ssh.exe", "scp.exe"})
            if (!File.Exists(Path.Combine(OpenSsh, tool)))
                throw new FileNotFoundException("Windows 선택적 기능에서 OpenSSH 클라이언트를 설치하세요.");
        Console.WriteLine("RadioMate 설치 파일 및 OpenSSH 확인 완료");
        return digest;
    }

    static string Address(string ip)
    {
        IPAddress parsed;
        if (!Regex.IsMatch(ip, @"^[0-9]{1,3}(\.[0-9]{1,3}){3}\z") ||
            !IPAddress.TryParse(ip, out parsed) || ip != parsed.ToString())
            throw new InvalidDataException("VM의 공인 IPv4 주소만 입력하세요.");
        return ip;
    }

    // 원격 명령에는 직접 만든 16진수 값만 삽입한다. 앱 키는 SSH 터미널 안에서만 받는다.
    // 같은 패키지 재실행은 기존 폴더를 사용하고, 다른 버전과 겹치면 설치를 중단한다.
    internal static string RemoteCommand(string digest, string transfer)
    {
        if (!Regex.IsMatch(digest, @"^[a-f0-9]{64}\z") || !Regex.IsMatch(transfer, @"^[a-f0-9]{32}\z"))
            throw new InvalidDataException("전송 정보 오류");
        return String.Join("; ", new[] {
            "set -eu", "umask 077", "cd ~", "archive=.radio-TRANSFER.tar.gz",
            // 설치 중 작업 폴더가 달라져도 홈에 올린 이번 임시 파일만 지운다.
            "trap 'cd ~ && rm -f -- $archive' EXIT",
            "echo DIGEST'  '$archive | sha256sum -c -",
            "if [ ! -e radiomate-cloud ] && [ ! -L radiomate-cloud ]; then mkdir .radio-TRANSFER && tar -xzf $archive -C .radio-TRANSFER && echo DIGEST > .radio-TRANSFER/.kit && mv -Tn .radio-TRANSFER radiomate-cloud || exit 1; fi",
            "if [ -L radiomate-cloud ] || ! grep -Fxq DIGEST radiomate-cloud/.kit; then echo Existing installation differs. See README-KO.txt.; exit 1; fi",
            "cd radiomate-cloud",
            "if [ -e deploy/https.env ]; then bash deploy/oracle-free-setup.sh --resume; else bash deploy/oracle-free-setup.sh; fi"
        }).Replace("TRANSFER", transfer).Replace("DIGEST", digest);
    }

    // Windows 셸을 거치지 않고 실행한다. SSH 입력은 사용자의 콘솔에 그대로 연결한다.
    // 출력 캡처는 설치가 끝난 뒤 호스트 이름 한 줄을 읽는 명령에서만 사용한다.
    static string Run(string tool, string args, bool capture)
    {
        var start = new ProcessStartInfo(Path.Combine(OpenSsh, tool), args);
        start.WorkingDirectory = Root;
        start.UseShellExecute = false;
        start.RedirectStandardOutput = capture;
        using (var proc = Process.Start(start))
        {
            string output = capture ? proc.StandardOutput.ReadToEnd().Trim() : "";
            proc.WaitForExit();
            if (proc.ExitCode != 0)
                throw new InvalidOperationException("SSH 연결 또는 원격 작업 실패. 위 메시지와 README-KO.txt를 확인하세요.");
            return output;
        }
    }

    static void Install(string digest)
    {
        Console.WriteLine("무료 Ubuntu 24.04 ARM64 VM, DNS, Spoon 앱 승인을 먼저 준비하세요.");
        Console.WriteLine("처음 연결할 때 SSH 호스트 키 지문을 확인하세요. 개인 키는 전송하지 않습니다.");
        string server = "ubuntu@" + Address(Read("VM 공인 IPv4"));
        string key = Path.GetFullPath(Read("SSH 개인 키 파일 경로 (파일 끌어놓기 가능)").Trim('"'));
        if (!File.Exists(key) || key.IndexOf('"') >= 0 || key.EndsWith(".pub", StringComparison.OrdinalIgnoreCase))
            throw new InvalidDataException("SSH 개인 키 파일을 확인하세요.");
        string options = "-o IdentitiesOnly=yes -o StrictHostKeyChecking=ask -o ConnectTimeout=20 -i \"" + key + "\" ";
        string transfer = Guid.NewGuid().ToString("N");
        // SCP에는 로컬 경로가 고정된 설치 파일 하나만 넘긴다.
        Run("scp.exe", options + Archive + " " + server + ":.radio-" + transfer + ".tar.gz", false);
        Run("ssh.exe", options + "-t " + server + " \"" + RemoteCommand(digest, transfer) + "\"", false);

        string domain = Run("ssh.exe", options + server +
            " \"cd ~/radiomate-cloud && grep ^STUDIO_DOMAIN= deploy/https.env | cut -d= -f2\"", true).Trim('\'');
        if (!Regex.IsMatch(domain, @"^([a-z0-9-]+\.)+[a-z]{2,63}\z"))
            throw new InvalidDataException("도메인을 확인할 수 없습니다. README-KO.txt를 확인하세요.");
        // VM 외부에서도 인증서와 운영 상태를 검사한다. 다른 주소로 이동하거나 인증서 오류를 무시하지 않는다.
        var request = (HttpWebRequest)WebRequest.Create("https://" + domain + "/ready");
        request.AllowAutoRedirect = false;
        request.Timeout = 20000;
        request.ReadWriteTimeout = 20000;
        ServicePointManager.SecurityProtocol = SecurityProtocolType.Tls12;
        using (var response = (HttpWebResponse)request.GetResponse())
        using (var reader = new StreamReader(response.GetResponseStream()))
        {
            char[] body = new char[64];
            int count = reader.ReadBlock(body, 0, body.Length);
            if (response.StatusCode != HttpStatusCode.OK || new string(body, 0, count).Trim() != "{\"ready\":true}")
                throw new InvalidDataException("VM 외부 HTTPS 검사 실패. 방화벽과 DNS를 확인하세요.");
        }
        Console.WriteLine("외부 HTTPS 검사 통과. DJ 접속 주소는 https://" + domain + "/start 입니다.");
        Console.WriteLine("실제 Spoon 동의와 방송 응답은 각 DJ가 확인해야 합니다.");
    }

    static int Main(string[] args)
    {
        try
        {
            Console.OutputEncoding = new UTF8Encoding(false);
            string digest = CheckKit();
            if (args.Length == 1 && args[0] == "--check") return 0;
            if (args.Length != 0) throw new ArgumentException("지원하는 옵션은 --check입니다.");
            Install(digest);
            return 0;
        }
        catch (Exception error)
        {
            Console.Error.WriteLine("설치 중단. " + error.Message);
            return 1;
        }
        finally
        {
            if (args.Length == 0 && !Console.IsInputRedirected)
            {
                Console.WriteLine("Enter 키를 누르면 닫습니다.");
                Console.ReadLine();
            }
        }
    }
}
