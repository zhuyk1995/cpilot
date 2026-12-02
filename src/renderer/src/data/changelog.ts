import { parseChangelog, type ChangelogEntry } from '@shared/changelog'
// 直接把仓库根目录的 CHANGELOG.md 打进包里：出包脚本从同一个文件取 latest.json 的 notes，
// 应用内「更新日志」也读它，两边不会各写一套。
import raw from '../../../../CHANGELOG.md?raw'

/** 解析一次即可：文件在构建时就固定了 */
export const CHANGELOG: ChangelogEntry[] = parseChangelog(raw)
