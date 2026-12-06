import { initializeWorkspaceStorage } from './utils/workspaceStorage';
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { CorporateLogin } from './components/CorporateLogin';
import { companyOwnerUid as ownerUid } from './config/companyLogin';

// This dedicated release fails closed without the configured owner.
const root = createRoot(document.getElementById('root')!);
if (ownerUid) {
  root.render(<StrictMode><CorporateLogin ownerUid={ownerUid} prepare={initializeWorkspaceStorage}><App companyLogin companyOwnerUid={ownerUid} /></CorporateLogin></StrictMode>);
} else {
  root.render(<main role="alert" className="min-h-screen grid place-items-center">Acesso corporativo indisponível no momento.</main>);
}
