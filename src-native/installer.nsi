; Installer for VTuber Subtitle Studio. Built by scripts/package.ts:
;   makensis -DVERSION=1.0.8 -DEDITION=Free -DFILES=build/free -DOUT=... src-native/installer.nsi
;
; Installs for the current user only, so Windows asks for no administrator password. Settings and the
; downloaded translator live in %LOCALAPPDATA%\VTuber Subtitle Studio and survive an update.
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma

!include "MUI2.nsh"
!include "FileFunc.nsh"
!include "WinVer.nsh"
!include "x64.nsh"

!define APP "VTuber Subtitle Studio"
!define EXE "VTuber-Subtitle-Studio.exe"
!define UNINSTALL "Software\Microsoft\Windows\CurrentVersion\Uninstall\VTuberSubtitleStudio"
!define DATA "$LOCALAPPDATA\VTuber Subtitle Studio"

Name "${APP}"
OutFile "${OUT}"
InstallDir "$LOCALAPPDATA\Programs\${APP}"
InstallDirRegKey HKCU "Software\Lumichandesu\${APP}" "InstallDir"
BrandingText "${APP} ${VERSION}"
ShowInstDetails nevershow
ShowUninstDetails nevershow

VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APP}"
VIAddVersionKey "CompanyName" "Yomumi"
VIAddVersionKey "FileDescription" "${APP} ${EDITION} installer"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "ProductVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Copyright (c) 2026 Yomumi"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!define MUI_WELCOMEFINISHPAGE_BITMAP "installer-side.bmp"
!define MUI_ABORTWARNING_CANCEL_DEFAULT
!define MUI_WELCOMEPAGE_TITLE "$(welcomeTitle)"
!define MUI_WELCOMEPAGE_TEXT "$(welcomeText)"
!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_LICENSE "${FILES}/LICENSE.txt"
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_TITLE "$(finishTitle)"
!define MUI_FINISHPAGE_TEXT "$(finishText)"
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "$(finishRun)"
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

; The installer speaks the language Windows is in; English comes first as the fallback.
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Thai"
!insertmacro MUI_LANGUAGE "Japanese"

LangString welcomeTitle ${LANG_ENGLISH} "Install ${APP}"
LangString welcomeTitle ${LANG_THAI} "ติดตั้ง ${APP}"
LangString welcomeTitle ${LANG_JAPANESE} "${APP} のインストール"
LangString welcomeText ${LANG_ENGLISH} "Live subtitles and translation for OBS, in Thai, Japanese and English.$\r$\n$\r$\nIt installs for your account only and takes a few seconds. Nothing else is needed, but Google Chrome gives you the free translator.$\r$\n$\r$\nPress Next to begin."
LangString welcomeText ${LANG_THAI} "ซับสดพร้อมคำแปลสำหรับ OBS ภาษาไทย ญี่ปุ่น และอังกฤษ$\r$\n$\r$\nติดตั้งเฉพาะบัญชีของคุณ ใช้เวลาไม่กี่วินาที ไม่ต้องลงอะไรเพิ่ม แต่ถ้ามี Google Chrome จะใช้ตัวแปลฟรีได้$\r$\n$\r$\nกดถัดไปเพื่อเริ่ม"
LangString welcomeText ${LANG_JAPANESE} "OBS 用のリアルタイム字幕と翻訳です。タイ語、日本語、英語に対応しています。$\r$\n$\r$\n現在のアカウントだけにインストールし、数秒で終わります。追加のソフトは不要ですが、Google Chrome があると無料の翻訳が使えます。$\r$\n$\r$\n「次へ」を押して始めてください。"
LangString finishTitle ${LANG_ENGLISH} "Ready"
LangString finishTitle ${LANG_THAI} "พร้อมใช้แล้ว"
LangString finishTitle ${LANG_JAPANESE} "準備ができました"
LangString finishText ${LANG_ENGLISH} "A short guide opens the first time and helps you set up the mic, the translator and OBS."
LangString finishText ${LANG_THAI} "เปิดครั้งแรกจะมีตัวช่วยพาตั้งค่าไมค์ ตัวแปล และ OBS"
LangString finishText ${LANG_JAPANESE} "初回はガイドが開き、マイク、翻訳、OBS の設定を案内します。"
LangString finishRun ${LANG_ENGLISH} "Open ${APP} now"
LangString finishRun ${LANG_THAI} "เปิด ${APP} เลย"
LangString finishRun ${LANG_JAPANESE} "今すぐ ${APP} を開く"
LangString stillOpen ${LANG_ENGLISH} "${APP} is still open. Close it, then try again."
LangString stillOpen ${LANG_THAI} "${APP} ยังเปิดอยู่ ปิดก่อนแล้วลองอีกครั้ง"
LangString stillOpen ${LANG_JAPANESE} "${APP} がまだ開いています。閉じてからもう一度お試しください。"
LangString needsWindows ${LANG_ENGLISH} "${APP} needs 64-bit Windows 10 or 11."
LangString needsWindows ${LANG_THAI} "${APP} ใช้ได้กับ Windows 10 หรือ 11 แบบ 64-bit"
LangString needsWindows ${LANG_JAPANESE} "${APP} には 64 ビット版の Windows 10 または 11 が必要です。"
LangString removeData ${LANG_ENGLISH} "Also remove your settings, saved API keys and past translations?"
LangString removeData ${LANG_THAI} "ลบการตั้งค่า API key และคำแปลที่เคยแปลด้วยไหม"
LangString removeData ${LANG_JAPANESE} "設定、保存した API キー、過去の翻訳も削除しますか？"

