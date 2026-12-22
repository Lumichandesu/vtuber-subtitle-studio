# Thai and Japanese voices come from Windows' own optional features.
foreach ($l in @('th-TH')) {
  foreach ($c in @("Language.TextToSpeech~~~$l~0.0.1.0")) {
    try { $r = Add-WindowsCapability -Online -Name $c -ErrorAction Stop; "$c installed restart=$($r.RestartNeeded)" } catch { "$c failed: $($_.Exception.Message)" }
  }
}
Add-Type -AssemblyName System.Runtime.WindowsRuntime
[Windows.Media.SpeechSynthesis.SpeechSynthesizer, Windows.Media.SpeechSynthesis, ContentType = WindowsRuntime] | Out-Null
$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | ? { $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
function Await($op, $t) { $m = $asTask.MakeGenericMethod($t); $k = $m.Invoke($null, @($op)); $k.Wait(-1) | Out-Null; $k.Result }
$voices = [Windows.Media.SpeechSynthesis.SpeechSynthesizer]::AllVoices
"onecore voices: " + (($voices | % { $_.DisplayName + '/' + $_.Language }) -join ', ')
$text = @{
  'th-TH' = @('สวัสดีทุกคน ยินดีต้อนรับสู่สตรีมของเรา', 'วันนี้เราจะมาเล่นเกมใหม่ด้วยกันนะ', 'ขอบคุณมากสำหรับของขวัญ')
  'ja-JP' = @('皆さん、こんにちは。配信へようこそ。', '今日は新しいゲームを一緒に遊びましょう。', 'ギフトありがとうございます。')
  'en-US' = @('Hello everyone, welcome to my stream.', 'Today we are going to play a new game together.', 'Thank you so much for the gift.')
}
foreach ($l in $text.Keys) {
  $v = $voices | ? { $_.Language -eq $l } | Select-Object -First 1
  if (-not $v) { "no voice for $l"; continue }
  $s = New-Object Windows.Media.SpeechSynthesis.SpeechSynthesizer
  $s.Voice = $v
  $body = '<break time="3000ms"/>' + (($text[$l] | % { $_ + '<break time="3000ms"/>' }) -join '')
  $ssml = "<speak version='1.0' xmlns='http://www.w3.org/2001/10/synthesis' xml:lang='$l'>$body</speak>"
  $st = Await ($s.SynthesizeSsmlToStreamAsync($ssml)) ([Windows.Media.SpeechSynthesis.SpeechSynthesisStream])
  $net = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($st)
  $f = [System.IO.File]::Create("$PWD\$l.wav"); $net.CopyTo($f); $f.Close()
  "$l.wav " + (Get-Item "$PWD\$l.wav").Length
}
