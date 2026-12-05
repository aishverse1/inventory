import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'

export interface Option {
  value: string
  label: string
}

/** A dropdown that works with plain string values. */
export function SelectField({
  value,
  onChange,
  options,
  placeholder = 'Select…',
  id,
  className = 'w-full',
}: {
  value: string
  onChange: (value: string) => void
  options: Option[]
  placeholder?: string
  id?: string
  className?: string
}) {
  return (
    <Select items={options} value={value || null} onValueChange={(next) => onChange((next as string | null) ?? '')}>
      <SelectTrigger id={id} className={className}>
        <SelectValue placeholder={placeholder} />
      </SelectTrigger>
      <SelectContent>
        {options.map((option) => (
          <SelectItem key={option.value} value={option.value}>
            {option.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
