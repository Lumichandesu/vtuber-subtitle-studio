Add-Type -AssemblyName System.Windows.Forms, System.Drawing
$shell = New-Object -ComObject WScript.Shell
New-Item -ItemType Directory -Force shots | Out-Null
function Shot($name) {
  $b = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
  $bmp = New-Object System.Drawing.Bitmap $b.Width, $b.Height
  [System.Drawing.Graphics]::FromImage($bmp).CopyFromScreen($b.Location, [System.Drawing.Point]::Empty, $b.Size)
  $bmp.Save("$pwd\shots\gui-$name.png")
}
(New-Object -ComObject Shell.Application).MinimizeAll()
Start-Process dl\VTuber-Subtitle-Studio-Free-Setup.exe
Start-Sleep 6; Shot '1-welcome'
$ok = $shell.AppActivate('VTuber Subtitle Studio Setup'); "activated: $ok"
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 2; Shot '2-license'
[System.Windows.Forms.SendKeys]::SendWait('%a'); Start-Sleep 25; Shot '3-finish'
[System.Windows.Forms.SendKeys]::SendWait('{ENTER}'); Start-Sleep 15; Shot '4-running'
Get-ChildItem "$env:LOCALAPPDATA\Programs\VTuber Subtitle Studio" | Select-Object Name, Length
& "$env:LOCALAPPDATA\Programs\VTuber Subtitle Studio\VTuber-Subtitle-Studio.exe" --quit
Start-Sleep 5
explorer.exe "$env:LOCALAPPDATA\Programs\VTuber Subtitle Studio"; Start-Sleep 5; Shot '5-folder'
