/** Every page in the app and its URL. Pages under AdminRoute are hidden from viewers. */
import { createBrowserRouter } from 'react-router'
import { RouterProvider } from 'react-router/dom'
import { AdminRoute, AppLayout } from '@/components/AppLayout'
import { AuditPage } from '@/pages/AuditPage'
import { LoginPage } from '@/pages/LoginPage'
import { MovementsPage } from '@/pages/MovementsPage'
import { NotFoundPage } from '@/pages/NotFoundPage'
import { ProductDetailPage } from '@/pages/ProductDetailPage'
import { ProductsPage } from '@/pages/ProductsPage'
import { PurchaseOrderDetailPage } from '@/pages/PurchaseOrderDetailPage'
import { PurchaseOrdersPage } from '@/pages/PurchaseOrdersPage'
import { ReportsPage } from '@/pages/ReportsPage'
import { StockPage } from '@/pages/StockPage'
import { SuppliersPage } from '@/pages/SuppliersPage'
import { TransfersPage } from '@/pages/TransfersPage'
import { UsersPage } from '@/pages/UsersPage'
import { WarehousesPage } from '@/pages/WarehousesPage'

const router = createBrowserRouter([
  { path: '/login', element: <LoginPage /> },
  {
    element: <AppLayout />, // requires login
    children: [
      { path: '/', element: <StockPage /> },
      { path: '/movements', element: <MovementsPage /> },
      { path: '/transfers', element: <TransfersPage /> },
      { path: '/products', element: <ProductsPage /> },
      { path: '/products/:id', element: <ProductDetailPage /> },
      { path: '/warehouses', element: <WarehousesPage /> },
      { path: '/suppliers', element: <SuppliersPage /> },
      { path: '/purchase-orders', element: <PurchaseOrdersPage /> },
      { path: '/purchase-orders/:id', element: <PurchaseOrderDetailPage /> },
      { path: '/reports', element: <ReportsPage /> },
      {
        element: <AdminRoute />,
        children: [
          { path: '/audit', element: <AuditPage /> },
          { path: '/users', element: <UsersPage /> },
        ],
      },
      { path: '*', element: <NotFoundPage /> },
    ],
  },
])

export function App() {
  return <RouterProvider router={router} />
}
