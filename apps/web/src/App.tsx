import { Navigate, Outlet, Route, Routes } from 'react-router-dom';
import { Layout } from './components/Layout';
import { Spinner } from './components/ui';
import { useAuth } from './lib/auth';
import { About } from './pages/About';
import { Admin } from './pages/Admin';
import { AiPage } from './pages/AiPage';
import { Contact } from './pages/Contact';
import { Customers } from './pages/Customers';
import { Dashboard } from './pages/Dashboard';
import { Debts } from './pages/Debts';
import { Expenses } from './pages/Expenses';
import { ForgotPassword, Login, Register, ResetPassword, VerifyEmail } from './pages/Auth';
import { Inventory } from './pages/Inventory';
import { Landing } from './pages/Landing';
import { LegalPage } from './pages/Legal';
import { Notifications } from './pages/Notifications';
import { Onboarding } from './pages/Onboarding';
import { Pos } from './pages/Pos';
import { Pricing } from './pages/Pricing';
import { Purchases } from './pages/Purchases';
import { Reports } from './pages/Reports';
import { Sales } from './pages/Sales';
import { SettingsPage } from './pages/Settings';
import { SubscriptionPage } from './pages/Subscription';
import { Suppliers } from './pages/Suppliers';
import { Support } from './pages/Support';

function FullSpinner() {
  return (
    <div className="flex h-screen items-center justify-center">
      <Spinner className="h-6 w-6" />
    </div>
  );
}

function AuthGate() {
  const { user, loading } = useAuth();
  if (loading) return <FullSpinner />;
  if (!user) return <Navigate to="/login" replace />;
  return <Outlet />;
}

function RequireBusiness({ children }: { children: JSX.Element }) {
  const { businessId } = useAuth();
  if (!businessId) return <Navigate to="/onboarding" replace />;
  return children;
}

export default function App() {
  return (
    <Routes>
      {/* Public marketing + legal pages */}
      <Route path="/" element={<Landing />} />
      <Route path="/pricing" element={<Pricing />} />
      <Route path="/about" element={<About />} />
      <Route path="/contact" element={<Contact />} />
      <Route path="/privacy" element={<LegalPage kind="privacy" />} />
      <Route path="/terms" element={<LegalPage kind="terms" />} />
      <Route path="/disclaimer" element={<LegalPage kind="disclaimer" />} />

      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />

      <Route element={<AuthGate />}>
        <Route path="/onboarding" element={<Onboarding />} />
        <Route
          element={
            <RequireBusiness>
              <Layout />
            </RequireBusiness>
          }
        >
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/pos" element={<Pos />} />
          <Route path="/inventory" element={<Inventory />} />
          <Route path="/sales" element={<Sales />} />
          <Route path="/purchases" element={<Purchases />} />
          <Route path="/customers" element={<Customers />} />
          <Route path="/suppliers" element={<Suppliers />} />
          <Route path="/debts" element={<Debts />} />
          <Route path="/expenses" element={<Expenses />} />
          <Route path="/reports" element={<Reports />} />
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/ai" element={<AiPage />} />
          <Route path="/subscription" element={<SubscriptionPage />} />
          <Route path="/support" element={<Support />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/admin" element={<Admin />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
