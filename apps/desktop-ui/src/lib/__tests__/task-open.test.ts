import { onOpenTaskSheet, openTaskSheet } from '../terminal/task-open'

describe('openTaskSheet', () => {
  test('a host that is already mounted is called straight away', () => {
    const open = jest.fn()
    const off = onOpenTaskSheet(open)
    openTaskSheet()
    expect(open).toHaveBeenCalledTimes(1)
    off()
  })

  test('a request made before the host mounts is handed over once', () => {
    openTaskSheet() // tool not open yet
    const open = jest.fn()
    const off = onOpenTaskSheet(open)
    expect(open).toHaveBeenCalledTimes(1)
    off()

    // The kept request is spent: a later host is not called again.
    const later = jest.fn()
    const off2 = onOpenTaskSheet(later)
    expect(later).not.toHaveBeenCalled()
    off2()
  })

  test('nothing throws with no host', () => {
    expect(() => openTaskSheet()).not.toThrow()
    // Spend the pending request so later tests start clean.
    onOpenTaskSheet(() => {})()
  })
})
