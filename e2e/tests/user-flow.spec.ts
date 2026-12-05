/**
 * The user flow from the PDF: log in, add a product, move stock, and see the UI refresh.
 */
import { expect, test } from '@playwright/test'
import { ADMIN, choose, login, uniqueSku, VIEWER } from './helpers'

test('admin adds a product, adds stock, removes stock, and the ledger records it', async ({ page }) => {
  const sku = uniqueSku()
  await login(page, ADMIN)

  // 1. Add a product
  await page.getByRole('link', { name: 'Products' }).click()
  await page.getByRole('button', { name: 'New product' }).click()
  const productDialog = page.getByRole('dialog')
  await productDialog.getByLabel('SKU').fill(sku)
  await productDialog.getByLabel('Name').fill('Playwright test widget')
  await productDialog.getByLabel('Reorder level').fill('5')
  await productDialog.getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Product created.')).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(sku) })).toBeVisible()

  // 2. Add 10 units to MAIN from the stock page
  await page.getByRole('link', { name: 'Stock levels' }).click()
  const row = page.getByRole('row', { name: new RegExp(sku) })
  await row.getByRole('button', { name: 'Add' }).click()
  const movement = page.getByRole('dialog')
  await choose(page, 'Warehouse', /^MAIN/)
  await movement.getByLabel('Quantity').fill('10')
  await movement.getByRole('button', { name: 'Add stock' }).click()
  await expect(page.getByText('Added. 10 now in stock.')).toBeVisible()
  await expect(row).toContainText('MAIN: 10')

  // 3. Remove 3: "Click Remove stock" -> 201 -> UI cache refreshes
  await row.getByRole('button', { name: 'Remove' }).click()
  await choose(page, 'Warehouse', /^MAIN/)
  await page.getByRole('dialog').getByLabel('Quantity').fill('3')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove stock' }).click()
  await expect(page.getByText('Removed. 7 now in stock.')).toBeVisible()
  await expect(row).toContainText('MAIN: 7')

  // 4. The ledger shows both movements
  await page.getByRole('link', { name: 'Movements' }).click()
  await expect(page.getByRole('row', { name: new RegExp(`${sku}.*-3`) })).toBeVisible()
  await expect(page.getByRole('row', { name: new RegExp(`${sku}.*\\+10`) })).toBeVisible()
})

test('removing more than is in stock is refused with a clear message', async ({ page }) => {
  const sku = uniqueSku()
  await login(page, ADMIN)
  await page.getByRole('link', { name: 'Products' }).click()
  await page.getByRole('button', { name: 'New product' }).click()
  await page.getByRole('dialog').getByLabel('SKU').fill(sku)
  await page.getByRole('dialog').getByLabel('Name').fill('Empty widget')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Product created.')).toBeVisible()

  await page.getByRole('link', { name: 'Stock levels' }).click()
  await page.getByRole('row', { name: new RegExp(sku) }).getByRole('button', { name: 'Remove' }).click()
  await choose(page, 'Warehouse', /^MAIN/)
  await page.getByRole('dialog').getByLabel('Quantity').fill('1')
  await page.getByRole('dialog').getByRole('button', { name: 'Remove stock' }).click()
  await expect(page.getByRole('dialog')).toContainText('Only 0 in stock, cannot remove 1')
})

test('purchase order: receiving adds the stock', async ({ page }) => {
  const sku = uniqueSku()
  await login(page, ADMIN)
  await page.getByRole('link', { name: 'Products' }).click()
  await page.getByRole('button', { name: 'New product' }).click()
  await page.getByRole('dialog').getByLabel('SKU').fill(sku)
  await page.getByRole('dialog').getByLabel('Name').fill('Ordered widget')
  await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click()
  await expect(page.getByText('Product created.')).toBeVisible()

  await page.getByRole('link', { name: 'Purchase orders' }).click()
  await page.getByRole('button', { name: 'New order' }).click()
  await choose(page, 'Supplier', 'Acme Supplies')
  await choose(page, 'Deliver to', /^EAST/)
  await page.getByRole('dialog').getByRole('combobox').nth(2).click()
  await page.getByRole('option', { name: new RegExp(sku) }).click()
  await page.getByRole('dialog').getByLabel('Quantity').fill('25')
  await page.getByRole('button', { name: 'Create order' }).click()

  await expect(page.getByRole('heading', { name: /Purchase order #\d+/ })).toBeVisible()
  await page.getByRole('button', { name: 'Receive' }).click()
  await expect(page.getByText('Received. Stock added to EAST.')).toBeVisible()
  await expect(page.getByText('received', { exact: true })).toBeVisible()

  await page.getByRole('link', { name: 'Stock levels' }).click()
  await expect(page.getByRole('row', { name: new RegExp(sku) })).toContainText('EAST: 25')
})

test('viewer can look but not change anything', async ({ page }) => {
  await login(page, VIEWER)
  await expect(page.getByRole('row', { name: /WID-001/ })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Record movement' })).toHaveCount(0)
  await expect(page.getByRole('button', { name: 'Remove' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Audit trail' })).toHaveCount(0)

  // Typing an admin URL sends the viewer home
  await page.goto('/audit')
  await expect(page.getByRole('heading', { name: 'Stock levels' })).toBeVisible()
})

test('reports list and download', async ({ page }) => {
  await login(page, ADMIN)
  await page.getByRole('link', { name: 'Reports' }).click()
  const downloadPromise = page.waitForEvent('download')
  await page.getByRole('button', { name: 'CSV' }).first().click()
  const download = await downloadPromise
  expect(download.suggestedFilename()).toMatch(/^stock-levels-.*\.csv$/)
})

test('session survives a page reload and logout ends it', async ({ page }) => {
  await login(page, ADMIN)
  await page.reload()
  await expect(page.getByRole('heading', { name: 'Stock levels' })).toBeVisible()
  await page.getByRole('button', { name: 'Log out' }).click()
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
  await page.goto('/products')
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible()
})
