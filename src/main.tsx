import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import AurumAffiliateStore from './components/AurumAffiliateStore.tsx';
import './index.css';

const isAurum = window.location.pathname === '/aurum' || window.location.pathname.startsWith('/aurum/');
createRoot(document.getElementById('root')!).render(isAurum ? <AurumAffiliateStore /> : <App />);