Function .onInit
  ; /LANG=1054 (Thai), 1041 (Japanese) or 1033 (English) picks the language, for a Windows in another one.
  ${GetParameters} $0
  ClearErrors
  ${GetOptions} $0 "/LANG=" $1
  ${IfNot} ${Errors}
    StrCpy $LANGUAGE $1
  ${EndIf}
  ${IfNot} ${AtLeastWin10}
  ${OrIfNot} ${RunningX64}
    MessageBox MB_OK|MB_ICONSTOP "$(needsWindows)" /SD IDOK
    Abort
  ${EndIf}
FunctionEnd

; Closes a running copy the gentle way, so its last settings are saved and its files can be replaced.
!macro CloseRunning
  ${If} ${FileExists} "$INSTDIR\${EXE}"
    ExecWait '"$INSTDIR\${EXE}" --quit' $0
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(stillOpen)" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
!macroend

Section
  !insertmacro CloseRunning
  SetOutPath "$INSTDIR"
  RMDir /r "$INSTDIR\ui"
  ; Up to 1.0.7 the server was a second program, and the overlay a file.
  RMDir /r "$INSTDIR\public"
  Delete "$INSTDIR\vtuber-subtitle-server.exe"
  File /r "${FILES}/*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"

  CreateShortCut "$SMPROGRAMS\${APP}.lnk" "$INSTDIR\${EXE}"
  CreateShortCut "$DESKTOP\${APP}.lnk" "$INSTDIR\${EXE}"

  WriteRegStr HKCU "Software\Lumichandesu\${APP}" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayName" "${APP}"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTALL}" "Publisher" "Yomumi"
  WriteRegStr HKCU "${UNINSTALL}" "DisplayIcon" "$INSTDIR\${EXE}"
  WriteRegStr HKCU "${UNINSTALL}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTALL}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${UNINSTALL}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${UNINSTALL}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTALL}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntFmt $0 "0x%08X" $0
  WriteRegDWORD HKCU "${UNINSTALL}" "EstimatedSize" "$0"
SectionEnd

Section "Uninstall"
  !insertmacro CloseRunning
  MessageBox MB_YESNO|MB_ICONQUESTION|MB_DEFBUTTON2 "$(removeData)" /SD IDNO IDNO keepData
    ExecWait '"$INSTDIR\${EXE}" --forget-keys'
    RMDir /r "${DATA}"
  keepData:
  RMDir /r "$INSTDIR\ui"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\LICENSE.txt"
  Delete "$INSTDIR\THIRD-PARTY-NOTICES.txt"
  Delete "$INSTDIR\Uninstall.exe"
  RMDir "$INSTDIR"
  Delete "$SMPROGRAMS\${APP}.lnk"
  Delete "$DESKTOP\${APP}.lnk"
  DeleteRegKey HKCU "${UNINSTALL}"
  DeleteRegKey HKCU "Software\Lumichandesu\${APP}"
  DeleteRegKey /ifempty HKCU "Software\Lumichandesu"
SectionEnd
