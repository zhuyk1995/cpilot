import { contextBridge, ipcRenderer } from 'electron'
import type { LocalReport } from '../shared/local'

const api = {
  platform: process.platform,
  local: {
    /** 只读探测本机安装情况，返回结构化报告 */
    detect: (): Promise<LocalReport> => ipcRenderer.invoke('local:detect')
  },
  win: {
    minimize: (): void => ipcRenderer.send('win:minimize'),
    maximize: (): void => ipcRenderer.send('win:maximize'),
    close: (): void => ipcRenderer.send('win:close'),
    onMaximizedChange: (callback: (maximized: boolean) => void): (() => void) => {
      const listener = (_event: Electron.IpcRendererEvent, maximized: boolean): void => {
        callback(maximized)
      }
      ipcRenderer.on('win:maximized', listener)
      return () => {
        ipcRenderer.removeListener('win:maximized', listener)
      }
    }
  }
}

contextBridge.exposeInMainWorld('cpilot', api)