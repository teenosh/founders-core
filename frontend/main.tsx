import { createRoot } from 'react-dom/client';
import Home from './app/page';
import { installDemoApi } from './demo/api';
import './app/globals.css';
import './app/workspace.css';
import './app/studio-theme.css';
import './app/motion.css';
import './app/productivity.css';
import './app/market-panel.css';
import './app/sales-sheet.css';
import './app/sale-warranty.css';
import './app/sale-wizard.css';
import './app/manual-sale-editor.css';
import './app/ai-team.css';
import './demo/demo.css';

installDemoApi();
createRoot(document.getElementById('root')!).render(<>
  <aside className="demo-notice">ДЕМО · вымышленные данные · без базы и подключения к рабочему серверу</aside>
  <Home />
</>);
