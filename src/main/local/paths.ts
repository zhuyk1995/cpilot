import { join } from 'node:path'

/** 本地能力在本机的落盘布局；全部挂在 Electron userData 下，便于卸载时整体清理 */
export interface LocalLayout {
  /** 备份根目录：<userData>/backups/<时间戳>-<targetId>/ */
  backupsRoot: string
  /** 备份索引：<userData>/manifest.json */
  manifestPath: string
}

export function layoutFor(userDataDir: string): LocalLayout {
  return {
    backupsRoot: join(userDataDir, 'backups'),
    manifestPath: join(userDataDir, 'manifest.json')
  }
}
