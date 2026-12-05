import { expect, type Page } from '@playwright/test'

export const ADMIN = {
  email: process.env.E2E_ADMIN_EMAIL ?? 'admin@example.com',
  password: process.env.E2E_ADMIN_PASSWORD ?? 'admin-password-123',
}
export const VIEWER = {
  email: process.env.E2E_VIEWER_EMAIL ?? 'viewer@example.com',
  password: process.env.E2E_VIEWER_PASSWORD ?? 'viewer-password-123',
}

export async function login(page: Page, user: { email: string; password: string }) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(user.email)
  await page.getByLabel('Password').fill(user.password)
  await page.getByRole('button', { name: 'Sign in' }).click()

  const home = page.getByRole('heading', { name: 'Stock levels' })
  const rateLimited = page.getByText('Too many requests')
  await expect(home.or(rateLimited)).toBeVisible()
  if (await rateLimited.isVisible()) {
    throw new Error(
      'Login was rate-limited (429). The suite logs in many times: start the API with ' +
        'LOGIN_RATE_LIMIT_PER_MINUTE=1000 for test runs (production keeps the default of 10).',
    )
  }
}

/** Pick an option in one of our dropdowns (SelectField). */
export async function choose(page: Page, label: string, option: string | RegExp) {
  await page.getByRole('combobox', { name: label }).click()
  await page.getByRole('option', { name: option }).click()
}

/** A SKU no other test run has used. */
export const uniqueSku = () => `E2E-${Date.now().toString(36).toUpperCase()}`
