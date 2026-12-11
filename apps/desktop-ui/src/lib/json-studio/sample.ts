/** Sample data for JSON Studio. Small built-in lists, no dependency. */

export const SAMPLE_KINDS = ['users', 'products', 'orders'] as const
export type SampleKind = (typeof SAMPLE_KINDS)[number]

const FIRST = ['Ada', 'Grace', 'Linus', 'Margaret', 'Alan', 'Barbara', 'Dennis', 'Radia', 'Ken', 'Hedy', 'Tim', 'Joan']
const LAST = ['Lovelace', 'Hopper', 'Torvalds', 'Hamilton', 'Turing', 'Liskov', 'Ritchie', 'Perlman', 'Thompson', 'Lamarr']
const CITIES = ['Lisbon', 'Osaka', 'Nairobi', 'Toronto', 'Chennai', 'Berlin', 'Lima', 'Oslo']
const ROLES = ['admin', 'editor', 'viewer']
const ADJECTIVES = ['Compact', 'Wireless', 'Ergonomic', 'Portable', 'Modular', 'Silent']
const ITEMS = ['Keyboard', 'Monitor', 'Dock', 'Webcam', 'Headset', 'Mouse', 'Stand', 'Cable']
const CATEGORIES = ['input', 'display', 'audio', 'accessories']
const STATUSES = ['pending', 'paid', 'shipped', 'delivered', 'refunded']

/** `random` is injectable so tests get the same rows every time. */
export function generateSample(kind: SampleKind, count: number, random: () => number = Math.random): unknown[] {
  const pick = <T,>(list: T[]) => list[Math.floor(random() * list.length)]
  const int = (min: number, max: number) => min + Math.floor(random() * (max - min + 1))
  const money = (min: number, max: number) => Math.round((min + random() * (max - min)) * 100) / 100
  const date = () => new Date(Date.UTC(2025, int(0, 11), int(1, 28))).toISOString().slice(0, 10)

  return Array.from({ length: count }, (_, i) => {
    const id = i + 1
    if (kind === 'users') {
      const first = pick(FIRST)
      const last = pick(LAST)
      return {
        id,
        name: `${first} ${last}`,
        email: `${first}.${last}@example.com`.toLowerCase(),
        age: int(19, 64),
        role: pick(ROLES),
        active: random() > 0.25,
        address: { city: pick(CITIES), zip: String(int(10000, 99999)) },
        joined: date(),
      }
    }
    if (kind === 'products') {
      return {
        id,
        sku: `SKU-${String(int(1000, 9999))}`,
        name: `${pick(ADJECTIVES)} ${pick(ITEMS)}`,
        category: pick(CATEGORIES),
        price: money(9, 399),
        stock: int(0, 250),
        rating: Math.round((2.5 + random() * 2.5) * 10) / 10,
      }
    }
    const quantity = int(1, 5)
    const unitPrice = money(9, 199)
    return {
      id,
      customer: `${pick(FIRST)} ${pick(LAST)}`,
      status: pick(STATUSES),
      quantity,
      unitPrice,
      total: Math.round(quantity * unitPrice * 100) / 100,
      placed: date(),
    }
  })
}
