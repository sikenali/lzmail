'use client'

import { cloneElement, isValidElement, useEffect, useState, type ReactElement, type ReactNode } from 'react'
import { GlassLayer, type GlassMaterial, type GlassOptics } from './glass-layer'
import { SETTINGS_EVENT } from '@/hooks/useSettings'
import { useIsMobile } from '@/hooks/useIsMobile'

const SURFACE_OPTICS: GlassOptics = {
  tintColor: '#FFFFFF',
  bendMode: 'radial',
  borderColor: '#000000',
  borderAlpha: 0,
  borderWidth: 0.95,
  outlineColor: '#000000',
  outlineAlpha: 0,
  outlineWidth: 0.1,
  frostMix: 1,
  frostEdge: 1,
  saturation: 1.5,
  refraction: 1,
  bendDepth: 0.7,
  bendCurve: 12,
  dispersion: 0,
  magnify: 0,
  light: 0,
  cursorLight: false,
  shadow: 0,
}

let webglCache: boolean | null = null
function webgl2Available(): boolean {
  if (webglCache !== null) return webglCache
  try {
    const canvas = document.createElement('canvas')
    webglCache = Boolean(canvas.getContext('webgl2'))
  } catch {
    webglCache = false
  }
  return webglCache
}

export function useGlassTheme(): boolean {
  const [active, setActive] = useState(false)
  useEffect(() => {
    const read = () => setActive(document.documentElement.getAttribute('data-theme') === 'glass')
    read()
    const observer = new MutationObserver(read)
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
    window.addEventListener(SETTINGS_EVENT, read)
    return () => {
      observer.disconnect()
      window.removeEventListener(SETTINGS_EVENT, read)
    }
  }, [])
  return active
}

export function useGlassEnabled(dense = false): boolean {
  const active = useGlassTheme()
  const isMobile = useIsMobile()
  const [webgl, setWebgl] = useState(false)
  useEffect(() => { setWebgl(webgl2Available()) }, [])
  return active && webgl && !(dense && isMobile)
}

type GlassifyProps = {
  children: ReactElement
  material?: GlassMaterial
  surface?: boolean
  dense?: boolean
  tint?: number
  blur?: number
  swell?: boolean
  pull?: boolean
}

export function Glassify({ children, material = 'clear', surface = false, dense = false, tint, blur, swell, pull }: GlassifyProps) {
  const enabled = useGlassEnabled(dense)
  if (!isValidElement(children)) return <>{children}</>
  if (!enabled) return children
  const host = children as ReactElement<Record<string, unknown>>
  return cloneElement(
    host,
    { ...host.props, 'data-glass-host': '' },
    <GlassLayer
      material={material}
      tint={tint ?? (surface ? 0.82 : undefined)}
      blur={blur ?? (surface ? 3 : undefined)}
      optics={surface ? SURFACE_OPTICS : undefined}
      swell={swell ?? !surface}
      pull={pull ?? !surface}
    />,
    host.props.children as ReactNode,
  )
}
