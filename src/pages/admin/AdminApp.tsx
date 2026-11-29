import { Route, Routes } from "react-router-dom";
import { mergeTranslations } from "@/i18n/translations";
import { adminTranslations } from "@/i18n/translations.admin";
import { AuthProvider } from "@/hooks/useAuth";
import { AdminLogin } from "./AdminLogin";
import { AdminLayout } from "./AdminLayout";
import { Dashboard } from "./Dashboard";
import { AdminProducts } from "./Products";
import { ProductForm } from "./ProductForm";
import { AdminCategories } from "./Categories";
import { AdminOrders } from "./Orders";
import { AdminOrderDetail } from "./OrderDetail";
import { AdminDeliveryPrices } from "./DeliveryPrices";
import { AdminReviews } from "./Reviews";
import { AdminSettings } from "./Settings";
import { AdminAccount } from "./Account";
import { AdminTeam } from "./Team";
import { AdminActivity } from "./Activity";
import { AdminPixels } from "./Pixels";
import { AdminContent } from "./Content";
import { AdminArticles } from "./Articles";
import { AdminMessages } from "./Messages";
import { AdminNewsletter } from "./Newsletter";
import { AdminFinance } from "./Finance";
import { AdminStoreLedger } from "./StoreLedger";
import { AdminPacks } from "./Packs";
import { AdminPackEditor } from "./PackEditor";
import { AdminProductPages, AdminProductPageEditor } from "./ProductPages";

// the admin's own strings join the dictionary before any admin screen renders
// (they are kept out of the storefront bundle — see translations.ts)
mergeTranslations(adminTranslations);

/** Lazy-loaded as one chunk — admin code never ships to shoppers. */
export function AdminApp() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="login" element={<AdminLogin />} />
        <Route element={<AdminLayout />}>
          <Route index element={<Dashboard />} />
          <Route path="products" element={<AdminProducts />} />
          <Route path="products/new" element={<ProductForm />} />
          <Route path="products/:id" element={<ProductForm />} />
          <Route path="packs" element={<AdminPacks />} />
          <Route path="packs/:id" element={<AdminPackEditor />} />
          <Route path="pages" element={<AdminProductPages />} />
          <Route path="pages/:productId" element={<AdminProductPageEditor />} />
          <Route path="categories" element={<AdminCategories />} />
          <Route path="orders" element={<AdminOrders />} />
          <Route path="orders/:id" element={<AdminOrderDetail />} />
          <Route path="delivery" element={<AdminDeliveryPrices />} />
          <Route path="reviews" element={<AdminReviews />} />
          <Route path="content" element={<AdminContent />} />
          <Route path="articles" element={<AdminArticles />} />
          <Route path="messages" element={<AdminMessages />} />
          <Route path="newsletter" element={<AdminNewsletter />} />
          <Route path="finance" element={<AdminFinance />} />
          <Route path="store" element={<AdminStoreLedger />} />
          <Route path="pixels" element={<AdminPixels />} />
          <Route path="team" element={<AdminTeam />} />
          <Route path="activity" element={<AdminActivity />} />
          <Route path="settings" element={<AdminSettings />} />
          <Route path="account" element={<AdminAccount />} />
        </Route>
      </Routes>
    </AuthProvider>
  );
}
