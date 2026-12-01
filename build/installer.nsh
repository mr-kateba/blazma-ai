; Upgrading from Blazma AI 1.0.x: the app file is now "Nakhla AI.exe", so a
; taskbar pin made before the rename would point at a file that is gone.
; Point that pin at the new file (same AppUserModelID, so it stays one icon).
!macro customInstall
  StrCpy $R9 "$APPDATA\Microsoft\Internet Explorer\Quick Launch\User Pinned\TaskBar\Blazma AI.lnk"
  ${if} ${FileExists} "$R9"
    CreateShortCut "$R9" "$appExe" "" "$appExe" 0
    ClearErrors
    WinShell::SetLnkAUMI "$R9" "${APP_ID}"
  ${endIf}
!macroend
