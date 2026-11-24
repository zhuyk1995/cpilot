import type { LocalReport } from '@shared/local'

export {}

export interface CpilotWindowApi {
  minimize: () => void
  maximize: () => void
  close: () => void
  onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
}

export interface CpilotLocalApi {
  detect: () => Promise<LocalReport>
}

export interface CpilotApi {
  platform: string
  win: CpilotWindowApi
  local: CpilotLocalApi
}

declare global {
  interface Window {
    cpilot?: CpilotApi
  }
}
