export {}

export interface CpilotWindowApi {
  minimize: () => void
  maximize: () => void
  close: () => void
  onMaximizedChange: (callback: (maximized: boolean) => void) => () => void
}

export interface CpilotApi {
  platform: string
  win: CpilotWindowApi
}

declare global {
  interface Window {
    cpilot?: CpilotApi
  }
}