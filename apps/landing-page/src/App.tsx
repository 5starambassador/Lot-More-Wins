import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import Home from './pages/Home';
import Download from './pages/Download';
import StudentsDownload from './pages/StudentsDownload';
import DiwaliLaunch from './pages/DiwaliLaunch';
import PrivacyPolicy from './pages/PrivacyPolicy';
import OutletAdmin from './pages/OutletAdmin';
import OutletPrivacyPolicy from './pages/OutletPrivacyPolicy';
import MerchantLink from './pages/MerchantLink';
import MerchantPrivacyPolicy from './pages/MerchantPrivacyPolicy';

/** Scrolls to the section named in the URL hash, or to the top on a plain route change. */
function ScrollManager() {
  const { pathname, hash } = useLocation();
  useEffect(() => {
    if (hash) {
      document.getElementById(hash.slice(1))?.scrollIntoView({ behavior: 'smooth' });
    } else {
      window.scrollTo({ top: 0 });
    }
  }, [pathname, hash]);
  return null;
}

export default function App() {
  return (
    <>
      <ScrollManager />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/download" element={<Download />} />
        <Route path="/students-download" element={<StudentsDownload />} />
        <Route path="/diwali-launch" element={<DiwaliLaunch />} />
        <Route path="/privacy-policy" element={<PrivacyPolicy />} />
        <Route path="/outlet-admin" element={<OutletAdmin />} />
        <Route path="/outlet-admin/privacy-policy" element={<OutletPrivacyPolicy />} />
        <Route path="/m/:code" element={<MerchantLink />} />
        <Route path="/merchant/privacy-policy" element={<MerchantPrivacyPolicy />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  );
}
