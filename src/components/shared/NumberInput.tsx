import { useEffect, useState, type ComponentProps } from 'react'
import { Input } from '@/components/ui/input'

interface NumberInputProps extends Omit<ComponentProps<typeof Input>, 'value' | 'onChange' | 'type'> {
  value: number
  min: number
  max: number
  onCommit: (value: number) => void
}

/**
 * Numeric input that only commits values inside [min, max]. While the text is
 * invalid the field is flagged and the previous value is kept; blur restores it.
 */
export function NumberInput({ value, min, max, onCommit, ...props }: NumberInputProps) {
  const [text, setText] = useState(String(value))
  useEffect(() => setText(String(value)), [value])

  const parsed = Number(text)
  const valid = text.trim() !== '' && Number.isFinite(parsed) && parsed >= min && parsed <= max

  return (
    <Input
      {...props}
      type="number"
      inputMode="decimal"
      min={min}
      max={max}
      value={text}
      aria-invalid={!valid}
      onChange={(event) => {
        setText(event.target.value)
        const next = Number(event.target.value)
        if (event.target.value.trim() !== '' && Number.isFinite(next) && next >= min && next <= max) onCommit(next)
      }}
      onBlur={() => setText(String(value))}
    />
  )
}
