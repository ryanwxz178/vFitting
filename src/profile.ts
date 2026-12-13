export const fields = [
  { key: 'height', label: '身高', unit: 'cm', min: 50, max: 280 },
  { key: 'weight', label: '体重', unit: 'kg', min: 10, max: 500 },
  { key: 'bust', label: '胸围', unit: 'cm', min: 30, max: 350 },
  { key: 'waist', label: '腰围', unit: 'cm', min: 25, max: 350 },
  { key: 'hips', label: '臀围', unit: 'cm', min: 30, max: 350 },
] as const

export type Profile = Record<typeof fields[number]['key'], string>
export const emptyProfile: Profile = { height: '', weight: '', bust: '', waist: '', hips: '' }

export function validField(field: typeof fields[number], value: unknown) {
  return typeof value === 'string' && /^\d{1,3}(\.\d)?$/.test(value)
    && Number(value) >= field.min && Number(value) <= field.max
}

export function validProfile(value: unknown): value is Profile {
  return !!value && typeof value === 'object' &&
    fields.every(field => validField(field, (value as Profile)[field.key]))
}
