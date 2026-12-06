import React from "react";
import {AppCommandPalette} from './components/AppCommandPalette';
import {UnsavedNavigation} from './components/UnsavedChanges';
const ArchivedPage=React.lazy(()=>import('./pages/archived'));
const GuidePage=React.lazy(()=>import('./pages/guide'));
const SalesMaterialPage=React.lazy(()=>import('./pages/sales-material'));
const PasswordRecoveryPage=React.lazy(()=>import("./pages/password-recovery"));
import {RouteLoading} from "./components/RouteLoading";
import { AppLayout } from "./components/AppLayout";
import {AppErrorBoundary} from "./components/AppErrorBoundary";
import {installPreloadErrorHandler} from "./helpers/chunkReload";
import {installFriendlyZodMessages} from "./helpers/friendlyZodMessages";
import {homeLegacyRedirect,myDayRedirect} from "./helpers/legacyRoutes";
import ReactDOM from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { GlobalContextProviders } from "./components/_globalContextProviders";
import { AdminRoute, UserRoute } from "./components/ProtectedRoute";
const HomePage=React.lazy(()=>import("./pages/home"));
const MorePage=React.lazy(()=>import("./pages/more"));
const InboxPage=React.lazy(()=>import('./pages/inbox'));
const TasksPage=React.lazy(()=>import('./pages/tasks'));
const AccountsPage=React.lazy(()=>import("./pages/accounts"));
const BusinessNewPage=React.lazy(()=>import("./pages/business-new"));
const BusinessListPage=React.lazy(()=>import("./pages/business-list"));
const AnalyticsPage=React.lazy(()=>import("./pages/analytics"));
const MyStatsPage=React.lazy(()=>import('./pages/my-stats'));
const EarningsSimulatorPage=React.lazy(()=>import('./pages/earnings-simulator'));
const EarningsGuidePage=React.lazy(()=>import('./pages/earnings-guide'));
const EarningsMinePage=React.lazy(()=>import('./pages/earnings-mine'));
const HistoryPage=React.lazy(()=>import("./pages/history"));
const LoginPage=React.lazy(()=>import("./pages/login"));
const RegisterPage=React.lazy(()=>import("./pages/register"));
const SettingsPage=React.lazy(()=>import("./pages/settings"));
const UserSettingsPage=React.lazy(()=>import("./pages/user-settings"));
const AdminPage=React.lazy(()=>import("./pages/admin"));
const AdminHospedaPage=React.lazy(()=>import("./pages/admin-hospeda"));
const TemplatesPage=React.lazy(()=>import("./pages/templates"));
const TrashPage=React.lazy(()=>import("./pages/trash"));
const InboundPage=React.lazy(()=>import("./pages/inbound"));
const UserscriptPage=React.lazy(()=>import("./pages/userscript"));
import './styleLayers.css';
import '@mantine/core/styles.layer.css';
import '@mantine/spotlight/styles.layer.css';
import "./base.css";

/** `/`: Inicio; an old management deep link (`/?leadId=…`) goes to Mis negocios (spec 111 §Rutas del cliente). */
function HomeRoute(){
  const {search}=useLocation(),legacy=homeLegacyRedirect({search});
  return legacy?<Navigate to={legacy} replace/>:<HomePage/>;
}
/** `/my-day` (Hoy) is gone: Mis tareas, keeping the calendar view; «Para retomar» is now a chip of Mis negocios. */
function MyDayRedirect(){
  const {search}=useLocation();
  return <Navigate to={myDayRedirect({search})} replace/>;
}

function RouteBoundary({children}:{children:React.ReactNode}){
  const {pathname,search}=useLocation();
  // Pages switch views through ?view, so a failed view must recover when the seller picks another one.
  return <AppErrorBoundary resetKey={pathname+'?view='+(new URLSearchParams(search).get('view')??'')}>{children}</AppErrorBoundary>;
}

installPreloadErrorHandler();installFriendlyZodMessages();

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <BrowserRouter>
      <GlobalContextProviders>
        <UnsavedNavigation/>
        <AppCommandPalette/>
        <RouteBoundary>
        <React.Suspense fallback={<RouteLoading/>}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/forgot-password" element={<PasswordRecoveryPage />} />
          <Route path="/reset-password" element={<PasswordRecoveryPage reset />} />
          <Route path="/register" element={<RegisterPage />} />
          <Route element={<UserRoute><AppLayout /></UserRoute>}>
            <Route path="/" element={<UserRoute><HomeRoute /></UserRoute>} />
            <Route path="/accounts" element={<UserRoute><BusinessListPage /></UserRoute>} />
            <Route path="/accounts/new" element={<UserRoute><BusinessNewPage /></UserRoute>} />
            <Route path="/accounts/:accountId" element={<UserRoute><AccountsPage /></UserRoute>} />
            <Route path="/tasks" element={<UserRoute><TasksPage/></UserRoute>} />
            <Route path="/inbox" element={<UserRoute><InboxPage/></UserRoute>} />
            <Route path="/sales-material" element={<UserRoute><SalesMaterialPage/></UserRoute>} />
            <Route path="/earnings/simulator" element={<UserRoute><EarningsSimulatorPage/></UserRoute>} />
            <Route path="/earnings/guide" element={<UserRoute><EarningsGuidePage/></UserRoute>} />
            <Route path="/earnings/mine" element={<UserRoute><EarningsMinePage/></UserRoute>} />
            <Route path="/my-stats" element={<UserRoute><MyStatsPage/></UserRoute>} />
            <Route path="/guide" element={<UserRoute><GuidePage/></UserRoute>} />
            <Route path="/settings" element={<UserRoute><UserSettingsPage/></UserRoute>} />
            <Route path="/userscript" element={<UserRoute><UserscriptPage/></UserRoute>} />
            <Route path="/more" element={<UserRoute><MorePage/></UserRoute>} />
            <Route path="/admin" element={<AdminRoute><AdminPage/></AdminRoute>} />
            <Route path="/admin/settings" element={<AdminRoute><SettingsPage /></AdminRoute>} />
            <Route path="/admin/hospeda" element={<AdminRoute><AdminHospedaPage /></AdminRoute>} />
            <Route path="/analytics" element={<AdminRoute><AnalyticsPage /></AdminRoute>} />
            <Route path="/history" element={<AdminRoute><HistoryPage /></AdminRoute>} />
            <Route path="/archived" element={<AdminRoute><ArchivedPage/></AdminRoute>} />
            <Route path="/templates" element={<AdminRoute><TemplatesPage /></AdminRoute>} />
            <Route path="/trash" element={<AdminRoute><TrashPage /></AdminRoute>} />
            <Route path="/inbound" element={<AdminRoute><InboundPage /></AdminRoute>} />
            {/* Spec 111 §Rutas del cliente: managements, Hoy and Reactivación are gone; old bookmarks keep working. */}
            <Route path="/sales/:leadId" element={<Navigate to="/accounts" replace />} />
            <Route path="/opportunities" element={<Navigate to="/accounts" replace />} />
            <Route path="/my-day" element={<MyDayRedirect />} />
            <Route path="/agenda" element={<Navigate to="/tasks?view=calendar" replace />} />
            <Route path="/reactivation" element={<Navigate to="/accounts?chip=retake" replace />} />
            <Route path="/library" element={<Navigate to="/sales-material" replace />} />
            <Route path="/earnings" element={<Navigate to="/earnings/simulator" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </React.Suspense>
        </RouteBoundary>
      </GlobalContextProviders>
    </BrowserRouter>
  </React.StrictMode>,
);
