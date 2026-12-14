; Only installer files and this one user's startup value are managed here.
; No hook reads, deletes or migrates catalog/PIN/backup files.
!define LIBRARY_RUN_KEY "Software\Microsoft\Windows\CurrentVersion\Run"
!define LIBRARY_INSTALLER_KEY "Software\dev.diaboliko.shelfdesk\Installer"
!define LIBRARY_STARTUP_NAME "dev.diaboliko.shelfdesk"

!macro NSIS_HOOK_POSTINSTALL
  ${If} $LibraryAutostartState = ${BST_CHECKED}
    WriteRegStr HKCU "${LIBRARY_RUN_KEY}" "${LIBRARY_STARTUP_NAME}" '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
  ${Else}
    DeleteRegValue HKCU "${LIBRARY_RUN_KEY}" "${LIBRARY_STARTUP_NAME}"
  ${EndIf}
  WriteRegDWORD HKCU "${LIBRARY_INSTALLER_KEY}" "AutostartEnabled" $LibraryAutostartState
!macroend

!macro NSIS_HOOK_POSTUNINSTALL
  ReadRegStr $0 HKCU "${LIBRARY_RUN_KEY}" "${LIBRARY_STARTUP_NAME}"
  ${If} $0 == '$\"$INSTDIR\${MAINBINARYNAME}.exe$\"'
    DeleteRegValue HKCU "${LIBRARY_RUN_KEY}" "${LIBRARY_STARTUP_NAME}"
  ${EndIf}
  ${If} $UpdateMode <> 1
    DeleteRegKey HKCU "${LIBRARY_INSTALLER_KEY}"
    DeleteRegKey /ifempty HKCU "Software\dev.diaboliko.shelfdesk"
  ${EndIf}
!macroend
