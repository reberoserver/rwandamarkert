import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import AurumAffiliateStore from './components/AurumAffiliateStore.tsx';
import './index.css';

const path = window.location.pathname;
const isMarketHub = path === '/markethub' || path.startsWith('/markethub/');
const isAurum = path === '/' || path === '/aurum' || path.startsWith('/aurum/');
document.title = isMarketHub ? 'Rwanda MarketHub' : 'Aurum | AliExpress finds for Rwanda';
createRoot(document.getElementById('root')!).render(isAurum ? <AurumAffiliateStore /> : <App />);

