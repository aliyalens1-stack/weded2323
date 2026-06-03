import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import './index.css';

// Base path for admin panel when served from /api/admin-panel by FastAPI
// (see backend/app/static/router.py). Must match vite.config.ts `base`.
const basename = '/api/admin-panel';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter basename={basename}>
      <App />
    </BrowserRouter>
  </React.StrictMode>
);
