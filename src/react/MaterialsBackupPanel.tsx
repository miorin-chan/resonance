import { memo } from 'react'
import type { MaterialBackupState, MaterialPresentation, MaterialSummary } from '../core/contract.js'
import { formatWorkbenchError, type Translate } from '../core/format.js'
import type { WorkbenchKey } from '../core/labels.js'
import { useResonancePrimitives, type StateDotState } from './primitives.js'

export interface MaterialsBackupPanelProps {
  readonly materials: readonly MaterialSummary[]
  readonly materialJumpTooltips?: ReadonlyMap<string, string>
  readonly busy: boolean
  readonly error: unknown
  onBackup(materialId?: string): Promise<void>
  onRemoveBackup(materialId?: string): Promise<void>
  onTogglePresent?(materialId: string, next: MaterialPresentation): void
  onJump(materialId: string): void
  onClose(): void
  t: Translate
}

const STATUS: Readonly<Record<MaterialBackupState, { readonly dot: StateDotState; readonly label: WorkbenchKey }>> = {
  workspace: { dot: 'done', label: 'backupStatusWorkspace' },
  global: { dot: 'idle', label: 'backupStatusGlobal' },
  missing: { dot: 'error', label: 'materialMissingBadge' },
}

/** Originals that live in the workspace itself need no backup, and their host leaves the state out. */
export function backupsApply(materials: readonly MaterialSummary[]): boolean {
  return materials.some(({ backupState }) => backupState === 'workspace' || backupState === 'global')
}

export const MaterialsBackupPanel = memo(function MaterialsBackupPanel({
  materials, materialJumpTooltips, busy, error, onBackup, onRemoveBackup, onTogglePresent, onJump, onClose, t,
}: MaterialsBackupPanelProps) {
  const {
    Button, FileTypeIcon, fileSizeText, ChevronDownIcon,
    ChevronUpIcon, CloseIcon, StateDot, Tooltip,
  } = useResonancePrimitives()
  const backups = backupsApply(materials)
  const backedCount = materials.filter((item) => item.backupState === 'workspace').length
  const globalCount = materials.filter((item) => item.backupState === 'global').length

  return (
    <section
      className="rc-index-panel rc-backup-panel"
      aria-label={t(backups ? 'workspaceBackupsTitle' : 'materialsNav')}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault()
          onClose()
        }
      }}
    >
      <header className="rc-index-head">
        <span className="rc-panel-title">
          <strong>{t(backups ? 'materialsPanelTitle' : 'materialsNav')}</strong>
          <span className="rc-panel-count">{backups && `${backedCount}/`}{materials.length}</span>
        </span>
        <button type="button" className="rc-icon-btn" aria-label={t('dismiss')} onClick={onClose}>
          <CloseIcon size={14} />
        </button>
      </header>

      <ul className="rc-index-list">
        {materials.map((material) => {
          const status = material.backupState && STATUS[material.backupState]
          const isExpanded = material.presentation === 'expanded'
          const presentLabel = t(isExpanded ? 'collapseMaterial' : 'expandReader')

          const jumpLabel = materialJumpTooltips?.get(material.id) ?? t('jumpTo', { target: `${material.code} ${material.name}` })
          return (
            <li key={material.id} className="rc-index-row rc-backup-row">
              <Tooltip label={jumpLabel}>
                <button type="button" className="rc-index-jump" onClick={() => onJump(material.id)}>
                  <span className="rc-index-meta">
                    <span className="rc-code-pill rc-code-pill-material">{material.code}</span>
                    <FileTypeIcon path={material.name} size={14} />
                    <span className="rc-backup-name">{material.name}</span>
                  </span>
                  <span className="rc-backup-status">
                    {status && (
                      <>
                        <StateDot state={status.dot} size={7} />
                        <span>{t(status.label)}</span>
                        <span>·</span>
                      </>
                    )}
                    <span>{fileSizeText(material.bytes)}</span>
                  </span>
                </button>
              </Tooltip>
              <div className="rc-backup-row-action">
                {onTogglePresent && (
                  <Tooltip label={presentLabel}>
                    <button
                      type="button"
                      className="rc-icon-btn"
                      aria-label={presentLabel}
                      disabled={busy}
                      onClick={() => onTogglePresent(material.id, isExpanded ? 'collapsed' : 'expanded')}
                    >
                      {isExpanded ? <ChevronUpIcon size={14} /> : <ChevronDownIcon size={14} />}
                    </button>
                  </Tooltip>
                )}
                {material.backupState === 'global' && (
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onBackup(material.id)}
                  >
                    {t('backupOneToWorkspace')}
                  </Button>
                )}
                {material.backupState === 'workspace' && (
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    onClick={() => void onRemoveBackup(material.id)}
                  >
                    {t('removeBackup')}
                  </Button>
                )}
              </div>
            </li>
          )
        })}
      </ul>

      {backups && (
        <footer className="rc-backup-footer">
          <p className="rc-backup-hint">{t('workspaceBackupsHint')}</p>
          {error !== null && (
            <p className="rc-error-text" role="alert">{formatWorkbenchError(error, 'backupActionError', t)}</p>
          )}
          <div className="rc-backup-actions">
            <Button
              variant="primary"
              size="sm"
              disabled={busy || globalCount === 0}
              onClick={() => void onBackup()}
            >
              {t('backupAllToWorkspace')}
            </Button>
            {backedCount > 0 && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy}
                onClick={() => void onRemoveBackup()}
              >
                {t('removeAllBackups')}
              </Button>
            )}
          </div>
        </footer>
      )}
    </section>
  )
})
