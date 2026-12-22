param([string]$Out)
Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
"voices: " + (($s.GetInstalledVoices() | % { $_.VoiceInfo.Name + '/' + $_.VoiceInfo.Culture }) -join ', ')
$fmt = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile($Out, $fmt)
$p = New-Object System.Speech.Synthesis.PromptBuilder
$p.AppendBreak([TimeSpan]::FromSeconds(4))
foreach ($t in 'Hello everyone, welcome to my stream.', 'Today we are going to play a new game together.', 'Thank you so much for the gift.', 'Please wait a moment, I need to drink some water.') {
  $p.AppendText($t)
  $p.AppendBreak([TimeSpan]::FromSeconds(3))
}
$s.Speak($p)
$s.Dispose()
Get-Item $Out | Select-Object Name, Length
