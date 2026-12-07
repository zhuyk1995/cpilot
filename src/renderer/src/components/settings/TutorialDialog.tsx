import { createPortal } from 'react-dom'
import { useEffect } from 'react'
import { X } from 'lucide-react'
import { Button, IconButton } from '../ui/Button'
import { BRAND } from '../../brand'

/**
 * 使用教程：应用内弹窗，不做外链。
 *
 * 为什么不跳官网：官网帮助中心还不存在，跳过去等于又欠一个承诺。
 * 而且这个产品的问题集中在「装不上 / 配了不生效」两类，答案就在本机状态里，
 * 写在弹窗里比写在网页上更近。
 *
 * 内容只写产品真的会做的事——每条都能在界面上找到对应位置。
 */
const STEPS: Array<{ title: string; body: string }> = [
  {
    title: '让它认出你装了什么',
    body: `打开 ${BRAND.product} 后会自动检查本机。概览里的每张卡片显示一个状态：未安装、已就绪、运行中、可更新。侧边栏的圆点是同一套状态，不用两边对照。`
  },
  {
    title: '装应用（能自动装的会帮你装）',
    body: '卡片上的「安装」会进入详情页。有官方直链的应用可以直接下载安装；没有直链的会给出「去官网」入口，装好回到这里会自动识别，不需要重开。'
  },
  {
    title: '登录，密钥自动写好',
    body: `登录 ${BRAND.platformName} 账号后，${BRAND.product} 会取回一把本机专用密钥并加密保存，界面只显示后四位。你不需要去平台后台复制密钥。`
  },
  {
    title: '让应用用上这把密钥',
    body: '设置 →「应用生效」，会把当前配置写入本机已安装的应用。改动前会自动备份原配置，之后可在详情页「恢复本机配置」撤回。'
  }
]

/** 常见问题：和「流程步骤」分开，不参与编号——它不是第 5 步 */
const TROUBLESHOOT: Array<{ title: string; body: string }> = [
  {
    title: '装不上 / 点了没反应',
    body: '先看详情页的提示：磁盘不足会写明需要多少空间；「去官网」说明这个应用没有直链，装好回来会自动识别。仍不行就导出诊断包发给管理员。'
  },
  {
    title: '配置了但应用没用上',
    body: '应用运行中改配置需要重启才生效，详情页有「重启」按钮。也可以先点「测试连接」确认密钥与地址是否可用。'
  }
]

export function TutorialDialog({ onClose }: { onClose: () => void }) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-scrim px-6"
      onClick={onClose}
    >
      <div
        className="flex max-h-[80vh] w-full max-w-[560px] flex-col overflow-hidden rounded-card border border-line bg-card shadow-float"
        role="dialog"
        aria-modal="true"
        aria-label="使用教程"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 px-5 pb-3 pt-4">
          <div className="min-w-0">
            <div className="text-[16px] font-semibold tracking-tight text-ink">使用教程</div>
            <div className="mt-1 text-[12px] leading-relaxed text-muted">
              四步就能用起来，全程不需要改配置文件
            </div>
          </div>
          <IconButton size="sm" variant="quiet" label="关闭" className="-mr-1 -mt-1" onClick={onClose}>
            <X size={16} />
          </IconButton>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2">
          <ol className="space-y-4">
            {STEPS.map((step, index) => (
              <li key={step.title} className="flex gap-3">
                <span className="mt-[3px] grid h-5 w-5 shrink-0 place-items-center rounded-full bg-soft text-[11px] font-medium text-ink-2 tabular">
                  {index + 1}
                </span>
                <div className="min-w-0">
                  <div className="text-[13px] font-medium text-ink">{step.title}</div>
                  <p className="mt-1 text-[13px] leading-[1.75] text-muted">{step.body}</p>
                </div>
              </li>
            ))}
          </ol>

          <div className="mt-5 border-t border-line-soft pt-4">
            <div className="text-[12px] font-medium text-muted-2">常见问题</div>
            <dl className="mt-2 space-y-3">
              {TROUBLESHOOT.map((item) => (
                <div key={item.title}>
                  <dt className="text-[13px] font-medium text-ink">{item.title}</dt>
                  <dd className="mt-1 text-[13px] leading-[1.75] text-muted">{item.body}</dd>
                </div>
              ))}
            </dl>
          </div>
        </div>

        <div className="mt-1 flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
          <Button variant="outline" size="sm" onClick={onClose}>
            知道了
          </Button>
        </div>
      </div>
    </div>,
    document.body
  )
}
