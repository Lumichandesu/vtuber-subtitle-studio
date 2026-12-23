# Looks at and presses the windows of one program, for the pictures of the manual.
#   powershell -File screen.ps1 -Process obs64 -Do "press:^Tools$|MenuItem;;wait:400;;shot:menu.png;;find:item=WebSocket|MenuItem;;window:main=^OBS"
# Prints what was found as JSON: { "item": [x, y, width, height], ... }, in pixels of the screen.
param([string]$Process, [string]$Do)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes, System.Windows.Forms, System.Drawing
Add-Type -Namespace Win -Name Mouse -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y); [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint x, uint y, uint d, System.UIntPtr e); [DllImport("user32.dll")] public static extern bool SetForegroundWindow(System.IntPtr h);'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$any = [System.Windows.Automation.Condition]::TrueCondition
$scope = [System.Windows.Automation.TreeScope]

function Windows {
  $ids = @(Get-Process -Name $Process -ErrorAction SilentlyContinue | ForEach-Object Id)
  @([System.Windows.Automation.AutomationElement]::RootElement.FindAll($scope::Children, $any) | Where-Object { $ids -contains $_.Current.ProcessId })
}
function Find([string]$what) {
  $name, $type = $what -split '\|\|', 2
  foreach ($w in Windows) {
    foreach ($e in @($w) + @($w.FindAll($scope::Descendants, $any))) {
      $c = $e.Current
      if ($c.Name -match $name -and (-not $type -or $c.ControlType.ProgrammaticName -match $type) -and -not $c.IsOffscreen) { return $e }
    }
  }
  throw "not found: $what"
}
function Click { [Win.Mouse]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero); [Win.Mouse]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero) }
function Box($e) { $r = $e.Current.BoundingRectangle; if ($r.IsEmpty) { return , @(0, 0, 0, 0) }; , @([int]$r.X, [int]$r.Y, [int]$r.Width, [int]$r.Height) }

$found = [ordered]@{}
foreach ($step in $Do -split ';;') {
  $act, $rest = $step -split ':', 2
  switch ($act) {
    'wait' { Start-Sleep -Milliseconds ([int]$rest) }
    'front' { [void][Win.Mouse]::SetForegroundWindow([IntPtr](Find $rest).Current.NativeWindowHandle) }
    'press' {
      $b = Box (Find $rest)
      [void][Win.Mouse]::SetCursorPos($b[0] + $b[2] / 2, $b[1] + $b[3] / 2); Start-Sleep -Milliseconds 120
      Click
    }
    'click' { Click }
    'point' { $x, $y = $rest -split ','; [void][Win.Mouse]::SetCursorPos([int]$x, [int]$y) }
    'keys' { [System.Windows.Forms.SendKeys]::SendWait($rest) }
    'find' { $name, $what = $rest -split '=', 2; $found[$name] = Box (Find $what) }
    'list' { foreach ($w in Windows) { foreach ($e in @($w) + @($w.FindAll($scope::Descendants, $any))) { $c = $e.Current; if ($c.Name) { [Console]::Error.WriteLine("$($c.ControlType.ProgrammaticName.Replace('ControlType.', '')) [$($c.Name)] $((Box $e) -join ',')") } } } }
    'shot' {
      $s = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
      $bmp = New-Object System.Drawing.Bitmap $s.Width, $s.Height
      [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($s.Location, [System.Drawing.Point]::Empty, $s.Size)
      $bmp.Save($rest)
    }
  }
}
$found | ConvertTo-Json -Compress
