# งานตรวจเอกสารบัญชีประจำวัน (Task Scheduler "AssetX Accounting Daily" 08:30 น. · เครื่องปิดอยู่ = ทำตอนเปิดเครื่องครั้งถัดไป)
# 1) ดึงไฟล์จากกล่องบนระบบและดูว่ามีของใหม่ไหม (ไม่ใช้ AI)  2) มีของใหม่จึงเรียก Claude แบบไม่มีหน้าต่างมาอ่านและจัด
# Claude ในงานนี้ใช้ได้แค่: อ่านไฟล์ เขียนไฟล์ใน .local/accounting และคำสั่งของ scripts/accounting-daily.mjs / accounting-inbox.mjs
# บันทึกการทำงาน: .local/accounting/daily-<วันที่>.log (ไม่ขึ้น git)
# ลองเอง: powershell -ExecutionPolicy Bypass -File scripts\accounting-daily.ps1 [-Force]
# -Quick = งานเฝ้ากล่อง (Task Scheduler "AssetX Accounting Watch" ทุก 1 นาที ผ่าน accounting-watch-hidden.vbs):
#   เรียก Claude เฉพาะเมื่อเพิ่งมีไฟล์ใหม่เข้ามาทางเทเลแกรม/LINE · ไม่มีของใหม่ = จบเงียบ ๆ ไม่เขียนบันทึก ไม่จดเวลารอบ
param([switch]$Force, [switch]$Quick)

$ErrorActionPreference = 'Continue'
$repo = Split-Path -Parent $PSScriptRoot
Set-Location -LiteralPath $repo
$stateDir = Join-Path $repo '.local\accounting'
New-Item -ItemType Directory -Force $stateDir | Out-Null
$log = Join-Path $stateDir ("daily-{0}.log" -f (Get-Date -Format 'yyyy-MM-dd'))
function Write-Log([string]$text) { ("[{0}] {1}" -f (Get-Date -Format 'HH:mm:ss'), $text) | Out-File -FilePath $log -Append -Encoding utf8 }

# กันสองงาน (รอบ 08:30 กับงานเฝ้ากล่อง) ทำพร้อมกัน: ไฟล์ล็อกเก็บเลขโปรเซส · โปรเซสนั้นไม่อยู่แล้ว = ล็อกค้าง ใช้ต่อได้
$lock = Join-Path $stateDir 'run.lock'
if (Test-Path -LiteralPath $lock) {
  $other = 0
  [void][int]::TryParse((Get-Content -LiteralPath $lock -ErrorAction SilentlyContinue | Select-Object -First 1), [ref]$other)
  if ($other -and (Get-Process -Id $other -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -match 'powershell|pwsh' })) {
    if (-not $Quick) { Write-Log 'another run is in progress - end' }
    exit 0
  }
}
"$PID" | Out-File -FilePath $lock -Encoding ascii
function Clear-RunLock { Remove-Item -LiteralPath $lock -Force -ErrorAction SilentlyContinue }

if ($Quick) {
  $check = & node scripts/accounting-daily.mjs check --quick
  $code = $LASTEXITCODE
  if ($code -ne 10) { Clear-RunLock; exit 0 }
  Write-Log ("watch: {0}" -f ($check -join ' | '))
  # เจ้าของมักส่งหลายรูปติดกัน: รอครู่หนึ่งแล้วดึงซ้ำ ให้ Claude อ่านทั้งชุดในรอบเดียว
  Start-Sleep -Seconds 40
  $again = & node scripts/accounting-daily.mjs check --quick
  Write-Log ("watch settle: {0}" -f ($again -join ' | '))
} else {
  Write-Log 'start'
  $check = & node scripts/accounting-daily.mjs check
  $code = $LASTEXITCODE
  Write-Log ("check: {0} (exit {1})" -f ($check -join ' | '), $code)
  if ($code -ne 10 -and -not $Force) {
    & node scripts/accounting-daily.mjs done | Out-Null
    Write-Log 'nothing new - end'
    Clear-RunLock
    exit 0
  }
}

# โปรแกรม Claude ที่มากับส่วนขยาย VS Code (เลขรุ่นเปลี่ยนเมื่ออัปเดต จึงหาใหม่ทุกครั้ง)
$exe = Get-ChildItem -Path (Join-Path $env:USERPROFILE '.vscode\extensions') -Filter 'claude.exe' -Recurse -ErrorAction SilentlyContinue |
  Where-Object { $_.FullName -match 'anthropic\.claude-code-.*native-binary' } |
  Sort-Object LastWriteTime -Descending | Select-Object -First 1
if (-not $exe) { Write-Log 'claude.exe not found - end'; Clear-RunLock; exit 1 }

$prompt = Get-Content -LiteralPath (Join-Path $PSScriptRoot 'accounting-daily-prompt.md') -Raw -Encoding UTF8
$promptFile = Join-Path $stateDir 'prompt.txt'
[IO.File]::WriteAllText($promptFile, $prompt, (New-Object Text.UTF8Encoding($false)))
$outFile = Join-Path $stateDir 'claude-out.txt'
$errFile = Join-Path $stateDir 'claude-err.txt'
$allowed = 'Read,Glob,Grep,Write,Edit,Bash(node scripts/accounting-daily.mjs:*),Bash(node scripts/accounting-inbox.mjs:*)'
$arguments = @('-p', '--permission-mode', 'acceptEdits', '--allowedTools', "`"$allowed`"", '--max-turns', '80')
$proc = Start-Process -FilePath $exe.FullName -ArgumentList $arguments -WorkingDirectory $repo -WindowStyle Hidden -PassThru `
  -RedirectStandardInput $promptFile -RedirectStandardOutput $outFile -RedirectStandardError $errFile
if (-not $proc.WaitForExit(25 * 60 * 1000)) {
  try { $proc.Kill() } catch {}
  Write-Log 'claude timed out after 25 min'
} else {
  $proc.WaitForExit()
  Write-Log ("claude exit {0}" -f $proc.ExitCode)
}
if (Test-Path $outFile) { Get-Content -LiteralPath $outFile -Encoding UTF8 | Out-File -FilePath $log -Append -Encoding utf8 }
Write-Log 'end'
Clear-RunLock
