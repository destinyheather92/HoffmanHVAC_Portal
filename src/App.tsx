import { useEffect } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import { ToastProvider } from "./ui/Toast";
import DemoProvider from "./data/DemoProvider";
import { IntegrationsProvider } from "./integrations/IntegrationsProvider";
import AppShell from "./shell/AppShell";
import Today from "./pages/Today";
import Schedule from "./pages/Schedule";
import Customers from "./pages/Customers";
import CustomerDetail from "./pages/CustomerDetail";
import NewCustomer from "./pages/NewCustomer";
import JobDetail from "./pages/JobDetail";
import Billing from "./pages/Billing";
import InvoiceDetail from "./pages/InvoiceDetail";
import QuoteDetail from "./pages/QuoteDetail";
import AgreementDetail from "./pages/AgreementDetail";
import Messages from "./pages/Messages";
import Time from "./pages/Time";
import Settings from "./pages/Settings";
import NotificationLog from "./pages/NotificationLog";
import PortalApp from "./portal/PortalApp";
import { RequireCap } from "./shell/RequireCap";

/** New page → start at the top (hash links like #photos scroll themselves). */
function ScrollToTop() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (!hash) window.scrollTo(0, 0);
  }, [pathname, hash]);
  return null;
}

export default function App() {
  return (
    <ToastProvider>
      <DemoProvider>
        <IntegrationsProvider>
        <ScrollToTop />
        <Routes>
          <Route path="/portal/:token/*" element={<PortalApp />} />
          <Route element={<AppShell />}>
            <Route index element={<Today />} />
            <Route path="schedule" element={<Schedule />} />
            <Route path="customers" element={<RequireCap cap="view-all-customers"><Customers /></RequireCap>} />
            <Route path="customers/new" element={<RequireCap cap="manage-customers"><NewCustomer /></RequireCap>} />
            <Route path="customers/:id" element={<RequireCap cap="view-all-customers"><CustomerDetail /></RequireCap>} />
            <Route path="jobs/:id" element={<JobDetail />} />
            <Route path="billing" element={<RequireCap cap="manage-billing"><Billing /></RequireCap>} />
            <Route path="billing/:tab" element={<RequireCap cap="manage-billing"><Billing /></RequireCap>} />
            <Route path="invoices/:id" element={<RequireCap cap="manage-billing"><InvoiceDetail /></RequireCap>} />
            <Route path="quotes/:id" element={<RequireCap cap="manage-quotes"><QuoteDetail /></RequireCap>} />
            <Route path="agreements/:id" element={<RequireCap cap="manage-agreements"><AgreementDetail /></RequireCap>} />
            <Route path="messages" element={<RequireCap cap="view-messages"><Messages /></RequireCap>} />
            <Route path="messages/:id" element={<RequireCap cap="view-messages"><Messages /></RequireCap>} />
            <Route path="time" element={<Time />} />
            <Route path="settings" element={<RequireCap cap="manage-settings"><Settings /></RequireCap>} />
            <Route path="settings/:tab" element={<RequireCap cap="manage-settings"><Settings /></RequireCap>} />
            <Route path="notifications" element={<NotificationLog />} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Route>
        </Routes>
        </IntegrationsProvider>
      </DemoProvider>
    </ToastProvider>
  );
}
