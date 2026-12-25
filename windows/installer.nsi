; Installs DriveShot for the current user. No administrator rights needed.
Unicode true
!include "MUI2.nsh"
!define KEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\DriveShot"

Name "DriveShot"
OutFile "DriveShot-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\DriveShot"
RequestExecutionLevel user
SetCompressor /SOLID lzma
BrandingText "DriveShot ${VERSION}"
ShowInstDetails nevershow
AutoCloseWindow true
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "DriveShot"
VIAddVersionKey "FileDescription" "DriveShot Setup"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "LegalCopyright" "Imran Hossain Arif"

!define MUI_ICON "app.ico"
!define MUI_UNICON "app.ico"
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"

; A running copy keeps its files locked, so the user is asked before it closes.
!macro CloseApp un
Function ${un}CloseApp
  IfFileExists "$INSTDIR\DriveShot.exe" 0 done
  ClearErrors
  FileOpen $0 "$INSTDIR\DriveShot.exe" a
  FileClose $0
  IfErrors 0 done
  MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "DriveShot is running. Stop any recording first, then press OK to close it." /SD IDOK IDOK kill
  Abort
  kill:
  nsExec::Exec 'taskkill /F /T /IM DriveShot.exe'
  Pop $0
  Sleep 1500
  done:
FunctionEnd
!macroend
!insertmacro CloseApp ""
!insertmacro CloseApp "un."

Section
  Call CloseApp
  ; Version 1.0 was a much larger program in the same folder.
  IfFileExists "$INSTDIR\Uninstall DriveShot.exe" 0 +3
  ExecWait '"$INSTDIR\Uninstall DriveShot.exe" /S _?=$INSTDIR'
  Delete "$INSTDIR\Uninstall DriveShot.exe"
  RMDir /r "$INSTDIR\web"
  SetOutPath "$INSTDIR"
  File /r "build\*.*"
  WriteUninstaller "$INSTDIR\Uninstall.exe"
  CreateShortcut "$SMPROGRAMS\DriveShot.lnk" "$INSTDIR\DriveShot.exe"
  CreateShortcut "$DESKTOP\DriveShot.lnk" "$INSTDIR\DriveShot.exe"
  WriteRegStr HKCU "${KEY}" "DisplayName" "DriveShot"
  WriteRegStr HKCU "${KEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${KEY}" "DisplayIcon" "$INSTDIR\DriveShot.exe"
  WriteRegStr HKCU "${KEY}" "Publisher" "Imran Hossain Arif"
  WriteRegStr HKCU "${KEY}" "UninstallString" '"$INSTDIR\Uninstall.exe"'
  WriteRegStr HKCU "${KEY}" "QuietUninstallString" '"$INSTDIR\Uninstall.exe" /S'
  WriteRegDWORD HKCU "${KEY}" "EstimatedSize" 2500
  WriteRegDWORD HKCU "${KEY}" "NoModify" 1
  WriteRegDWORD HKCU "${KEY}" "NoRepair" 1
SectionEnd

Function .onInstSuccess
  IfSilent +2
  Exec '"$INSTDIR\DriveShot.exe"'
FunctionEnd

Section "Uninstall"
  Call un.CloseApp
  Delete "$SMPROGRAMS\DriveShot.lnk"
  Delete "$DESKTOP\DriveShot.lnk"
  RMDir /r "$INSTDIR\web"
  RMDir /r "$INSTDIR\runtimes"
  Delete "$INSTDIR\*.*"
  RMDir "$INSTDIR"
  DeleteRegKey HKCU "${KEY}"
  ; Gives the PrtScn key back to Snipping Tool if DriveShot had taken it.
  ReadRegDWORD $0 HKCU "Software\DriveShot" "TookPrtScn"
  StrCmp $0 "1" 0 +2
  WriteRegDWORD HKCU "Control Panel\Keyboard" "PrintScreenKeyForSnippingEnabled" 1
  DeleteRegKey HKCU "Software\DriveShot"
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "DriveShot"
  MessageBox MB_YESNO|MB_DEFBUTTON2 "Also delete DriveShot's settings, Google sign-in and any video you have not saved?" /SD IDNO IDNO keep
  RMDir /r "$LOCALAPPDATA\DriveShot"
  keep:
SectionEnd
