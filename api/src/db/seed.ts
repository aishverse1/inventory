/**
 * Creates the first admin and viewer accounts (from SEED_* env vars) if they don't exist.
 * With --demo, also adds sample warehouses, products and stock.
 *
 * Usage: npm run seed            or   npm run seed -- --demo
 */
import { pool, withTransaction } from './pool';
import { createUser } from '../modules/users/users.service';
import type { Role } from '../modules/auth/tokens';
import { recordMovement } from '../modules/stock/stock.service';

async function ensureUser(email: string | undefined, password: string | undefined, role: Role) {
  if (!email || !password) {
    console.log(`skipping ${role}: SEED_${role.toUpperCase()}_EMAIL / _PASSWORD not set`);
    return null;
  }
  const existing = await pool.query('SELECT id FROM users WHERE email = $1', [email.toLowerCase()]);
  if (existing.rows.length > 0) {
    console.log(`${role} ${email} already exists`);
    return existing.rows[0].id as number;
  }
  const user = await createUser(pool, email, password, role);
  console.log(`created ${role} ${email}`);
  return user.id;
}

async function seedDemoData(adminId: number) {
  const { rows } = await pool.query('SELECT COUNT(*)::int AS count FROM products');
  if (rows[0].count > 0) {
    console.log('products already exist; skipping demo data');
    return;
  }
  await withTransaction(async (client) => {
    const warehouses = await client.query(
      `INSERT INTO warehouses (code, name, address) VALUES
         ('MAIN', 'Main warehouse', '1 Industrial Way'),
         ('EAST', 'East depot', '22 Harbour Road')
       RETURNING id`,
    );
    const products = await client.query(
      `INSERT INTO products (sku, name, reorder_level) VALUES
         ('WID-001', 'Blue widget', 20),
         ('WID-002', 'Red widget', 10),
         ('GAD-100', 'Gadget', 5)
       RETURNING id`,
    );
    await client.query(`INSERT INTO suppliers (name, email) VALUES ('Acme Supplies', 'orders@acme.example')`);

    const [main, east] = warehouses.rows.map((row) => row.id);
    const initialStock = [
      [products.rows[0].id, main, 50],
      [products.rows[0].id, east, 15],
      [products.rows[1].id, main, 8],
      [products.rows[2].id, east, 30],
    ];
    for (const [productId, warehouseId, quantity] of initialStock) {
      await recordMovement(client, {
        productId,
        warehouseId,
        quantityChange: quantity,
        reason: 'count_correction',
        note: 'Initial stock count',
        userId: adminId,
      });
    }
  });
  console.log('demo data created');
}

async function main() {
  const adminId = await ensureUser(process.env.SEED_ADMIN_EMAIL, process.env.SEED_ADMIN_PASSWORD, 'admin');
  await ensureUser(process.env.SEED_VIEWER_EMAIL, process.env.SEED_VIEWER_PASSWORD, 'viewer');
  if (process.argv.includes('--demo') && adminId) await seedDemoData(adminId);
}

main()
  .catch((err) => {
    console.error(err);
    process.exitCode = 1;
  })
  .finally(() => pool.end());
