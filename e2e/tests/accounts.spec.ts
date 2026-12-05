/** Account management: deactivating users and changing your own password. */
import { expect, test } from '@playwright/test'
import { ADMIN, login } from './helpers'

const PASSWORD = 'first-password-123'

/** Create a fresh viewer through the Users page, so these tests don't touch the seeded accounts. */
async function createViewer(page: import('@playwright/test').Page) {
  const email = `e2e-${Date.now().toString(36)}@example.com`
  await page.getByRole('link', { name: 'Users' }).click()
  await page.getByRole('button', { name: 'New user' }).click()
  await page.getByRole('dialog').getByLabel('Email').fill(email)
  await page.getByRole('dialog').getByLabel(/^Password/).fill(PASSWORD)
  await page.getByRole('dialog').getByRole('button', { name: 'Create user' }).click()
  await expect(page.getByText('User created.')).toBeVisible()
  return email
}

test('a deactivated user cannot log in', async ({ page }) => {
  await login(page, ADMIN)
  const email = await createViewer(page)

  page.once('dialog', (dialog) => dialog.accept()) // "Deactivate …?" confirmation
  await page.getByRole('row', { name: new RegExp(email) }).getByRole('button', { name: 'Deactivate' }).click()
  await expect(page.getByRole('row', { name: new RegExp(email) })).toContainText('deactivated')

  await page.getByRole('button', { name: 'Log out' }).click()
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Sign in' }).click()
  await expect(page.getByText('This account has been deactivated')).toBeVisible()
})

test('a user changes their own password', async ({ page }) => {
  await login(page, ADMIN)
  const email = await createViewer(page)
  await page.getByRole('button', { name: 'Log out' }).click()

  await login(page, { email, password: PASSWORD })
  await page.getByRole('button', { name: 'Change password' }).click()
  const dialog = page.getByRole('dialog')
  await dialog.getByLabel('Current password').fill(PASSWORD)
  await dialog.getByLabel(/^New password/).fill('second-password-456')
  await dialog.getByLabel('Repeat new password').fill('second-password-456')
  await dialog.getByRole('button', { name: 'Change password' }).click()
  await expect(page.getByText(/Password changed/)).toBeVisible()

  await page.getByRole('button', { name: 'Log out' }).click()
  await login(page, { email, password: 'second-password-456' })
})
