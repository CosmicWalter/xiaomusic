import { Music2 } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { mediaUrl } from './api'

export function Art({ name, picture }: { name: string; picture?: string }) {
  const [broken, setBroken] = useState('')
  const colors = ['rose', 'plum', 'ocean', 'fern', 'amber']
  const index = Array.from(name).reduce((sum, char) => sum + (char.codePointAt(0) || 0), 0) % colors.length
  const url = mediaUrl(picture)
  return <span className={'art ' + colors[index]} aria-hidden="true">
    {url && broken !== url ? <img src={url} alt="" loading="lazy" onError={() => setBroken(url)} /> : <Music2 />}
  </span>
}

export function IconButton({ label, children, onClick, disabled = false }: {
  label: string; children: ReactNode; onClick: () => void; disabled?: boolean
}) {
  return <button type="button" className="icon-button" aria-label={label} title={label} onClick={onClick} disabled={disabled}>{children}</button>
}
