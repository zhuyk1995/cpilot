; CPilot 卸载钩子
;
; 为什么需要：还原各应用接入配置的逻辑以前只挂在应用内的「卸载 CPilot」按钮上。
; 用户从 Windows 设置 → 应用 → 卸载时，走的是 NSIS 卸载器，它只删文件，
; Claude / ChatGPT / Claude Code 里的网关地址与密钥会残留，重装后仍带着上一把。
;
; 这里在删除文件之前调一次主程序的静默分支（--cpilot-cleanup）：
; 此时 $INSTDIR\CPilot.exe 与 %APPDATA%\cpilot 里的备份清单都还在，还原得动。

!macro customUnInstall
  ${if} ${FileExists} "$INSTDIR\CPilot.exe"
    DetailPrint "CPilot：正在还原各应用的接入配置…"
    ; 主程序内部有 30 秒兜底，超时也会自己退出，不会把卸载卡死
    ExecWait '"$INSTDIR\CPilot.exe" --cpilot-cleanup' $0
    ${if} $0 == 0
      DetailPrint "CPilot：接入配置已还原"
    ${else}
      DetailPrint "CPilot：还原未完成（exit=$0），继续卸载"
    ${endif}
  ${else}
    DetailPrint "CPilot：未找到主程序，跳过配置还原"
  ${endif}
!macroend
