'use client'
import React from 'react'

export interface UiInputProps {
  value: string
  onChange: (value: string) => void
  type?: string
  placeholder?: string
  prefixIcon?: string
  clearable?: boolean
  size?: 'sm' | 'md'
  autoFocus?: boolean
  disabled?: boolean
  readOnly?: boolean
  id?: string
  name?: string
  className?: string
  style?: React.CSSProperties
  min?: number | string
  max?: number | string
  step?: number | string
  onKeyDown?: React.KeyboardEventHandler<HTMLInputElement>
  onFocus?: React.FocusEventHandler<HTMLInputElement>
  onBlur?: React.FocusEventHandler<HTMLInputElement>
  /** 输入框尾部自定义控件（API Key 的眼睛按钮）；渲染在 input 之后、clear 按钮之前 */
  suffix?: React.ReactNode
}

const iconStyle: React.CSSProperties = {
  display: 'inline-flex',
  alignItems: 'center',
  justifyContent: 'center',
  lineHeight: 1,
  flexShrink: 0,
}

export const UiInput: React.FC<UiInputProps> = ({
  value, onChange, type = 'text', placeholder, prefixIcon, clearable = false,
  size = 'md', autoFocus, disabled, readOnly, id, name, className, style,
  min, max, step, onKeyDown, onFocus, onBlur, suffix,
}) => {
  const hasPrefix = typeof prefixIcon === 'string' && prefixIcon.startsWith('ri-')

  return (
    <div className={`ui-input${size === 'sm' ? ' ui-input--sm' : ''}${className ? ` ${className}` : ''}`}
      style={style}>
      {hasPrefix && (
        <span className="ui-input-prefix">
          <i aria-hidden="true" className={prefixIcon} style={{ ...iconStyle, fontSize: 15 }} />
        </span>
      )}
      <input
        id={id}
        name={name}
        type={type}
        value={value}
        disabled={disabled}
        readOnly={readOnly}
        autoFocus={autoFocus}
        placeholder={placeholder}
        min={min}
        max={max}
        step={step}
        onChange={e => onChange(e.target.value)}
        onKeyDown={onKeyDown}
        onFocus={onFocus}
        onBlur={onBlur}
      />
      {suffix}
      {clearable && value !== '' && !disabled && (
        <button type="button" className="ui-input-clear" onClick={() => onChange('')} aria-label="清除">
          <i aria-hidden="true" className="ri-close-circle-line" style={{ ...iconStyle, fontSize: 15 }} />
        </button>
      )}
    </div>
  )
}
